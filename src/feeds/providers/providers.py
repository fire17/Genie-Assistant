"""Private peer adapters. Only a local operator can configure a feed."""

import argparse
import asyncio
import base64
import hashlib
import hmac
import html
import json
import logging
import os
import re
import secrets
import stat
import tempfile
import time
import webbrowser
from contextlib import AsyncExitStack, asynccontextmanager
from email import policy
from email.message import EmailMessage
from getpass import getpass
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROVIDERS = ("gmail", "telegram")
PAGE = 32
READ = "https://www.googleapis.com/auth/gmail.readonly"
SEND = "https://www.googleapis.com/auth/gmail.send"


def _private(path, kind):
    info = path.lstat()
    if not kind(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise PermissionError()


def _path(provider, create=False):
    if provider not in PROVIDERS:
        raise ValueError()
    base = Path(os.environ.get("GENIE_CHAT_HOME") or Path.home() / ".local/share/genie-chat")
    if not base.is_absolute():
        raise ValueError()
    folder = base / "providers"
    if create:
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    _private(folder, stat.S_ISDIR)
    return folder / (provider + ".json")


def _save(provider, credentials, allow_send):
    path = _path(provider, True)
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as out:
        try:
            json.dump(dict(credentials, key=secrets.token_hex(32), send=allow_send), out)
            out.close()
            os.replace(out.name, path)
        finally:
            Path(out.name).unlink(missing_ok=True)


def _load(provider):
    try:
        path = _path(provider)
        _private(path, stat.S_ISREG)
        config = json.loads(path.read_bytes())
        if (not re.fullmatch("[0-9a-f]{64}", config["key"]) or
                not re.fullmatch("[0-9a-f]{64}", config["account"]) or
                type(config["send"]) is not bool):
            raise ValueError()
        return config
    except FileNotFoundError:
        return None


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _jid(config, remote_id):
    # Bound to this specific connection, invalidated by disconnect/reconnect.
    tag = hmac.digest(bytes.fromhex(config["key"]), remote_id.encode(), "sha256")[:16]
    return remote_id + "." + _b64(tag)


def _destination(config, params):
    jid = params["jid"]
    remote_id = jid.split(".", 1)[0]
    if not re.fullmatch("[0-9a-f]{1,32}", remote_id) or not hmac.compare_digest(jid, _jid(config, remote_id)):
        raise ValueError()
    return remote_id


def _approved(provider, config, params, address):
    # The paired UI must review the destination and exact text before dispatch.
    # Check local consent again after network reads, immediately before sending.
    return bool(address and params.get("address") == address and
                config["send"] is True and _load(provider) == config)


def _binding(provider, config):
    if not config:
        return ""
    # Replacing the session or changing consent also invalidates an old pairing.
    payload = json.dumps([provider, config], sort_keys=True).encode()
    return hmac.digest(bytes.fromhex(config["key"]), payload, "sha256").hex()


def connection_id(provider):
    """For the local pairing worker only. Bind a peer to one account grant."""
    return _binding(provider, _load(provider))


def _paired(scope, connection):
    config = _load(scope)
    if (isinstance(connection, str) and re.fullmatch("[0-9a-f]{64}", connection)
            and hmac.compare_digest(connection, _binding(scope, config))):
        return config


async def watch(scope, *, connection, changed):
    """Optional foreground hints only. The phone must request any actual data."""
    if scope not in PROVIDERS:
        return
    # Avoid opening a session for a short-lived handshake.
    await asyncio.sleep(0.5)
    config = _paired(scope, connection)
    if not config:
        return await changed()
    try:
        if scope == "gmail":
            await _watch_gmail(config, changed)
        else:
            await _watch_telegram(config, changed)
    except BlockingIOError:
        # Another local peer already owns this Telegram session.
        return


async def _watch_gmail(config, changed):
    previous = token = None
    delay = 15
    while _load("gmail") == config:
        try:
            if not token or time.monotonic() >= expiry:
                token = None
                auth = await asyncio.to_thread(_token, config, refresh_token=config["refresh_token"],
                                               grant_type="refresh_token")
                token = auth["access_token"]
                expiry = time.monotonic() + max(0, min(3600, int(auth.get("expires_in", 3600))) - 60)
                if _load("gmail") != config:
                    break
            profile = await asyncio.to_thread(_mail, token, "profile", fields="emailAddress,historyId")
            if (_account(profile["emailAddress"].strip().casefold()) != config["account"]
                    or _load("gmail") != config):
                break
            current = profile["historyId"]
        except Exception as exc:
            # Failed refresh credentials need fresh consent. A stale access
            # token is retried with a new one after backoff.
            if isinstance(exc, HTTPError) and exc.code in (400, 401) and not token:
                break
            token = None
            delay = min(120, delay * 2)
        else:
            if previous is None or current != previous:
                if previous is not None:
                    await changed()
                delay = 15
            else:
                delay = min(60, delay * 2)
            previous = current
        await asyncio.sleep(delay)
    await changed()  # Local grant removed/replaced or provider identity changed.


async def request(id, op, params, *, connection=None):
    """Handle an authenticated peer request. Never expose provider exceptions."""
    if id not in PROVIDERS or op not in ("state", "list", "thread", "send"):
        return {"error": "unsupported"}
    try:
        config = _paired(id, connection)
        if not config:
            return {"enabled": False} if op == "state" else {"error": "disabled"}
        if op == "state":
            return {"enabled": bool(config)}
        if not isinstance(params, dict) or not isinstance(params.get("before", ""), str) or len(params.get("before", "")) > 1024:
            return {"error": "invalid_request"}
        if op != "list":
            _destination(config, params)
        if op == "send":
            if config["send"] is not True:
                return {"error": "read_only"}
            text = params.get("text")
            if not isinstance(text, str) or not text.strip() or len(text.encode("utf-16-le")) > 8192:
                return {"error": "invalid_text"}
        if id == "gmail":
            result = await _gmail(config, op, params)
        else:
            result = await asyncio.wait_for(_telegram(config, op, params), 35)
        if op != "send" and _load(id) != config:
            return {"error": "disabled"}
        return result
    except Exception:
        return {"error": "send_unconfirmed" if op == "send" else "provider_unavailable"}


def _client(config, *, updates=False):
    from telethon import TelegramClient
    from telethon.sessions import StringSession
    logger = logging.getLogger("genie.private.telegram")
    logger.propagate = False
    if not logger.handlers:
        logger.addHandler(logging.NullHandler())
    return TelegramClient(StringSession(config.get("session")), config["api_id"], config["api_hash"],
                          device_model="Genie Chat", receive_updates=updates, base_logger=logger,
                          flood_sleep_threshold=0, connection_retries=1,
                          request_retries=0 if "session" in config else 2)


async def _connect_telegram():
    from telethon.errors import SessionPasswordNeededError
    config = {"api_id": int(getpass("Telegram app ID: ")), "api_hash": getpass("Telegram app hash: ")}
    phone = getpass("Telegram phone number with country code: ")
    if not re.fullmatch(r"\+[1-9]\d{6,14}", phone):
        raise ValueError()
    client = _client(config)
    try:
        await client.connect()
        await client.send_code_request(phone)
        try:
            user = await client.sign_in(phone, getpass("Telegram login code: "))
        except SessionPasswordNeededError:
            user = await client.sign_in(password=getpass("Telegram two-step password: "))
        if not user or user.bot or not user.id:
            raise ValueError()
        return dict(config, session=client.session.save(), account=_account(user.id))
    finally:
        await client.disconnect()


def _telegram_message(message):
    return dict(id=str(message.id), text=message.raw_text or "[Non-text message]",
                at=int(message.date.timestamp() * 1000), mine=bool(message.out))


# One foreground peer owns the session. Share its transport with requests in
# this worker and refuse to open the same local grant in another worker.
_telegram_lock = asyncio.Lock()
_telegram_clients = {}


@asynccontextmanager
async def _telegram_session(config, *, updates=False):
    import fcntl
    key = _binding("telegram", config)
    with _path("telegram").open("rb") as grant:
        fcntl.flock(grant, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if _load("telegram") != config:
            raise PermissionError()
        client = _client(config, updates=updates)
        try:
            async with asyncio.timeout(15):
                await client.connect()
            _telegram_clients[key] = client
            yield client
        finally:
            _telegram_clients.pop(key, None)
            await client.disconnect()


async def _telegram_identity(client, config):
    user = await client.get_me()
    return user and not user.bot and _account(user.id) == config["account"]


async def _watch_telegram(config, changed):
    from telethon import events
    pending = asyncio.Event()

    async def hint(event):
        if (event.is_private and event.chat_id not in (777000, 42777)
                and not getattr(event.chat, "bot", False)
                and not getattr(event.chat, "is_self", False)):
            pending.set()

    stack = AsyncExitStack()
    try:
        async with _telegram_lock:
            client = await stack.enter_async_context(_telegram_session(config, updates=True))
            async with asyncio.timeout(15):
                valid = await _telegram_identity(client, config)
        if not valid:
            return await changed()
        client.add_event_handler(hint, events.NewMessage())
        client.add_event_handler(hint, events.MessageEdited())
        while _load("telegram") == config and client.is_connected():
            try:
                await asyncio.wait_for(pending.wait(), 15)
            except TimeoutError:
                continue  # Check local revocation even when no messages arrive.
            await asyncio.sleep(0.4)
            pending.clear()
            if _load("telegram") != config:
                break
            await changed()
    finally:
        async with _telegram_lock:
            await stack.aclose()
    await changed()


@asynccontextmanager
async def _telegram_access(config):
    async with _telegram_lock:
        client = _telegram_clients.get(_binding("telegram", config))
        if client:
            yield client
        else:
            async with _telegram_session(config) as client:
                yield client


async def _telegram(config, op, params):
    async with _telegram_access(config) as client:
        if not await _telegram_identity(client, config):
            return {"error": "reconnect"}
        cursor = int(params.get("before") or 0)
        if not 0 <= cursor < 2**31:
            raise ValueError()
        chats = []
        count = 0
        # Resolve from existing personal dialogs. Never accept a phone number,
        # invite, username, access hash or arbitrary entity from the peer.
        async for dialog in client.iter_dialogs(archived=False):
            user = dialog.entity
            if (not dialog.is_user or user.bot or user.deleted or user.is_self or
                    user.id in (777000, 42777) or not dialog.message):
                continue
            jid = _jid(config, str(user.id))
            address = ("@" + user.username + " " if user.username else "") + "#" + str(user.id)
            if op == "list":
                # An outgoing preview has no incoming timestamp. The phone
                # refines lastInbound as it loads the actual thread.
                count += 1
                if count <= cursor:
                    continue
                if len(chats) == PAGE:
                    return {"chats": chats, "before": str(count - 1)}
                last = _telegram_message(dialog.message)
                chats.append(dict(jid=jid, name=dialog.name or address, address=address,
                                  text=last["text"][:250], at=last["at"], mine=last["mine"],
                                  unread=dialog.unread_count, canSend=config["send"],
                                  lastInbound=0 if last["mine"] else last["at"]))
            elif jid == params["jid"]:
                if op == "send":
                    if not _approved("telegram", config, params, address):
                        return {"error": "destination_changed"}
                    sent = await client.send_message(dialog.input_entity, params["text"],
                                                     parse_mode=None, link_preview=False)
                    return {"sent": True} if getattr(sent, "id", None) else {"error": "send_unconfirmed"}
                recent = await client.get_messages(dialog.input_entity, limit=PAGE + 1, offset_id=cursor)
                result = {"messages": [_telegram_message(m) for m in reversed(recent[:PAGE])]}
                if len(recent) > PAGE:
                    result["before"] = str(recent[PAGE - 1].id)
                return result
        return {"chats": chats} if op == "list" else {"error": "not_found"}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise PermissionError()


def _json(request):
    with build_opener(_NoRedirect()).open(request, timeout=12) as response:
        data = response.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise ValueError()
    return json.loads(data)


def _token(config, **args):
    fields = dict(client_id=config["client_id"], client_secret=config["client_secret"], **args)
    return _json(Request("https://oauth2.googleapis.com/token", urlencode(fields).encode()))


def _connect_gmail(allow_send):
    path = Path(getpass("Path to Google desktop OAuth client JSON: ")).expanduser()
    installed = json.loads(path.read_bytes())["installed"]
    config = {k: installed[k] for k in ("client_id", "client_secret")}
    verifier, state = secrets.token_urlsafe(48), secrets.token_urlsafe(32)
    scopes = [READ, SEND] if allow_send else [READ]

    class Callback(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self, *args):
            pass

        def do_GET(self):
            url = urlsplit(self.path)
            query = parse_qs(url.query)
            if self.headers.get("Host") != host or url.path != "/" or query.get("state") != [state]:
                self.send_error(400)
                return
            server.code = query.get("code", [""])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(b"Return to Genie Chat setup. You can close this tab.")

    with HTTPServer(("127.0.0.1", 0), Callback) as server:
        host = "127.0.0.1:" + str(server.server_port)
        redirect = "http://" + host + "/"
        params = dict(client_id=config["client_id"], redirect_uri=redirect, response_type="code",
                      state=state, scope=" ".join(scopes), access_type="offline", prompt="select_account consent",
                      code_challenge_method="S256", code_challenge=_b64(hashlib.sha256(verifier.encode()).digest()))
        if not webbrowser.open("https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params)):
            raise RuntimeError()
        deadline = time.monotonic() + 180
        server.timeout = 1
        while not hasattr(server, "code") and time.monotonic() < deadline:
            server.handle_request()
        if not getattr(server, "code", None):
            raise PermissionError()
    grant = _token(config, code=server.code, redirect_uri=redirect, code_verifier=verifier,
                   grant_type="authorization_code")
    if not set(scopes).issubset(grant["scope"].split()) or not grant["refresh_token"]:
        raise PermissionError()
    return dict(config, refresh_token=grant["refresh_token"], account=_gmail_account(grant["access_token"]))


def _mail(token, resource, data=None, **query):
    url = "https://gmail.googleapis.com/gmail/v1/users/me/" + resource
    if query:
        url += "?" + urlencode(query, doseq=True)
    headers = {"Authorization": "Bearer " + token}
    if data is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(data).encode()
    return _json(Request(url, data, headers))


def _account(identifier):
    if not identifier:
        raise ValueError()
    return hashlib.sha256(str(identifier).encode()).hexdigest()


def _gmail_account(token):
    profile = _mail(token, "profile", fields="emailAddress")
    return _account(profile["emailAddress"].strip().casefold())


def _plain(part):
    if part.get("filename"):
        return None
    if part.get("mimeType") == "text/plain":
        data = part.get("body", {}).get("data")
        if data:
            return base64.urlsafe_b64decode(data + "==").decode("utf-8", errors="replace")[:4096]
    if part.get("mimeType", "").startswith("multipart/"):
        for child in part.get("parts", []):
            text = _plain(child)
            if text:
                return text


def _rows(thread):
    rows = sorted((m for m in thread.get("messages", [])
                   if not {"DRAFT", "TRASH", "SPAM"}.intersection(m["labelIds"])),
                  key=lambda m: int(m["internalDate"]))
    return rows if any("INBOX" in m["labelIds"] for m in rows) else []


def _header(row, name):
    values = [h["value"] for h in row["payload"]["headers"] if h["name"].lower() == name]
    return values[0] if len(values) == 1 and not re.search(r"[\r\n\0]", values[0]) else ""


def _sender(source):
    try:
        sender = policy.default.header_factory("From", _header(source, "from"))
        if sender.defects or len(sender.addresses) != 1:
            return ""
        address = sender.addresses[0].addr_spec
        if re.fullmatch(r"[a-zA-Z0-9._+%-]+@[a-zA-Z0-9.-]+", address):
            return address
    except (ValueError, IndexError):
        pass
    return ""


def _reply_target(rows):
    # Reply only to a single, unambiguous sender. Never follow Reply-To or CC.
    source = next((m for m in reversed(rows) if "SENT" not in m["labelIds"]), None)
    if source is None:
        return None, "", ""
    ref = _header(source, "message-id")
    if not re.fullmatch(r"<[^<>\s@]+@[^<>\s@]+>", ref):
        ref = ""
    return source, _sender(source), ref


def _reply(config, token, params, remote_id, rows):
    source, address, ref = _reply_target(rows)
    if not ref or not _approved("gmail", config, params, address):
        return {"error": "destination_changed"}
    mail = EmailMessage()
    mail["To"] = address
    mail["Subject"] = _header(source, "subject")
    mail["References"] = mail["In-Reply-To"] = ref
    mail.set_content(params["text"])
    sent = _mail(token, "messages/send", data=dict(threadId=remote_id, raw=_b64(mail.as_bytes(policy=policy.SMTP))))
    return {"sent": True} if sent.get("id") else {"error": "send_unconfirmed"}


async def _gmail(config, op, params):
    auth = await asyncio.to_thread(_token, config, refresh_token=config["refresh_token"], grant_type="refresh_token")
    token = auth["access_token"]
    if await asyncio.to_thread(_gmail_account, token) != config["account"]:
        return {"error": "reconnect"}
    before = params.get("before")
    if op == "list":
        query = dict(labelIds="INBOX", maxResults=10)
        if before:
            query["pageToken"] = before
        page = await asyncio.to_thread(_mail, token, "threads", **query)

        async def preview(item):
            key = item["id"]
            if not re.fullmatch("[0-9a-f]{1,32}", key):
                raise ValueError()
            thread = await asyncio.to_thread(_mail, token, "threads/" + key, format="metadata",
                                             metadataHeaders=["From", "Subject", "Message-ID"])
            rows = _rows(thread)
            if thread["id"] != key or not rows:
                return None
            last = rows[-1]
            source, address, ref = _reply_target(rows)
            return dict(jid=_jid(config, key), address=address, name=_header(last, "subject")[:250] or address or "(No subject)",
                        text=html.unescape(last.get("snippet", ""))[:250] or address, at=int(last["internalDate"]),
                        mine="SENT" in last["labelIds"], unread=sum("UNREAD" in m["labelIds"] for m in rows),
                        lastInbound=int(source["internalDate"]) if source else 0, canSend=bool(config["send"] and address and ref))
        items = await asyncio.gather(*(preview(item) for item in page.get("threads", [])[:10]))
        result = {"chats": [item for item in items if item]}
        if page.get("nextPageToken"):
            result["before"] = page["nextPageToken"]
        return result

    key = _destination(config, params)
    thread = await asyncio.to_thread(_mail, token, "threads/" + key, format="full" if op == "thread" else "metadata")
    rows = _rows(thread)
    if thread["id"] != key or not rows:
        return {"error": "not_found"}
    if op == "send":
        return await asyncio.to_thread(_reply, config, token, params, key, rows)
    senders = {_sender(row) for row in rows if "SENT" not in row["labelIds"]}
    if before:
        rows = rows[:next(i for i, row in enumerate(rows) if row["id"] == before)]
    messages = []
    for row in rows[-PAGE:]:
        mine = "SENT" in row["labelIds"]
        text = _plain(row["payload"]) or html.unescape(row.get("snippet", "")) or "[Non-text message]"
        if not mine and len(senders) > 1:
            text = (_sender(row) or "[Unknown sender]") + "\n" + text
        messages.append(dict(id=row["id"], mine=mine, at=int(row["internalDate"]), text=text))
    result = {"messages": messages}
    if len(rows) > PAGE:
        result["before"] = messages[0]["id"]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("connect", "disconnect"))
    parser.add_argument("provider", choices=PROVIDERS)
    parser.add_argument("--allow-send", action="store_true", help="allow reviewed replies in existing conversations")
    args = parser.parse_args()
    if args.action == "disconnect":
        try:
            _path(args.provider).unlink(missing_ok=True)
        except FileNotFoundError:
            pass
        print("Local connection removed. Revoke the session in your provider's security settings too.")
        return
    _path(args.provider, True)
    config = _connect_gmail(args.allow_send) if args.provider == "gmail" else asyncio.run(_connect_telegram())
    _save(args.provider, config, args.allow_send)
    print("Connected with reviewed replies enabled." if args.allow_send else "Connected for reading only.")


if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt):
        raise SystemExit("Setup failed. Check private directory permissions, app credentials and account consent.") from None
