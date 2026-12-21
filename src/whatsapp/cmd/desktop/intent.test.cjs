const assert=require('node:assert/strict'),test=require('node:test'),fixture=require('./desktop-fixture.cjs');
const jid='100@lid',id='post',sendText={op:'send',jid,text:'Hello',id};
test('trusted foreground Send binds text, chat, quote, route and a single event dispatch',async()=>{
 const {tap,send,denied,ops,document,prompts}=fixture();
 await denied(sendText);
 for(const invalid of [{trusted:false},{phase:0},{control:{isConnected:false}},{control:{disabled:true}},{control:{closest:()=>true}}]){
  tap(sendText,invalid);await denied(sendText)
 }
 for(const key of ['focused','hidden']){
  document[key]=!document[key];tap(sendText);await denied(sendText);document[key]=!document[key]
 }
 for(const changed of [{jid:'other'},{text:'wrong'},{id:'other'},{flag:true},{phase:'confirmed'},{op:'revise'}]){
  tap(sendText);await denied({...sendText,...changed});await denied(sendText)
 }
 assert.deepEqual(ops,[]);
 tap(sendText,{type:'keydown'});assert.deepEqual(await send(sendText),{cached:true});await denied(sendText);
 assert.deepEqual(ops,[sendText]);assert.deepEqual(prompts,[])
});
test('sticker, reaction, edit, receipt and poll taps authorize only their original payload',async()=>{
 for(const data of [
  {op:'sendSticker',id,jid,before:'source',text:''},
  {op:'react',id,jid,text:'🎉'},{op:'revise',id,jid,text:'Correction'},
  {op:'sendReadReceipt',id,jid},{op:'createPoll',jid,text:'Coffee?',options:['Yes','No'],flag:true},
  {op:'votePoll',id,jid,text:'Coffee?',options:['Yes']}
 ]){
  const {tap,ops,denied,click,prompts}=fixture();
  tap(data);await denied({...data,text:'different'});await denied(data);
  assert.equal(ops.length,0);assert.equal((await click(data)).cached,true);await denied(data);
  assert.equal(ops.length,1);assert.deepEqual(prompts,[])
 }
});
test('an asynchronous direct invitation cannot authorize arbitrary messages',async()=>{
 const header='✦ Genie Chat · Invite\nGCF1.I.',begin={op:'invite',jid,header},invite={op:'send',jid,text:header+'A'.repeat(112)};
 const {tap,ops,send,denied}=fixture();
 tap(begin).disabled=true;await denied(sendText);await denied(invite);
 tap(begin).disabled=true;await send(invite);await denied(invite);
 assert.deepEqual(ops,[invite])
});
test('conference tap binds the reviewed roster, version and one short-lived ticket before audio',async()=>{
 const request={op:'reviewConference',jid:'111@g.us',before:'version',members:[{jid:'100@lid'},{jid:'101@lid'}]};
 const dial={op:'dialGroup',id:'ticket'};
 let microphones=0;
 const {send,tap,denied,advance,ops,prompts}=fixture(r=>r.op==='reviewConference'?{id:'ticket'}:r.op==='dialGroup'?{call:{phase:'ringing'}}:{},{
  AudioContext:class{resume(){}close(){}createMediaStreamSource(){return {connect(){}}}createScriptProcessor(){return {connect(){}}}},
  navigator:{mediaDevices:{getUserMedia(){microphones++;return {getTracks:()=>[]}}}},
  WebSocket:class{constructor(){queueMicrotask(()=>this.onopen())}send(){}}
 });
 await denied({...dial,phase:'confirmed'});
 tap(request);await denied({...request,before:'changed'});
 tap(request);await denied({...request,members:[...request.members].reverse()});
 tap(request);await send(request);await denied({...dial,id:'wrong'});await denied(dial);
 const button=tap(request);await send(request);button.isConnected=false;await denied(dial);
 tap(request);await send(request);advance(31_000);await denied(dial);
 tap(request);await send(request);await send({op:'cancelConference',id:'ticket'});await denied(dial);
 assert.equal(microphones,0);
 tap(request);await send(request);await send(dial);await denied(dial);
 assert.equal(microphones,1);assert.deepEqual(ops.at(-1),{...dial,phase:'confirmed'});
 assert.deepEqual(prompts,[])
});
test('the desktop rejects case-ambiguous operation and destination fields before host review',async()=>{
 const {ops,send}=fixture();
 assert.equal((await send({op:'state',Op:'send'})).error,'invalid');
 assert.equal((await send({...sendText,JID:'other'})).error,'invalid');
 assert.deepEqual(ops,[])
});
test('typing requires an active, non-private desktop and carries no draft',async()=>{
 const {window,document,ops,send,denied}=fixture();
 const hint={op:'typing',account:'c'.repeat(64),jid,phase:'composing'};
 await denied(hint);
 let secret=true;
 window.geniePrivacy={incognito:()=>secret};
 for(const phase of ['composing','recording','paused'])await denied({...hint,phase});
 secret=false;
 await denied({...hint,text:'Draft'});
 document.focused=false;await denied(hint);
 document.focused=true;document.hidden=true;await denied(hint);
 document.hidden=false;
 await send(hint);
 document.focused=false;
 await send({...hint,phase:'paused'});
 assert.deepEqual(ops,[hint,{...hint,phase:'paused'}])
});
