// Run the embedded desktop adapter against deterministic audio and signaling.
const assert=require('node:assert/strict');
const test=require('node:test'),vm=require('node:vm'),fs=require('node:fs');
test('a slow answer keeps the transport alive with silence and releases the microphone at hangup',async()=>{
 let capture,stopped=false,phase='ringing',muted=false;
 const audio=[],prompts=[];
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
 const window={addEventListener(){},waReply(id,s){assert(!JSON.parse(s).error)}};
 vm.runInNewContext(fs.readFileSync(__dirname+'/desktop.js','utf8'),{
  window,AudioContext:Audio,WebSocket:Socket,location:{hash:'#'+'a'.repeat(64)},history:{replaceState(){}},
  document:{head:{append(){}},createElement(){return {}}},sessionStorage:{setItem(){}},setInterval(){},
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stopped=true}}]})}},
  confirm:message=>{prompts.push(message);return true},fetch:async()=>({ok:true,json:async()=>({call:{phase,muted}})})
 });
 const request=op=>window.GenieWhatsApp.request(1,JSON.stringify({op}));
 const tick=()=>capture.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(1024).fill(.5)}});
 await request('pair');await request('watchPair');
 assert.equal(prompts.length,0);
 await request('dial');assert.equal(prompts.length,1);
 for(let i=0;i<160;i++)tick();
 assert.equal(audio.length,170);
 assert(audio.every(frame=>frame.length===960&&frame.every(sample=>!sample)));
 phase='active';await request('state');tick();tick();
 assert(audio.at(-1).every(sample=>sample===16383));
 muted=true;await request('mute');tick();
 assert(audio.at(-1).every(sample=>!sample));
 await request('hangup');assert(stopped)
});
