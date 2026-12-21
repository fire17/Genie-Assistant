"""Isolated agent hierarchy fixtures. No live sessions or phone data."""
import asyncio
import importlib.util
import json
import unittest
import websockets
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

spec = importlib.util.spec_from_file_location("chat", Path(__file__).resolve().parents[2]/"docs/genie-peer.py")
chat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chat)


def thread(ident, parent="parent", nickname="Research"):
    return dict(id=ident, parentThreadId=parent, preview="must not travel", name="title omitted",
                agentNickname=nickname, createdAt=12, cwd="private path", status=dict(type="idle"))


def event(method, **params):
    return dict(method="thread/"+method, params=params)


class FakeServer:
    def __init__(self):
        self.frames = asyncio.Queue()
        self.requests = []

    async def send(self, raw):
        rpc = json.loads(raw)
        self.requests.append(rpc)
        p = rpc["params"]
        rows = []
        if p["archived"]:
            rows.append(thread("archive"))
        elif p.get("cursor"):
            rows.extend([thread("a"),thread("compromised", "unrelated"),
                         thread("x","y"),thread("y","x")])
            self.push(event("status/changed", threadId="a",status=dict(type="active",activeFlags=["waitingOnApproval"])))
        else:
            rows.append(thread("nested", "a", "Verify"))
        token = "next" if not p["archived"] and "cursor" not in p else None
        self.push(dict(id=rpc["id"],result=dict(data=rows,nextCursor=token)))

    def push(self, data):
        self.frames.put_nowait(json.dumps(data))

    async def recv(self):
        return await self.frames.get()


class WatchTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.peer=SimpleNamespace(cfg=dict(target="parent"),write=AsyncMock())
        self.watch=chat.SubagentWatch(self.peer)
        self.watch.ws=FakeServer()

    async def test_scope_pages_archives_race_and_projection(self):
        watch=self.watch
        await watch.sync()
        for req in watch.ws.requests:
            self.assertEqual(req["method"],"thread/list")
            self.assertEqual(req["params"]["ancestorThreadId"],"parent")
            self.assertTrue(req["params"]["useStateDbOnly"])
        self.assertEqual(len(watch.ws.requests),3)
        m=self.peer.write.await_args.args[0]
        self.assertEqual(m["kind"],"subagents")
        self.assertTrue(m["available"])
        self.assertEqual(len(m["items"]),3)
        a,archive,child=m["items"]
        self.assertEqual([a["state"],archive["archived"],child["parent"]],["approval",True,a["id"]])
        self.assertRegex(a["id"],r"^[0-9a-f]{32}$")
        self.assertNotIn("must not travel",json.dumps(m))
        self.assertNotIn("title omitted",json.dumps(m))
        self.assertNotIn("private path",json.dumps(m))
        await watch.sync()
        self.peer.write.assert_awaited_once()
        self.assertEqual(chat.SubagentWatch(self.peer).opaque("a"),a["id"])

    async def test_lifecycle_without_poll(self):
        w=self.watch
        def change(method,**params):
            return w.change(w.event(event(method,**params)))
        self.assertFalse(change("started",thread=thread("other","unrelated")))
        self.assertTrue(change("started",thread=thread("a")))
        self.assertTrue(change("started",thread=thread("b","a")))
        self.assertFalse(change("status/changed",threadId="other",status=dict(type="idle")))
        self.assertTrue(change("status/changed",threadId="b",status=dict(type="active",activeFlags=["waitingOnUserInput"])))
        self.assertEqual(w.snapshot()[-1]["state"],"input")
        for action,flag in [("archived",True),("unarchived",False)]:
            self.assertTrue(change(action,threadId="b"))
            self.assertEqual(w.snapshot()[-1]["archived"],flag)
        self.assertTrue(change("closed",threadId="b"))
        self.assertEqual(w.snapshot()[-1]["state"],"unloaded")
        self.assertTrue(change("deleted",threadId="a"))
        self.assertEqual(w.snapshot(),[])
        await w.publish(False)
        self.peer.write.assert_awaited_once_with(dict(kind="subagents",available=False,items=[]))

    async def test_loopback_status_push_and_disconnect(self):
        # A private fake WebSocket server speaks the installed app-server schema.
        sent=asyncio.Queue()
        async def handle(ws):
            async for raw in ws:
                rpc=json.loads(raw)
                if rpc["method"]=="initialized":continue
                if rpc["method"]=="initialize":result={}
                else:
                    self.assertEqual(rpc["method"],"thread/list")
                    self.assertEqual(rpc["params"]["ancestorThreadId"],"parent")
                    result=dict(data=[] if rpc["params"]["archived"] else [thread("a")])
                await ws.send(json.dumps(dict(id=rpc["id"],result=result)))
                if rpc["params"].get("archived"):
                    await ws.send(json.dumps(event("status/changed",threadId="a",status=dict(type="active"))))
                    await ws.send(json.dumps(event("archived",threadId="a")))
                    await ws.close()
        async with websockets.serve(handle,"127.0.0.1",0) as server:
            port=server.sockets[0].getsockname()[1]
            self.peer.cfg.update(server=f"ws://127.0.0.1:{port}")
            self.peer.stop=asyncio.Event()
            self.peer.write=sent.put
            task=asyncio.create_task(self.watch.run())
            try:
                async with asyncio.timeout(3):
                    snapshots=[await sent.get() for i in range(4)]
                self.assertEqual(snapshots[0]["items"][0]["state"],"idle")
                self.assertEqual(snapshots[1]["items"][0]["state"],"running")
                self.assertTrue(snapshots[2]["items"][0]["archived"])
                self.assertFalse(snapshots[3]["available"])
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)

    async def test_stream_negotiated_only_for_agent_and_suspended_on_background(self):
        peer=object.__new__(chat.Peer)
        peer.stop=asyncio.Event()
        peer.cfg=dict(scope="agent",via="codex",target="parent")
        peer.tree_enabled=True
        peer.reader=SimpleNamespace(read_exact=None)
        async def receive(_):
            yield dict(kind="foreground",enabled=True)
            yield dict(kind="foreground",enabled=False)
        messages=receive(None)
        async def get(_):
            try:return await anext(messages)
            except StopAsyncIteration:
                peer.stop.set()
                return dict(kind="pong")
        with unittest.mock.patch.object(chat,"receive",get), unittest.mock.patch.object(chat.SubagentWatch,"run",new_callable=AsyncMock) as watch:
            await peer.listen()
            watch.assert_called_once()
            self.assertIsNone(peer.watch_task)
