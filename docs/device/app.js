const $=id=>document.getElementById(id),picture=document.querySelector('canvas'),ctx=picture.getContext('2d',{alpha:false});
const encoder=new TextEncoder(),decoder=new TextDecoder(),local=['43721','43725'].includes(location.port)&&location.protocol==='http:';
let invite=null,endpoint=null,connection=null,queue=Promise.resolve(),generation=0,pressed,waiting,heartbeat;
let audio,mic,node,source,playingAt=0,active=false,stalls=0,lastFrame=0,lastStatus=0,joining=false;
const original=location.hash.slice(1);
if(original)history.replaceState(null,'',location.pathname);
const status=(text,hint)=>{$('status').textContent=text;$('hint').textContent=hint};
const valid=x=>x&&[x.peer,x.secret].every(v=>/^[a-f0-9]{64}$/.test(v))&&[x.run,x.build].every(v=>/^\d{1,15}$/.test(v))&&Number.isInteger(x.expires)&&x.expires>Date.now()/1000;
function parse(raw){
 try{return JSON.parse(atob(raw.split('#').pop()))}catch{return null}
}
function send(code,payload=new Uint8Array()){
 const conn=connection;if(!conn)return;
 const frame=new Uint8Array(payload.length+5);
 new DataView(frame.buffer).setUint32(0,payload.length+1);frame[4]=code.charCodeAt(0);frame.set(payload,5);
 queue=queue.then(()=>{if(conn===connection)return conn.write(frame)}).catch(()=>{if(conn===connection)leave('The connection closed. Reconnect to the active test.')});
}
async function output(){
 if(!audio||audio.state==='closed')audio=new AudioContext({sampleRate:24000,latencyHint:'interactive'});
 if(audio.state!=='running')await audio.resume()
}
function play(bytes){
 if(!audio||audio.state!=='running')return;
 const values=new Int16Array(bytes.slice(1).buffer);
 const b=audio.createBuffer(1,values.length,24000),floats=b.getChannelData(0);
 for(let i=0;i<values.length;i++)floats[i]=values[i]/32768;
 const n=audio.createBufferSource();n.buffer=b;n.connect(audio.destination);
 if(playingAt<audio.currentTime)playingAt=audio.currentTime+.055;
 n.start(playingAt);playingAt+=b.duration;
}
function mute(){
 if(node)node.port.onmessage=null;
 node?.disconnect();source?.disconnect();mic?.getTracks().forEach(t=>t.stop());mic=node=source=null;
 $('audio').textContent='Enable mic';$('audio').setAttribute('aria-pressed','false')
}
async function enable(){
 const token=generation;
 try{
  await output();
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
  if(token!==generation||!connection){stream.getTracks().forEach(t=>t.stop());return}
  mic=stream;
  if(!audio.loaded){await audio.audioWorklet.addModule('./device/mic.js');audio.loaded=true}
  if(!mic||token!==generation)return;
  source=audio.createMediaStreamSource(mic);node=new AudioWorkletNode(audio,'genie-mic',{numberOfOutputs:0});
  node.port.onmessage=({data})=>{if(active&&mic)send('M',new Uint8Array(data))};
  source.connect(node);
  $('audio').textContent='Mute mic';$('audio').setAttribute('aria-pressed','true')
 }catch{mute();if(active)send('E');status('Microphone unavailable','Allow microphone access, then try again. Touch controls still work.')}
}
$('audio').onclick=()=>{if(mic){if(active)send('E');mute()}else enable()};
$('tone').onclick=async()=>{await output();send('P')};
$('back').onclick=()=>send('K');$('home').onclick=()=>send('H');
function point(e){
 const r=picture.getBoundingClientRect();
 return [Math.max(0,Math.min(539,Math.floor((e.clientX-r.left)/r.width*540))),Math.max(0,Math.min(1169,Math.floor((e.clientY-r.top)/r.height*1170)))]
}
picture.onpointerdown=e=>{
 if(!e.isPrimary)return;
 picture.setPointerCapture(e.pointerId);pressed={p:point(e),t:performance.now()};output().catch(()=>{})
};
picture.onpointercancel=()=>pressed=null;
picture.onpointerup=e=>{
 if(!pressed||!e.isPrimary)return;
 const [x,y]=pressed.p,[a,b]=point(e),ms=Math.min(1600,Math.round(performance.now()-pressed.t));
 const payload=new DataView(new ArrayBuffer(10));
 [x,y,a,b,Math.hypot(x-a,y-b)<11&&ms<380?0:Math.max(ms,70)].forEach((v,i)=>payload.setUint16(i*2,v));
 send('X',new Uint8Array(payload.buffer));pressed=null
};
function leave(reason){
 generation++;joining=false;clearTimeout(waiting);clearInterval(heartbeat);
 mute();active=false;audio?.close().catch(()=>{});audio=null;playingAt=0;
 try{connection?.close();endpoint?.close()}catch{}
 endpoint=connection=null;queue=Promise.resolve();
 delete document.body.dataset.on;
 picture.hidden=true;ctx.clearRect(0,0,picture.width,picture.height);
 document.querySelector('.empty').hidden=false;document.querySelector('nav').hidden=true;
 $('session').hidden=$('disconnect').hidden=true;$('pair').hidden=false;
 $('launch').hidden=!local;$('launch').disabled=false;
 $('connect').disabled=false;
 $('waiting').textContent='Waiting for a session';
 $('join').open=valid(invite);$('connect').textContent=valid(invite)?'Reconnect':'Connect';
 status('Disconnected',reason)
}
$('disconnect').onclick=()=>leave('The test will shut down automatically. You can reconnect until it ends.');
window.addEventListener('pagehide',()=>leave('Session closed.'));
function report(s){
 $('fps').textContent=s.fps.toFixed(1)+' fps';
 $('time').textContent=Math.floor(s.seconds/60)+':'+String(s.seconds%60).padStart(2,'0');
 $('up').value=s.levels.user||0;$('down').value=s.levels.ai||0;
 lastStatus=Date.now();
 $('traffic').textContent=(s.mic/48000).toFixed(1)+' s in  ·  '+(s.output/48000).toFixed(1)+' s out';
 if(s.fps>0)lastFrame=lastStatus;
 stalls=s.fps<3?stalls+1:0;
 if(!s.guest)return status('Guest disconnected','Reopen Genie on Android. If the line is missing, restart the device test.');
 if(!s.voice)return status('Voice bridge offline','Check Genie Link on the Mac. The touchscreen remains connected.');
 if(s.active&&!mic)return status('Microphone off','Enable your mic to talk. The connection closes after 12 seconds without audio.');
 if(stalls>=2)return status('Slow screen updates','Check the relay and runner CPU. Audio has a separate capture queue.');
 status(s.active?'Listening on Android':'Connected via Iroh',s.active?'Tap the line again to end this call.':'Touch the Android screen to open apps. Enable the mic and tap the glowing line to speak.')
}
async function read(conn){
 while(conn===connection){
  const h=await conn.readExact(4),len=new DataView(h.buffer,h.byteOffset,4).getUint32(0);
  if(!len||len>196608)throw Error('Invalid frame');
  const d=await conn.readExact(len);
  if(conn!==connection)return;
  switch(String.fromCharCode(d[0])){
   case 'V':case 'D':{
    const partial=d[0]===68,coords=new DataView(d.buffer,d.byteOffset,d.byteLength);
    const img=await createImageBitmap(new Blob([d.subarray(partial?5:1)],{type:'image/jpeg'}));
    if(conn===connection){
     ctx.drawImage(img,partial?coords.getUint16(1):0,partial?coords.getUint16(3):0);
     if(partial)send('F');
     lastFrame=Date.now();
     picture.hidden=false;document.querySelector('.empty').hidden=true;document.querySelector('nav').hidden=false
    }
    img.close();break
   }
   case 'I':$('latency').textContent=Math.round(performance.now()-Number(decoder.decode(d.subarray(1))))+' ms';break;
   case 'Z':report(JSON.parse(decoder.decode(d.subarray(1))));break;
   case 'S':play(d);break;
   case 'B':active=true;$('tone').disabled=true;break;
   case 'E':active=false;$('tone').disabled=false;mute();if(audio){audio.close().catch(()=>{});audio=null;playingAt=0}break
  }
 }
}
function showRun(){
 $('run').href='https://github.com/fire17/Genie-Assistant/actions/runs/'+invite.run;$('run').hidden=false;
 $('run').textContent='Build '+invite.build+' · View test run ↗';
 $('copy').hidden=!local
}
async function connect(next){
 if(joining||connection)return;
 if(!valid(next))return status('Invite expired or invalid','Get a fresh private link from the local Genie Link window.');
 invite=next;showRun();clearTimeout(waiting);joining=true;
 const token=++generation;
 $('connect').disabled=true;$('waiting').textContent='Pairing with Android…';
 status('Connecting securely','Checking the identity of the Android test runner.');
 try{
  const mod=await import('./irohman_web.js');await mod.default();
  const peer=await mod.IrohLink.bind(invite.secret,'{}');
  if(token!==generation){peer.close();return}
  endpoint=peer;
  const conn=await peer.connect(invite.peer,'genie/android/1');
  if(token!==generation){conn.close();return}
  if(conn.remoteId()!==invite.peer)throw Error('Peer mismatch');
  connection=conn;joining=false;lastStatus=lastFrame=Date.now();stalls=0;
  send('G',encoder.encode('1'));$('session').hidden=$('disconnect').hidden=false;$('pair').hidden=true;
  document.body.dataset.on='';$('tone').disabled=false;
  status('Connected via Iroh','Waiting for the first Android frame.');
  heartbeat=setInterval(()=>{
   if(invite.expires<=Date.now()/1000)return leave('The test expired. Start a new Android session.');
   if(Date.now()-lastStatus>12000)return leave('No heartbeat. Check the workflow and reconnect.');
   if(Date.now()-lastFrame>6500)status('Display stalled','Check the guest and reconnect.');
   send('I',encoder.encode(String(Math.round(performance.now()))))
  },2000);
  await read(conn)
 }catch{if(token===generation)leave('Check the test run and relay connection. Only one viewer can use a session at a time.')}
}
$('copy').onclick=async()=>{
 if(!valid(invite))return;
 try{
  await navigator.clipboard.writeText('https://assistant.akeyo.io/device.html#'+btoa(JSON.stringify(invite)));
  $('copy').textContent='Private link copied';setTimeout(()=>$('copy').textContent='Copy private Pages link',2800)
 }catch{status('Copy failed','Allow clipboard access and retry.')}
};
$('connect').onclick=()=>{
 const raw=$('invite').value.trim();$('invite').value='';connect(raw?parse(raw):invite)
};
let attempts=0;
async function sync(start=false){
 if(connection||joining)return;
 try{
  const r=await fetch('./android-lab',{cache:'no-store',method:start?'POST':'GET',headers:{'X-Genie-Lab':'1'}});
  if(!r.ok)throw Error('unavailable');
  const v=await r.json();
  if(v.phase==='idle'){
   if(attempts)return leave('The test ended. Inspect the run for boot or network errors.');
   $('launch').hidden=false;return
  }
  if(valid(v)){invite=v;showRun();if(v.phase==='ready')return connect(v)}
  $('launch').hidden=true;$('waiting').textContent='Preparing the emulator';
  status('Starting Android','GitHub is booting the device and checking the installed APK, default assistant and light strip.');
  if(++attempts>160)throw Error('timeout');
  waiting=setTimeout(()=>sync(),4000)
 }catch{leave('Start Genie Link on your Mac or open a private invite.')}
}
$('launch').onclick=()=>{attempts=0;$('launch').disabled=true;sync(true)};
if(original)connect(parse(original));else if(local)sync();else $('join').open=true;
