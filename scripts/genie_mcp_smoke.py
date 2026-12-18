"""Local Codex + stdio MCP + loopback Iroh smoke. Python 3.11+, iroh 1.1, websockets 13.1."""
import asyncio, base64, contextlib, json, os, runpy, secrets, shutil, signal, socket, sys, tempfile, time, uuid
from pathlib import Path
import iroh
import websockets

ROOT = Path(__file__).resolve().parents[1]
BINARY = Path(os.getenv("GENIE_TEST_CODEX") or shutil.which("codex")).resolve()
SANDBOX = os.getenv("GENIE_TEST_SANDBOX","read-only")
assert SANDBOX in ("read-only","workspace-write")
SPLIT = os.getenv("GENIE_TEST_SPLIT")=="1"
DENIED = os.getenv("GENIE_TEST_DENIED")=="1"
APPROVAL = "never" if DENIED else "on-request"
if BINARY.suffix == ".js":
    BINARY = next(BINARY.parents[2].glob("codex-*/vendor/*/bin/codex"))


def fixtures(root, address):
    # Use the actual connector, with only transport defaults and device label
    # changed in a disposable copy of the helper. No discovery or public relay.
    (root / "scripts").mkdir()
    (root / "docs").mkdir()
    connector = root / "scripts/genie_mcp.py"
    shutil.copyfile(ROOT / "scripts/genie_mcp.py", connector)
    source = (ROOT / "docs/genie-peer.py").read_text()
    addr = 'iroh.EndpointAddr(iroh.EndpointId.from_string(c["peer"]),None,[])'
    assert addr in source and "preset=iroh.preset_n0()" in source
    source = source.replace(addr, addr[:-3] + repr([address]) + ")")
    source = source.replace("preset=iroh.preset_n0()",
        'preset=iroh.preset_minimal(),bind_addr="127.0.0.1:0",relay_mode=iroh.RelayMode.disabled()')
    source = source.replace("platform.node()", '"Fixture"')
    helper = root / "docs/genie-peer.py"
    helper.write_text(source)
    return connector, runpy.run_path(str(helper))


class Model:
    """Script one explicit MCP invocation per turn, then end each turn."""
    def __init__(self, mid):
        self.calls = [
            ("genie_connect", {}),
            ("genie_reply", {"id": mid, "text": "REPLY_FROM_A"}),
            ("genie_reply", {"id": mid, "text": "FORBIDDEN_LATER"}),
            ("genie_status", {}),
            ("genie_reply", {"id": mid, "text": "FORBIDDEN_FROM_B"}),
        ]
        self.count = 0

    async def __call__(self, reader, writer):
        try:
            header = (await reader.readuntil(b"\r\n\r\n")).decode("ascii")
            headers = {k.strip().lower(): v.strip() for k, v in
                       (line.split(":", 1) for line in header.split("\r\n")[1:] if ":" in line)}
            body = await reader.readexactly(int(headers.get("content-length", "0")))
            if not header.startswith("POST /v1/responses "):
                writer.write(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                await writer.drain()
                return
            index, followup = divmod(self.count, 2)
            self.count += 1
            name, args = self.calls[index]
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")

            def emit(kind, **data):
                event = "response." + kind
                writer.write(("event: " + event + "\ndata: " + json.dumps(dict(type=event, **data)) + "\n\n").encode())

            meta = dict(id="resp_" + str(self.count), object="response", created_at=int(time.time()), model="gpt-5.4")
            emit("created", response=dict(**meta, status="in_progress", output=[]))
            if not followup:
                if index == 1:
                    assert b"PHONE_TO_A" in body and args["id"].encode() in body
                if index >= 3:
                    assert b"PHONE_TO_A" not in body and self.invitation.encode() not in body
                tools = [t for t in json.loads(body)["tools"] if name in json.dumps(t)]
                assert tools, "connector not visible to local model"
                fn = tools[0]["name"]
                item = dict(type="function_call", id=f"fc_{index}", call_id=f"call_{index}",
                            name=fn, arguments=json.dumps(args), status="completed")
                if tools[0]["type"] == "namespace":
                    item.update(namespace=fn, name=name)
                emit("output_item.added", output_index=0, item={**item, "status": "in_progress", "arguments": ""})
                emit("function_call_arguments.delta", output_index=0, item_id=item["id"], delta=item["arguments"])
            else:
                item = dict(type="message", role="assistant", id=f"msg_{index}", status="completed",
                            content=[dict(type="output_text", text="STUB_DONE", annotations=[])])
                emit("output_item.added", output_index=0, item={**item, "status": "in_progress", "content": []})
                emit("output_text.delta", output_index=0, content_index=0, item_id=item["id"], delta="STUB_DONE")
            emit("output_item.done", output_index=0, item=item)
            emit("completed", response=dict(**meta, status="completed", output=[item],
                                          usage=dict(input_tokens=7, output_tokens=3, total_tokens=10)))
            await writer.drain()
        except (ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            writer.close()


async def exercise(ws, ep, peer, mid, model, cwd):
    async def rpc(method, **params):
        await ws.send(json.dumps(dict(id=999, method=method, params=params)))
        while True:
            value = json.loads(await ws.recv())
            if value.get("id") != 999:
                continue
            if "error" in value:
                raise RuntimeError(method + " rejected")
            return value["result"]

    async def start(target, text):
        return await rpc("turn/start", threadId=target, input=[dict(type="text", text=text, text_elements=[])])

    async def finished(target, tool):
        result = None
        async with asyncio.timeout(14):
            while True:
                event = json.loads(await ws.recv())
                params = event.get("params", {})
                if "id" in event and "method" in event:
                    # Simulate the owner approving only this synthetic invocation.
                    assert not DENIED
                    assert params["_meta"]["tool_name"]==tool
                    assert event["method"]=="mcpServer/elicitation/request"
                    assert params["threadId"]==target and params["serverName"]=="genie_fixture"
                    await ws.send(json.dumps(dict(id=event["id"],jsonrpc="2.0",result=dict(action="accept",content=None,_meta=None))))
                if event.get("method") == "item/completed" and params["item"]["type"] == "mcpToolCall":
                    result = params["item"]
                    assert params["threadId"] == target and result["tool"] == tool
                if event.get("method") == "turn/completed":
                    assert params["threadId"] == target and params["turn"]["status"] == "completed"
                    assert result, "no completed MCP tool call"
                    return result

    await rpc("initialize", clientInfo=dict(name="smoke", version="1"), capabilities=dict(experimentalApi=True))
    await ws.send('{"method":"initialized"}')

    async def new():
        thread = await rpc("thread/start", cwd=str(cwd), modelProvider="stub", model="gpt-5.4",
                           sandbox=SANDBOX, approvalPolicy=APPROVAL, ephemeral=False)
        assert thread["modelProvider"] == "stub" and thread["sandbox"]["type"] == {"read-only":"readOnly","workspace-write":"workspaceWrite"}[SANDBOX]
        return thread["thread"]["id"]

    a, b = await new(), await new()
    assert a != b
    claim = secrets.token_bytes(16)
    raw = bytes.fromhex(str(ep.id())) + claim
    invitation = "Connect via https://assistant.akeyo.io/agent.txt GC1-" + base64.urlsafe_b64encode(raw).decode()
    model.invitation = invitation
    await start(a, invitation)
    pair = asyncio.create_task(finished(a, "genie_connect"))
    if DENIED:
        failure = await pair
        assert failure["status"]=="failed" and "approval" in failure["error"]["message"].lower()
        assert not peer["HOME"].exists()
        print("PASS disabled approval did not start a worker or save a claim")
        return
    incoming = asyncio.create_task(ep.accept_next())
    done,_ = await asyncio.wait([pair,incoming], timeout=15,return_when=asyncio.FIRST_COMPLETED)
    if incoming not in done:
        incoming.cancel()
        assert (await pair)["status"]=="completed", "Connector rejected pairing"
        raise AssertionError("No Iroh connection")
    offer = incoming.result()
    conn = await (await offer.accept()).connect()
    stream = await conn.accept_bi()

    async def send(**msg):
        await stream.send().write_all(peer["frame"](msg))

    async def read():
        while True:
            msg = await asyncio.wait_for(peer["receive"](stream.recv().read_exact), 8)
            if msg["kind"] != "ping":
                return msg
            await send(kind="pong")

    hello = await read()
    assert hello["kind"] == "hello" and hello["claim"] == claim.hex()
    assert hello["profile"]["scope"] == "agent" and hello["profile"]["via"] == "codex"
    await send(kind="welcome", v=1, receipts=True)
    result = await pair
    assert result["status"] == "completed" and result["arguments"] == {}
    assert "GC1-" not in json.dumps(result)
    linked = json.loads(result["result"]["content"][0]["text"])
    assert linked["paired"] and linked["online"]
    assert linked["session"]==("queue_only" if SPLIT else "active")
    print("PASS synthetic pairing with empty tool arguments", flush=True)
    await send(kind="text", id=mid, text="PHONE_TO_A")
    result = await finished(a, "genie_reply")
    assert result["status"] == "completed"
    while True:
        msg = await read()
        if msg["kind"] == "text":
            assert msg["text"] == "REPLY_FROM_A"
            await send(kind="received", id=msg["id"])
            break
        assert msg["kind"] == "receipt" and msg["id"] == mid
        if msg.get("token"):
            await send(kind="received", id=msg["token"])
    print("PASS idle thread received the phone event and replied over Iroh", flush=True)
    await start(a, "This desktop turn is unrelated to the earlier event.")
    stale = await finished(a, "genie_reply")
    assert stale["status"]=="failed" and json.loads(stale["result"]["content"][0]["text"])["error"]=="current_phone_event_required"
    print("PASS historical phone event did not authorize a later desktop turn", flush=True)
    await start(b, "Check whether this thread has a phone.")
    status = await finished(b, "genie_status")
    await start(b, "Try an unrelated synthetic event.")
    denied = await finished(b, "genie_reply")
    assert status["status"]=="completed" and not json.loads(status["result"]["content"][0]["text"])["paired"]
    assert denied["status"]=="failed" and json.loads(denied["result"]["content"][0]["text"])["error"]=="no_paired_agent"
    assert model.count == 10
    for target in (a,b):
        page = await rpc("thread/items/list", threadId=target, limit=32, sortDirection="desc", deferImages=True)
        users = [v["item"] for v in page["data"] if v["item"]["type"] == "userMessage"]
        assert sum("PHONE_TO_A" in json.dumps(item) for item in users) == int(target == a)
    await send(kind="unlink")
    print("PASS adjacent thread remained isolated")


async def run(root, ep, stub, model, mid):
    home = root / "home"
    ch = home / ".codex"
    ch.mkdir(parents=True)
    cwd = root / "project"
    cwd.mkdir()
    (root / "tmp").mkdir()
    proxy = "http://127.0.0.1:1"
    env = dict(HOME=str(home), CODEX_HOME=str(ch), GENIE_CHAT_HOME=str(root / "fixtures"),
               TMPDIR=str(root / "tmp"), PATH="/usr/bin:/bin", LANG="en_US.UTF-8",
               HTTP_PROXY=proxy, HTTPS_PROXY=proxy, ALL_PROXY=proxy, NO_PROXY="localhost,127.0.0.1")
    os.environ.clear()
    os.environ.update(env)
    address = next(s for s in ep.bound_sockets() if s.startswith("127.0.0.1:"))
    connector, peer = fixtures(root, address)
    with socket.socket() as s:
        s.bind(("127.0.0.1",0))
        url = "ws://127.0.0.1:" + str(s.getsockname()[1])
        target_url = url
        if SPLIT:
            with socket.socket() as second:
                second.bind(("127.0.0.1",0))
                target_url = "ws://127.0.0.1:" + str(second.getsockname()[1])
    (ch / "config.toml").write_text(f"""
model_provider = "stub"
model = "gpt-5.4"
approval_policy = "{APPROVAL}"
sandbox_mode = "{SANDBOX}"
cli_auth_credentials_store = "file"
check_for_update_on_startup = false
web_search = "disabled"
[analytics]
enabled = false
[feedback]
enabled = false
[mcp_servers.genie_fixture]
command = "{sys.executable}"
args = ["-B", "-P", "{connector}", "--server", "{target_url}"]
enabled = true
[mcp_servers.genie_fixture.env]
GENIE_CHAT_HOME = "{env['GENIE_CHAT_HOME']}"
PYTHONPATH = "{os.pathsep.join(str(Path(m.__file__).resolve().parents[1]) for m in (iroh,websockets))}"
HOME = "{home}"
CODEX_HOME = "{ch}"
[projects."{cwd}"]
trust_level = "trusted"
[model_providers.stub]
name = "Local stub"
base_url = "http://127.0.0.1:{stub.sockets[0].getsockname()[1]}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
""")
    hosts = []
    try:
        for endpoint in ([target_url,url] if SPLIT else [url]):
            proc = await asyncio.create_subprocess_exec(BINARY, "app-server", "--listen", endpoint,
                env=env, cwd=cwd, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
            hosts.append(proc)
        for _ in range(60):
            if proc.returncode is not None:
                raise RuntimeError("local app-server exited")
            try:
                ws = await websockets.connect(url, open_timeout=1, close_timeout=1)
                break
            except ConnectionRefusedError:
                await asyncio.sleep(.1)
        else:
            raise RuntimeError("no local listener")
        try:
            await exercise(ws, ep, peer, mid, model, cwd)
        finally:
            await ws.close()
    finally:
        for ctl in peer["HOME"].glob("*/control.json"):
            with contextlib.suppress(OSError, ValueError, asyncio.IncompleteReadError):
                await peer["client"](ctl.parent.name, "stop")
        for proc in hosts:
            if proc.returncode is None:
                os.killpg(proc.pid, signal.SIGTERM)
                try:
                    await asyncio.wait_for(proc.wait(), 3)
                except asyncio.TimeoutError:
                    os.killpg(proc.pid, signal.SIGKILL)
                    await proc.wait()


async def main():
    iroh.iroh_ffi.uniffi_set_event_loop(asyncio.get_running_loop())
    ep = await iroh.Endpoint.bind(iroh.EndpointOptions(preset=iroh.preset_minimal(),
        relay_mode=iroh.RelayMode.disabled(), bind_addr="127.0.0.1:0",
        secret_key=secrets.token_bytes(32), alpns=[b"genie/chat/1"]))
    try:
        mid = uuid.uuid4().hex
        model = Model(mid)
        with tempfile.TemporaryDirectory(prefix="genie-mcp-") as d:
            async with await asyncio.start_server(model, "127.0.0.1", 0) as stub:
                await asyncio.wait_for(run(Path(d).resolve(), ep, stub, model, mid), 45)
    finally:
        await ep.close()


if __name__ == "__main__":
    asyncio.run(main())
