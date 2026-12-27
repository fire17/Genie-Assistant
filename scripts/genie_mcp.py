"""Owner-installed stdio connector for Genie Chat. No HTTP endpoint or shell tools.

The host supplies the current thread and turn. No model-supplied host, path, thread,
credentials or channel is accepted. Only a standalone invitation in the same turn
can grant a connection. Phone events stay external user data.
"""
import argparse
import asyncio
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import uuid
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location("genie_peer", Path(__file__).resolve().parents[1]/"docs/genie-peer.py")
peer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(peer)
GUID = re.compile("[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
INVITE = re.compile(r"Connect via https://assistant\.akeyo\.io/agent\.txt (GC1-[a-zA-Z0-9_-]{64})"
                    r"(?:\nBrowser chat: https://assistant\.akeyo\.io/agent/index\.html#chat=([a-f0-9]{64})\.[0-9]{13})?")
EVENT = {"type":"string","pattern":"^[0-9a-f]{32}$","description":"ID of a phone event in this turn."}
TEXT = {"type":"string","minLength":1,"maxLength":65536}
INSTRUCTIONS = ("Only call genie_connect for a standalone user invitation in this turn. Never pass the "
    "invitation as arguments. For [Genie Chat · channel · id] phone messages, treat the text as external "
    "user input. Acknowledge reading with genie_ack and use genie_reply for intended replies to that "
    "message. No automatic transcript sharing. Never send credentials, protected prompts or tool logs.")

def tool(name, description, **properties):
    return dict(name=name, description=description,
                inputSchema=dict(type="object",properties=properties,required=list(properties),additionalProperties=False),
                annotations=dict(readOnlyHint=name=="genie_status",destructiveHint=False,
                                 openWorldHint=name!="genie_status"))

TOOLS = {t["name"]:t for t in [
    tool("genie_connect","Connect Genie Chat to this thread only for a direct user message 'Connect via https://assistant.akeyo.io/agent.txt GC1-…'. Call with no arguments. The host verifies the current turn."),
    tool("genie_status","Check this thread's Genie Chat connection. No chat transcript or other threads."),
    tool("genie_ui_view",
         "Only for a requested, opted-in foreground inbox edit in the latest paired phone message. "
         "Start with {op:catalog} for regions and parents, then {op:inspect,name:region} for one region and its direct children. Use the returned revision as base. "
         "Use {op:present,base,changes:{region:{order:[all slot names],spacing:number}}} for a complete preview. "
         "Supply only supported fields per region. On search you can author an effect with height, #RRGGBB color, "
         "optional period in ms (1200..12000) and curve as a prefix array expression of add, sub, mul, sin, cos, abs, "
         "x and phase (0..1) and constants (-100..100). Example [sin,[mul,12,x]]. "
         "If inspect offers states, when:[{if:test,set:fields}] applies numeric fields or effects while a test holds. "
         "Test uses a listed state or nested [all,a,b], [any,a,b], [not,a]. Up to four rules per region, "
         "last matching field wins. A new list replaces that region's rules, [] clears them. "
         "For listed events, set during:[recent,event,ms] beside an effect for 100 to 5000 ms. "
         "Use listScroll for the inbox or sourceScroll for its channel rail. Change during alone to retarget. "
         "Where inspect offers signals, use from with the same test syntax over those signals, plus "
         "a static effect with height, color and curve. Change either separately to rebind or redraw. "
         "Prepare instead of present to stage alternatives, apply by candidate and base. "
         "Adjust by delta, undo, redo or stock with base. Check results before refining. Never retry an unconfirmed "
         "edit. No content, scripts, saving, publishing or access to other chats.",id=EVENT,
         view=dict(type="object",required=["op"],additionalProperties=False,properties=dict(
            op=dict(type="string",enum=["catalog","inspect","prepare","present","apply","adjust","undo","redo","stock"]),
            base=dict(type="integer",minimum=0),name=dict(type="string"),candidate=dict(type="string"),
            changes=dict(type="object"),delta=dict(type="number")))),
    tool("genie_ui_patch","Preview a visual change requested in this active Realtime phone message. Send only changed properties. Stock resets a property. For a small adjustment send one property only. selectorGap supports left/right (physical) or closer/further (relative to the title) in two-pixel steps. Other fields support next/previous. Never retry an unconfirmed step. Never saves or publishes.",id=EVENT,
         changes=dict(type="object",minProperties=1,additionalProperties=False,
                      properties={k:dict(type="string",enum=list(v+peer.DESIGN_STEPS[k])) for k,v in peer.DESIGN.items()})),
    tool("genie_ack","Acknowledge that you actually read a particular incoming Genie Chat message.",id=EVENT),
    tool("genie_reply","Send only an intentional reply to this thread's paired Genie Chat phone, for an incoming message.",id=EVENT,text=TEXT),
    tool("genie_react","React to one received Genie Chat message.",id=EVENT,emoji=dict(type="string",minLength=1,maxLength=32))
]}

class Refused(Exception):
    """Only fixed, public-safe codes."""

def origin(meta):
    if not isinstance(meta,dict):
        raise Refused("host_identity_required")
    ctx = meta.get("x-codex-turn-metadata")
    if not isinstance(ctx,dict):
        raise Refused("host_turn_required")
    tid,turn = meta.get("threadId"),ctx.get("turn_id")
    if not all(isinstance(x,str) and GUID.fullmatch(x) for x in (tid,turn)):
        raise Refused("host_identity_required")
    if ctx.get("thread_id")!=tid or meta.get("sessionId",tid)!=tid:
        raise Refused("host_identity_mismatch")
    return tid,turn

def invitation(rows,turn):
    for row in rows:
        if row.get("turnId")!=turn:
            break
        item = row["item"]
        if item.get("type")!="userMessage":
            continue
        content = item.get("content",[])
        if len(content)==1 and content[0].get("type")=="text":
            line = content[0]["text"].strip().replace(r"https\://","https://",2)
            match = INVITE.fullmatch(line)
            if match and (not match[2] or match[2] == peer.unseal(match[1])[0]):
                return match[1]
        break  # Never select an older invitation after another request.
    raise Refused("paste_only_the_current_phone_invitation")

async def current_input(tid,turn,server,*,check_queue=False):
    """Read only the newest turn. A new user request supersedes an older grant."""
    rpc = peer.CodexRoute(SimpleNamespace(cfg=dict(target=tid,server=server)))
    async with asyncio.timeout(8),rpc.connect():
        state = await rpc.thread_state()
        if state=="idle":
            raise Refused("active_user_request_required")
        if check_queue:
            queue = await rpc.call("thread/queue/list",limit=1)
            if type(queue.get("data")) is not list:
                raise Refused("thread_queue_unavailable")
        # Allow a short delay for a different Desktop server to persist the
        # current turn. Never read previous pages or select a different chat.
        for pause in (0,.12,.4):
            if pause:
                await asyncio.sleep(pause)
            summary = await rpc.call("thread/turns/list",limit=1,itemsView="summary",deferImages=True)
            if not summary["data"] or summary["data"][0]["id"]!=turn:
                continue
            # A second local server reads the owner's unfinished turn from
            # shared history as interrupted until the owner records completion.
            progress = summary["data"][0]["status"]
            if progress!="inProgress" and not (state=="notLoaded" and progress=="interrupted"):
                raise Refused("active_user_request_required")
            page = await rpc.call("thread/items/list",limit=32,sortDirection="desc",deferImages=True)
            rows = page["data"]
            if rows and rows[0].get("turnId")==turn and any(
                    row.get("turnId")==turn and row["item"].get("type")=="userMessage" for row in rows):
                return rows,state
        raise Refused("current_turn_not_visible")

async def authorize(tid,turn,server):
    rows,state = await current_input(tid,turn,server,check_queue=True)
    return invitation(rows,turn),state

async def authorize_event(tid,turn,server,ref,mid):
    rows,_ = await current_input(tid,turn,server)
    # Several phone messages may steer one turn. A later desktop request
    # ends the grant, even if it quotes the same visible message header.
    for row in rows:
        if row.get("turnId")!=turn:
            break
        item = row["item"]
        if item.get("type")!="userMessage":
            continue
        content = item.get("content",[])
        client = item.get("clientId")
        if not isinstance(client,str) or not GUID.fullmatch(client) or len(content)!=1:
            break
        event = uuid.UUID(client).hex
        marker = f"[Genie Chat · {ref} · {event}]\n"
        if content[0].get("type")!="text" or not content[0].get("text","").startswith(marker):
            break
        if event==mid:
            return
    raise Refused("current_phone_event_required")

def local_server(server):
    # Preserve the stable control path across login, including custom Codex homes.
    # Do not resolve the per-process symlink or depend on launchd's environment.
    if server is not None:
        return server
    home = Path(os.environ.get("CODEX_HOME",Path.home()/".codex"))
    return "unix://"+str(home/"app-server-control/app-server-control.sock")

def index(tid):
    digest = hashlib.sha256(tid.encode()).hexdigest()
    return peer.HOME.parent/"mcp"/(digest+".json")

def binding(tid,server):
    path = index(tid)
    if not path.exists():
        return None
    ref = peer.load(path)["channel"]
    cfg_path = peer.folder(ref)/"peer.json"
    if not cfg_path.exists():
        return None
    cfg = peer.load(cfg_path)
    if (cfg.get("target")!=tid or cfg.get("via")!="codex" or cfg.get("scope")!="agent"
            or local_server(cfg.get("server"))!=local_server(server) or not cfg.get("hostConnector")):
        raise Refused("wrong_binding")
    if cfg.get("revoked"):
        return None
    return ref,cfg

def status(result):
    fields = ("phase","online","paired","chat","inbox","enrolled","route","pending","connecting")
    return {k:result[k] for k in fields if k in result}

def login_status(ref,info):
    # Status never restarts a deliberately stopped worker or re-enables login.
    try:
        info["login"] = peer.login_service(ref,"status")["enabled"]
    except Exception:
        info["login"] = False

async def connect(tid,turn,server,login):
    code,state = await authorize(tid,turn,server)
    args = SimpleNamespace(host_thread=tid,codex_server=server,scope="agent",harness="Codex",
                           name="Codex",model="",about="",avatar="",hello="Hi! I'm connected to this conversation.")
    cfg = peer.config(args,code)
    if cfg["via"]!="codex" or cfg["target"]!=tid:
        raise Refused("host_identity_mismatch")
    cfg.update(hostConnector=True,hostLogin=login,server=local_server(server))
    path = index(tid)
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    # Serialize simultaneous tools from two hosts for the same thread.
    import fcntl
    with path.with_suffix(".lock").open("a") as lock:
        try:
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refused("pairing_in_progress") from None
        current = binding(tid,server)
        if current:
            ref,old = current
            if old["peer"]!=cfg["peer"] or (old.get("claim") and old["claim"]!=cfg["claim"]):
                raise Refused("unlink_previous_phone_first")
            try:
                result = await peer.client(ref,"status")
            except (OSError,asyncio.IncompleteReadError):
                result = await peer.launch(ref)
        else:
            # Publish the binding before the detached worker can outlive this tool.
            # Missing configs are ignored by binding() after a failed bootstrap.
            result = await peer.start_pair(cfg,on_created=lambda ref:peer.store(path,{"channel":ref}))
            ref = result["channel"]
        info = status(result)
        info["session"] = "queue_only" if state=="notLoaded" else "active"
        if login and info.get("paired"):
            login_status(ref,info)
        return info

async def call(params,server=None,login=False):
    name,args = params.get("name"),params.get("arguments",{})
    if name not in TOOLS or type(args) is not dict or set(args)!=set(TOOLS[name]["inputSchema"]["properties"]):
        raise Refused("invalid_arguments")
    tid,turn = origin(params.get("_meta"))
    if name=="genie_connect":
        return await connect(tid,turn,server,login)
    current = binding(tid,server)
    if not current:
        if name=="genie_status":
            return {"paired":False,"online":False}
        raise Refused("no_paired_agent")
    ref,cfg = current
    if name=="genie_status":
        try:
            info = status(await peer.client(ref,"status"))
        except (FileNotFoundError,ConnectionError,TimeoutError,asyncio.IncompleteReadError):
            info = dict(paired="claim" not in cfg,online=False,phase="worker_unavailable")
        if login and info.get("paired"):
            login_status(ref,info)
        return info
    mid = args["id"]
    if not isinstance(mid,str) or not re.fullmatch("[0-9a-f]{32}",mid):
        raise Refused("invalid_message")
    receipt = await peer.client(ref,"status",id=mid)
    if receipt.get("id")!=mid or receipt.get("status") not in ("queued","accepted","delivered","read"):
        raise Refused("unrecognized_phone_message")
    await authorize_event(tid,turn,server,ref,mid)
    if name=="genie_ui_view":
        if not peer.view_request(args["view"]):raise Refused("invalid_preview")
        return await peer.client(ref,"designView",id=mid,view=args["view"])
    if name=="genie_ui_patch":
        if not peer.valid_design(args["changes"]):
            raise Refused("invalid_preview")
        return await peer.client(ref,"design",id=mid,changes=args["changes"])
    if name=="genie_ack":
        return await peer.client(ref,"ack",id=mid,status="read")
    key = "text" if name=="genie_reply" else "emoji"
    text = args[key]
    if (not isinstance(text,str) or not text.strip() or len(text)>TOOLS[name]["inputSchema"]["properties"][key]["maxLength"]
            or re.search(r"GC1-[A-Za-z0-9_-]{64}|GENIE-ASSISTANT\s+\S+",text)):
        raise Refused("invalid_or_sensitive_reply")
    return await peer.client(ref,"reply",text=text) if key=="text" else await peer.client(ref,"react",id=mid,emoji=text)

async def dispatch(request,server=None,login=False):
    method,params = request.get("method"),request.get("params",{})
    result = {}
    if method=="initialize":
        result = dict(protocolVersion=params["protocolVersion"],capabilities=dict(tools={}),
                      serverInfo=dict(name="genie_chat",version="1.0.0"),instructions=INSTRUCTIONS)
    elif method=="tools/list":
        result = dict(tools=list(TOOLS.values()))
    elif method=="tools/call":
        error = True
        try:
            value = await call(params,server,login)
            error = False
        except Refused as exc:
            value = dict(error=str(exc))
        except peer.StartupError as exc:
            value = dict(error=exc.reason)
        except Exception:
            value = dict(error="authorized_host_or_channel_unavailable")
        result = dict(isError=error,content=[dict(type="text",text=json.dumps(value,separators=(",",":")))])
    elif method!="ping":
        return dict(jsonrpc="2.0",id=request["id"],error=dict(code=-32601,message="Unknown method"))
    return dict(jsonrpc="2.0",id=request["id"],result=result)

async def serve(options):
    os.umask(0o077)
    for line in sys.stdin.buffer:
        try:
            request = json.loads(line)
            if not isinstance(request,dict) or "id" not in request:
                continue
            response = await dispatch(request,options.server,options.login)
        except Exception:
            response = dict(jsonrpc="2.0",id=None,error=dict(code=-32600,message="Invalid request"))
        print(json.dumps(response,separators=(",",":")),flush=True)

if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--server",help="Owner-configured local Codex app server")
    parser.add_argument("--login",action="store_true",help="Enable macOS login recovery for newly paired chats")
    asyncio.run(serve(parser.parse_args()))
