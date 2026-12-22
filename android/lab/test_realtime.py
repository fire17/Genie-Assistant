"""Offline tests use transient synthetic peers. Never open a user connection."""
import asyncio
import json
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec=importlib.util.spec_from_file_location("studio",Path(__file__).resolve().parents[2]/"scripts/genie_realtime.py")
studio=importlib.util.module_from_spec(spec)
spec.loader.exec_module(studio)
peer=studio.peer


class Realtime(unittest.IsolatedAsyncioTestCase):
    def test_component_metadata(self):
        tree=dict(revision=1,regions=["rows","marks"],parents={"marks":"rows"})
        self.assertEqual(peer.view_receipt(dict(tree,raw="ignored")),tree)
        branch=dict(revision=1,parent="rows",children=[],signals=["draft"])
        self.assertEqual(peer.view_receipt(dict(branch,content="ignored")),branch)
        for links in ({"rows":"marks","marks":"rows"},{"rows":"rows"},{"rows":"outside"},
                      {"rows":["marks"]},{"marks":1},["rows"]):
            self.assertIsNone(peer.view_receipt(dict(tree,parents=links)))
        for invalid in ({"parent":"#abcdef"},{"children":"marks"},{"children":["private text"]},
                        {"children":[{"name":"marks"}]},{"children":["x"]*33}):
            self.assertIsNone(peer.view_receipt(dict(branch,**invalid)))

    async def asyncSetUp(self):
        folder=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(peer,"HOME",folder))
        self.peers={}
        self.frames=[]
        for i in range(1,5):
            ref=str(i)*12
            peer.folder(ref).mkdir()
            peer.store(peer.folder(ref)/"peer.json",{"via":"codex","scope":"agent"})
            client=peer.Peer(ref)
            self.addCleanup(client.db.close)
            client.online=True
            client.design_enabled=True
            client.design.receive(dict(kind="designSession",sid=str(i)*32,group=i<4))
            async def write(m,host=client):
                self.frames.append((host.ref,m))
                host.design.receive(dict(kind="designAck",sid=m["sid"],id=m["id"],applied=True))
            client.write=write
            self.peers[ref]=client
            async def handler(r,w,host=client):await host.control(r,w)
            server=await asyncio.start_server(handler,"127.0.0.1",0)
            self.addAsyncCleanup(server.wait_closed)
            self.addCleanup(server.close)
            peer.store(peer.folder(ref)/"control.json",dict(port=server.sockets[0].getsockname()[1],key=client.key))

    def test_catalog(self):
        catalog=json.loads((Path(__file__).resolve().parents[2]/"src/chat/realtime-options.json").read_text())
        self.assertEqual(peer.DESIGN,{k:tuple(v[2]) for k,v in catalog.items()})
        self.assertTrue(peer.valid_design({"selectorGap":"center","searchShape":"round"}))
        for key in catalog:
            for step in peer.DESIGN_STEPS[key]:
                self.assertTrue(peer.valid_design({key:step}))
        self.assertFalse(peer.valid_design({"selectorGap":"22px"}))
        self.assertFalse(peer.valid_design({"shift":2}))
        self.assertFalse(peer.valid_design({"selectorGap":"left","text":"small"}))
        self.assertFalse(peer.valid_design({"text":"left"}))
        self.assertFalse(peer.valid_design({"selectorGap":"far","html":"example"}))

    async def test_targeting(self):
        a,b,c,d=self.peers
        one=await studio.select(dict(targets=[a]))
        two=await studio.select(dict(targets=[a,b,a,d]))
        group=await studio.select(dict(targets="all"))
        self.assertEqual(set(one),{a})
        self.assertEqual(set(two),{a,b})
        self.assertEqual(set(group),{a,b,c})
        for audience in (one,two,group):
            result=await studio.broadcast(audience,dict(text="large"))
            self.assertEqual(result,dict(previewed=len(audience),unconfirmed=0))
        self.assertEqual([ref for ref,_ in self.frames].count(a),3)
        self.assertEqual([ref for ref,_ in self.frames].count(c),1)
        self.assertNotIn(d,[ref for ref,_ in self.frames])
        self.peers[b].design.close()
        self.peers[a].design.receive(dict(kind="designSession",sid="a"*32,group=True))
        self.assertEqual(await studio.broadcast(group,{"text":"stock"}),{"previewed":1,"unconfirmed":2})
        self.assertEqual(self.frames[-1][0],c)
        for invalid in ([],None,[a,"*"],"..","ALL"):
            if invalid==[]:self.assertFalse(await studio.select(dict(targets=[])));continue
            with self.assertRaises(ValueError):await studio.select(dict(targets=invalid))

    async def test_session_scope_and_no_replay(self):
        a=next(iter(self.peers))
        client=self.peers[a]
        message=dict(kind="text",id="1"*32,design="1"*32)
        self.assertFalse(client.design.mark(dict(message,design="2"*32)))
        async def send(changes):return await peer.client(a,"design",id=message["id"],changes=changes)
        self.assertIn("error",await send({"text":"small"}))
        self.assertTrue(client.design.mark(message))
        for invalid in ({"palette":"url()"},{"text":"0px"},{"text":["large"]},{"css":"#glass{}"},{}):
            self.assertIn("error",await send(invalid))
        self.assertEqual(self.frames,[])
        self.assertTrue((await send({"palette":"lagoon"}))["previewed"])
        self.assertTrue((await send({"text":"large"}))["previewed"])
        self.assertEqual([m["seq"] for _,m in self.frames],[1,2])
        client.design.until=0
        self.assertIn("error",await send({"text":"large"}))
        self.assertFalse(client.db.execute("SELECT 1 FROM outgoing").fetchall())
        self.assertFalse(client.db.execute("SELECT 1 FROM messages").fetchall())

    async def test_visual_program_requires_latest_event_and_own_grant(self):
        design=peer.DesignWindow()
        start=dict(kind="designSession",sid="a"*32,group=True)
        msg=dict(kind="text",id="b"*32,design=start["sid"])
        query=dict(op="designView",id=msg["id"],view={"op":"catalog"})
        sent=[]
        async def write(m):
            sent.append(m)
            design.receive(dict(kind="designAck",sid=m["sid"],id=m["id"],view=dict(
                revision=3,regions=["shelf","search"],parents={"search":"shelf"},text="synthetic")))
        design.receive(start)
        design.mark(msg)
        self.assertIn("error",await design.preview(query,write))
        design.close()
        design.receive(dict(start,views=1))
        design.mark(msg)
        self.assertEqual(await design.preview(query,write),dict(revision=3,regions=["shelf","search"],parents={"search":"shelf"}))
        self.assertEqual(sent[0]["audience"],"single")
        design.mark(dict(msg,id="c"*32))
        late = dict(op="design",id=msg["id"],changes={"text":"large"})
        self.assertEqual(await design.preview(late,write), {"error":"current_preview_event_required"})
        self.assertIn("error",await design.preview(query,write))
        design.close()
        self.assertIn("error",await design.preview(query,write))
        self.assertEqual(len(sent),1)

    async def test_revocation_while_waiting(self):
        a=next(iter(self.peers))
        client=self.peers[a]
        async def write(packet):
            client.design.receive(dict(kind="designAck",sid="0"*32,id=packet["id"],applied=True))
            client.design.close()
        client.write=write
        self.assertEqual(await studio.broadcast({a:"1"*32},{"text":"large"}),dict(previewed=0,unconfirmed=1))

if __name__=="__main__":unittest.main()
