"""Offline tests for a per-turn, per-thread Genie Chat MCP capability."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch
import uuid

file = Path(__file__).resolve().parents[2]/"scripts/genie_mcp.py"
spec = importlib.util.spec_from_file_location("connector",file)
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)


class Connector(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(host.peer,"HOME",root/"peers"))
        self.enterContext(patch.dict(os.environ,CODEX_HOME=str(root/"synthetic-home")))
        self.tid,self.turn = str(uuid.uuid4()),str(uuid.uuid4())
        self.meta = {"threadId":self.tid,"sessionId":self.tid,
                     "x-codex-turn-metadata":{"thread_id":self.tid,"turn_id":self.turn}}
        self.ref = "f"*12
        self.invite = "GC1-"+"A"*64
        self.line = "Connect via https://assistant.akeyo.io/agent.txt "+self.invite
        self.mid = uuid.uuid4().hex
        self.state = dict(target=self.tid,server=None,via="codex",scope="agent",hostConnector=True,peer="00"*32)
        self.client = self.enterContext(patch.object(host.peer,"client",new_callable=AsyncMock))
        self.launch = self.enterContext(patch.object(host.peer,"launch",new_callable=AsyncMock))
        self.login = self.enterContext(patch.object(host.peer,"login_service",return_value={"enabled":False}))
        self.current_input = host.current_input
        self.current = self.enterContext(patch.object(host,"current_input",new_callable=AsyncMock))
        self.current.return_value = ([self.phone_event(self.mid)],"active")
        self.enterContext(patch.object(host.peer.CodexRoute,"endpoint",return_value="fixture"))

    def bind(self,**overrides):
        path = host.index(self.tid)
        path.parent.mkdir(parents=True,exist_ok=True)
        folder = host.peer.folder(self.ref)
        folder.mkdir(parents=True,exist_ok=True)
        host.peer.store(folder/"peer.json",{**self.state,**overrides})
        host.peer.store(path,dict(channel=self.ref))

    def row(self,text,kind="userMessage",turn=None):
        return dict(item=dict(type=kind,content=[dict(type="text",text=text)]),turnId=turn or self.turn)

    def phone_event(self,mid):
        row = self.row(f"[Genie Chat · {self.ref} · {mid}]\nSynthetic message")
        row["item"]["clientId"] = str(uuid.UUID(hex=mid))
        return row

    async def tool(self,name,*,login=False,**arguments):
        r = await host.dispatch(dict(id=1,method="tools/call",params=dict(name=name,arguments=arguments,_meta=self.meta)),login=login)
        out = json.dumps(r)
        for secret in (self.invite,self.tid,self.turn,"SECRET","PRIVATE",self.ref):
            self.assertNotIn(secret,out)
        return json.loads(r["result"]["content"][0]["text"])

    def test_only_standalone_invitation_in_this_turn(self):
        row = self.row(self.line)
        self.assertEqual(host.invitation([self.row("ignored","mcpToolCall"),row],self.turn),self.invite)
        for rows in ([self.row(self.line,"agentMessage")],[self.row(self.line,turn="old")],
                     [self.row("cancel"),row],[self.row("quote "+self.line)],
                     [self.row(self.line+" and something else")],[self.row(self.invite)]):
            with self.assertRaises(host.Refused):
                host.invitation(rows,self.turn)

    def test_browser_link_preserves_current_helper_and_checks_same_endpoint(self):
        extra = "\nBrowser chat: https://assistant.akeyo.io/agent/index.html#chat="+"0"*64+".1893456000000"
        for line in (self.line+extra,(self.line+extra).replace("https://",r"https\://")):
            self.assertEqual(host.invitation([self.row(line)],self.turn),self.invite)
        for line in (extra,self.line+extra.replace("0"*64,"1"*64),self.line+extra+"#extra",self.line+extra+extra):
            with self.assertRaises(host.Refused):
                host.invitation([self.row(line)],self.turn)

    async def test_missing_and_conflicting_host_ids(self):
        with patch.object(host,"authorize") as authorize:
            for meta in ({},None,{**self.meta,"sessionId":"other"},{**self.meta,"threadId":str(uuid.uuid4())},
                         {**self.meta,"x-codex-turn-metadata":{"thread_id":self.tid}}):
                with self.assertRaises(host.Refused):
                    await host.call(dict(name="genie_connect",_meta=meta))
            authorize.assert_not_awaited()

    async def test_tool_cannot_select_a_target_or_secret(self):
        with patch.object(host,"authorize") as authorize:
            for field in ("code","threadId","channel","server","scope","path","autoApprove"):
                self.assertEqual((await self.tool("genie_connect",**{field:self.invite}))["error"],"invalid_arguments")
            authorize.assert_not_awaited()
        self.assertEqual((await self.tool("genie_status"))["paired"],False)

    async def test_idempotent_reconnect_and_reject_other_phone(self):
        self.bind()
        self.client.return_value = dict(paired=True,online=True,secret="PRIVATE")
        with patch.object(host,"authorize",return_value=(self.invite,"active")):
            self.assertTrue((await self.tool("genie_connect"))["paired"])
            self.bind(peer="aa"*32)
            self.assertEqual((await self.tool("genie_connect"))["error"],"unlink_previous_phone_first")
        self.launch.assert_not_awaited()

    async def test_bind_before_worker_launch_and_preserve_delayed_login_intent(self):
        self.current.return_value = ([self.row(self.line)],"notLoaded")
        async def slow(ref):
            stored,cfg = host.binding(self.tid,None)
            self.assertEqual(stored,ref)
            self.assertTrue(cfg["hostLogin"])
            self.assertEqual(cfg["server"],"unix://"+os.environ["CODEX_HOME"]+"/app-server-control/app-server-control.sock")
            return dict(connecting=True,channel=ref)
        self.launch.side_effect = slow
        self.assertTrue((await self.tool("genie_connect",login=True))["connecting"])
        ref,cfg = host.binding(self.tid,None)
        with patch.dict(os.environ,CODEX_HOME="/different-home"):
            self.assertEqual((await self.tool("genie_status"))["error"],"wrong_binding")
        self.login.assert_not_called()
        # The worker finishes later and consumes the opt-in. A status query
        # must report a subsequent intentional disable without undoing it.
        cfg.pop("claim")
        cfg.pop("hostLogin")
        host.peer.store(host.peer.folder(ref)/"peer.json",cfg)
        self.client.side_effect = FileNotFoundError()
        result = await self.tool("genie_status",login=True)
        self.assertTrue(result["paired"])
        self.assertFalse(result["online"] or result["login"])
        self.assertEqual(result["phase"],"worker_unavailable")
        self.login.assert_called_once_with(ref,"status")
        self.launch.assert_awaited_once()

    async def test_failed_launch_does_not_leave_an_active_binding(self):
        self.current.return_value = ([self.row(self.line)],"active")
        self.launch.side_effect = host.peer.StartupError(72)
        self.assertEqual((await self.tool("genie_connect"))["error"],"netmon-blocked")
        self.assertIsNone(host.binding(self.tid,None))
        self.assertEqual(list(host.peer.HOME.glob("*/peer.json")),[])
        self.login.assert_not_called()

    async def test_bindings_never_follow_other_targets_or_providers(self):
        for wrong in (dict(target="other"),dict(scope="gmail"),dict(via="monitor"),
                      dict(server="ws://127.0.0.1:1"),dict(hostConnector=False)):
            self.bind(**wrong)
            self.assertEqual((await self.tool("genie_status"))["error"],"wrong_binding")
        self.bind(revoked=True)
        self.assertFalse((await self.tool("genie_status"))["paired"])
        self.client.assert_not_awaited()

    async def test_reply_only_for_known_incoming_id_and_never_copy_a_code(self):
        self.bind()
        self.client.return_value = dict(error="unknown")
        self.assertIn("error",await self.tool("genie_reply",id=self.mid,text="hello"))
        self.client.return_value = dict(id=self.mid,status="delivered")
        self.assertIn("error",await self.tool("genie_reply",id=self.mid,text=self.line))
        self.assertTrue(all(call.args[1]=="status" for call in self.client.await_args_list))
        await self.tool("genie_reply",id=self.mid,text="hello")
        self.client.assert_awaited_with(self.ref,"reply",text="hello")
        await self.tool("genie_ack",id=self.mid)
        self.client.assert_awaited_with(self.ref,"ack",id=self.mid,status="read")
        await self.tool("genie_react",id=self.mid,emoji="👍")
        self.client.assert_awaited_with(self.ref,"react",id=self.mid,emoji="👍")

    async def test_design_preview_is_typed_and_bound_to_the_phone_event(self):
        self.bind()
        self.client.return_value = dict(id=self.mid,status="read")
        for changes in ({},{"text":"22px"},{"palette":"url(a)"},{"html":"hello"}):
            result = await self.tool("genie_ui_patch",id=self.mid,changes=changes)
            self.assertEqual(result["error"],"invalid_preview")
        self.assertTrue(all(call.args[1]=="status" for call in self.client.await_args_list))
        await self.tool("genie_ui_patch",id=self.mid,changes={"palette":"orchid"})
        self.client.assert_awaited_with(self.ref,"design",id=self.mid,changes={"palette":"orchid"})

    async def test_visual_tool_requires_event_and_valid_request(self):
        self.bind()
        self.client.return_value=dict(id=self.mid,status="read")
        for request in [{"op":"publish"},{"op":"present","base":1,"changes":{"html":"<div>"}},
                        {"op":"undo","base":True},{"op":"inspect","name":"body","extra":1}]:
            response=await self.tool("genie_ui_view",id=self.mid,view=request)
            self.assertEqual(response["error"],"invalid_preview")
        self.assertTrue(all(call.args[1]=="status" for call in self.client.await_args_list))
        query={"op":"inspect","name":"search"}
        await self.tool("genie_ui_view",id=self.mid,view=query)
        self.client.assert_awaited_with(self.ref,"designView",id=self.mid,view=query)

    async def test_writes_require_this_turn_and_the_bound_phone_event(self):
        self.bind()
        self.client.return_value = dict(id=self.mid,status="read")
        event = self.phone_event(self.mid)
        wrong = self.phone_event(self.mid)
        wrong["item"]["clientId"] = str(uuid.uuid4())
        other = self.phone_event(self.mid)
        other["item"]["content"][0]["text"] = f"[Genie Chat · bad · {self.mid}]\nWrong channel"
        for rows in ([dict(event,turnId="old")],[wrong],[other],[self.row("Cancel"),event],
                     [self.row(event["item"]["content"][0]["text"])], [self.phone_event(uuid.uuid4().hex)]):
            self.current.return_value = (rows,"active")
            for tool,kwargs in (("genie_ack",{}),("genie_react",dict(emoji="👍")),("genie_reply",dict(text="hello")),
                                ("genie_ui_view",dict(view={"op":"catalog"})),("genie_ui_patch",dict(changes={"text":"large"}))):
                with self.subTest(tool=tool):
                    result = await self.tool(tool,id=self.mid,**kwargs)
                    self.assertEqual(result["error"],"current_phone_event_required")
        self.assertTrue(all(c.args[1]=="status" for c in self.client.await_args_list))
        self.current.return_value = ([self.phone_event(uuid.uuid4().hex),event],"active")
        await self.tool("genie_ack",id=self.mid)
        self.client.assert_awaited_with(self.ref,"ack",id=self.mid,status="read")

    async def test_completed_turn_cannot_authorize_even_when_not_loaded(self):
        with patch.object(host.peer,"CodexRoute") as route:
            rpc = route.return_value
            rpc.thread_state = AsyncMock(return_value="notLoaded")
            rpc.call = AsyncMock(return_value=dict(data=[dict(id=self.turn,status="completed")]))
            with self.assertRaisesRegex(host.Refused,"active_user_request_required"):
                await self.current_input(self.tid,self.turn,None)
            rpc.call.assert_awaited_once_with("thread/turns/list",limit=1,itemsView="summary",deferImages=True)

    async def test_disconnected_errors_never_return_raw_exceptions(self):
        self.bind()
        self.client.side_effect = PermissionError("SECRET "+self.tid)
        self.assertIn("error",await self.tool("genie_status"))
