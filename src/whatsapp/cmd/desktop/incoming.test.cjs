// The desktop adapter must not access the microphone on passive offers,
// on declined calls, or when the owner confirmed a now-stale prompt.
const assert=require('node:assert/strict');
const test=require('node:test'),vm=require('node:vm'),fs=require('node:fs');
test('incoming offers are confirmed, revalidated and only then ask for audio',async()=>{
 let access=0,stop=0,ok=false,last,offer={id:'first',jid:'peer@example',phase:'incoming'};
 const ops=[];
 class Socket {
  constructor(){this.readyState=1;this.bufferedAmount=0;queueMicrotask(()=>this.onopen())}
  send(){}close(){this.readyState=3}
 }
 class Audio {
  resume(){} close(){}
  createMediaStreamSource(){return {connect(){},disconnect(){}}}
  createScriptProcessor(){return {connect(){},disconnect(){}}}
 }
 const window={addEventListener(){},waReply(id,s){last=JSON.parse(s)}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,AudioContext:Audio,WebSocket:Socket,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:{append(){}},createElement(){return {}}},sessionStorage:{setItem(){}},setInterval(){},
  navigator:{mediaDevices:{getUserMedia:async()=>{access++;return {getTracks:()=>[{stop(){stop++}}]}}}},
  confirm:()=>ok,fetch:async(_,data)=>{
   const r=JSON.parse(data.body);ops.push(r);
   if(r.op==='answer')offer.phase='active';
   return {ok:true,json:async()=>({call:offer})}
  }
 });
 const request=(op,id=offer.id)=>window.GenieWhatsApp.request(1,JSON.stringify({op,id,jid:offer.jid}));
 await request('state');await request('answer');assert.equal(last.error,'cancelled');
 ok=true;await request('answer','expired');assert.equal(last.error,'expired');
 await request('reject');assert.equal(access,0);
 assert.equal(ops.at(-1).phase,'confirmed');
 offer.id='second';await request('answer');
 assert.equal(access,1);assert.equal(ops.at(-1).phase,'confirmed');
 await request('hangup');assert.equal(stop,1)
});
