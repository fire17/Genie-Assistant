// The desktop adapter must not access the microphone on passive offers,
// on declined calls, or when the owner tapped a stale offer.
const assert=require('node:assert/strict');
const test=require('node:test'),fixture=require('./desktop-fixture.cjs');
test('incoming offers require Answer, revalidate the offer and only then ask for audio',async()=>{
 let access=0,stop=0,offer={id:'first',jid:'peer@example',phase:'incoming'};
 class Socket {
  constructor(){this.readyState=1;this.bufferedAmount=0;queueMicrotask(()=>this.onopen())}
  send(){}close(){this.readyState=3}
 }
 class Audio {
  resume(){} close(){}
  createMediaStreamSource(){return {connect(){},disconnect(){}}}
  createScriptProcessor(){return {connect(){},disconnect(){}}}
 }
 const {click,send,denied,ops,prompts}=fixture(r=>{
  if(r.op==='answer')offer.phase='active';
  return {call:offer}
 },{
  AudioContext:Audio,WebSocket:Socket,
  navigator:{mediaDevices:{getUserMedia:async()=>{access++;return {getTracks:()=>[{stop(){stop++}}]}}}}
 });
 const request=(op,id=offer.id)=>({op,id,jid:offer.jid});
 await send({op:'state'});await denied(request('answer'));
 assert.equal((await click(request('answer','expired'))).error,'expired');
 await click(request('reject'));assert.equal(access,0);
 assert.equal(ops.at(-1).phase,'confirmed');
 offer.id='second';await click(request('answer'));
 assert.equal(access,1);assert.equal(ops.at(-1).phase,'confirmed');
 assert.deepEqual(prompts,[]);
 await send(request('hangup'));assert.equal(stop,1)
});
