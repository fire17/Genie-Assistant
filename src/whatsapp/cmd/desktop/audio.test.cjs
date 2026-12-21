// Run the embedded desktop adapter against deterministic audio and signaling.
const assert=require('node:assert/strict');
const test=require('node:test'),fixture=require('./desktop-fixture.cjs');
test('a slow answer keeps the transport alive with silence and releases the microphone at hangup',async()=>{
 let capture,stopped=false,phase='ringing',muted=false;
 const audio=[];let dialed=false;
 class Socket {
  constructor(){this.readyState=1;this.bufferedAmount=0;queueMicrotask(()=>this.onopen())}
  send(b){if(typeof b!=='string')audio.push(b.slice())}
  close(){this.readyState=3}
 }
 class Audio {
  resume(){} close(){}
  createMediaStreamSource(){return {connect(){},disconnect(){}}}
  createScriptProcessor(){return capture={connect(){},disconnect(){}}}
 }
 const {click,send,denied,prompts}=fixture(r=>{
  if(r.op==='dial')dialed=true;
  return dialed?{call:{phase,muted}}:{}
 },{
  AudioContext:Audio,WebSocket:Socket,
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stopped=true}}]})}}
 });
 const request=op=>send({op});
 const tick=()=>capture.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(1024).fill(.5)}});
 await request('pair');await request('watchPair');
 assert.equal(prompts.length,0);
 const dial={op:'dial',jid:'100@lid'};
 await denied(dial);assert(!capture);
 await click(dial);assert.equal(prompts.length,0);
 await denied(dial);assert.equal((await click(dial)).error,'busy');
 for(let i=0;i<160;i++)tick();
 assert.equal(audio.length,170);
 assert(audio.every(frame=>frame.length===960&&frame.every(sample=>!sample)));
 phase='active';await request('state');tick();tick();
 assert(audio.at(-1).every(sample=>sample===16383));
 muted=true;await request('mute');tick();
 assert(audio.at(-1).every(sample=>!sample));
 await request('hangup');assert(stopped)
});
test('microphone returned after leaving the page is released without dialing',async()=>{
 let grant,released=false;
 const {click,ops,events}=fixture(()=>({}),{
  AudioContext:class{resume(){}close(){}},
  navigator:{mediaDevices:{getUserMedia(){return new Promise(resolve=>grant=resolve)}}}
 });
 const waiting=click({op:'dial',jid:'100@lid'});
 await new Promise(resolve=>setImmediate(resolve));
 events.pagehide();
 grant({getTracks:()=>[{stop(){released=true}}]});
 assert((await waiting).error);assert.equal(released,true);assert.deepEqual(ops.map(r=>r.op),['state'])
});
