const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./desktop-fixture.cjs');
const jid='201@g.us',transfer='00000000-0000-4000-8000-000000000012';
test('new local sticker needs the original tap, transfer, recipient and one-use authorization',async()=>{
 const {ops,tap,send,denied}=fixture();
 const begin={op:'beginUpload',jid,kind:'sticker'},request={op:'sendMadeSticker',jid,name:'Circle',sticker:'example',text:'reply-id'};
 await denied({...request,transfer,phase:'confirmed'});
 await denied({...begin,transfer});
 tap(begin);await send({...begin,transfer});
 await denied({...request,transfer,jid:'102@g.us'});
 await denied({...request,transfer:'wrong'});
 await denied({op:'upload',jid,transfer});
 assert.deepEqual(ops,[]);
 assert.deepEqual(await send({...request,transfer}),{cached:true});
 await denied({...request,transfer});
 assert.deepEqual(ops,[{...request,phase:'confirmed'}])
});
test('staged attachments and view-once media only send within the correct transfer',async()=>{
 for(const kind of ['upload','uploadVisualOnce']){
  const {tap,send,ops,denied,advance,events,document}=fixture();
  const begin={op:'beginUpload',jid,kind},start=async()=>{tap(begin,{type:'pointerup'});await send({...begin,transfer})};
  const part={op:kind==='upload'?'uploadPart':'uploadVisualPart',transfer,jid};
  const end={op:kind,transfer,jid};
  await denied(part);await denied(end);
  await start();await denied({...part,jid:'202@g.us'});await denied({...end,transfer:'wrong'});
  advance(15*60_000);await denied(end);
  await start();document.hidden=true;events.visibilitychange();document.hidden=false;await denied(end);
  await start();await send({op:'uploadCancel',jid,transfer});await denied(end);
  await start();await send(part);await send(end);await denied(end);
  assert.deepEqual(ops.map(x=>x.op),['uploadCancel',part.op,kind]);
  assert.equal(ops.at(-1).phase,kind==='upload' ? undefined:'confirmed')
 }
});
