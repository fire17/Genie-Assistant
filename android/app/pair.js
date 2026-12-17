// One-time code derives independent Iroh identities. It never enters a URL or the log.
let contact=null,deviceFault='',phoneModule;
const hexBytes=buffer=>Array.from(new Uint8Array(buffer),n=>n.toString(16).padStart(2,'0')).join('');
async function phoneDigest(bytes){return hexBytes(await crypto.subtle.digest('SHA-256',bytes))}
function failDevice(code){
 deviceFault=code;stop(code);deviceStatus()
}
function closePhoneLink(message){
 const c=contact;if(!c)return;
 contact=null;clearTimeout(c.timeout);
 try{c.stream?.close()}catch{}
 try{c.peer?.close()}catch{}
 if(!c.saved)GenieHost.cancelKey();
 if(devicePage==='pair')phonePair(message);
 if(devicePage==='settings')showDevice('settings')
}
async function pairWithOwner(code,diagnostics){
 if(contact)return;
 const c=contact={saved:false};
 const encoder=new TextEncoder(),decoder=new TextDecoder();
 const say=t=>by('pairStatus').textContent=t;
 const hash=side=>phoneDigest(encoder.encode('genie/phone/1/'+side+'/'+code));
 const deadline=ms=>{clearTimeout(c.timeout);c.timeout=setTimeout(()=>{if(c===contact)closePhoneLink(c.saved?'Diagnostics ended.':'Pairing timed out. Get a fresh code on the computer.')},ms)};
 deadline(45000);
 try{
  const key=GenieHost.requestKey();
  if(!key)throw Error();
  const print=(await phoneDigest(new Uint8Array(pcmBytes(key)))).slice(0,8).toUpperCase();
  const mod=await (phoneModule??=import('./irohman_web.js').then(async m=>{await m.default();return m}));
  if(c!==contact)return;
  const owner=mod.secretToNodeId(await hash('owner'));
  const peer=await mod.IrohLink.bind(await hash('phone'),'{}');
  if(c!==contact){peer.close();return}
  c.peer=peer;
  const stream=await peer.connect(owner,'genie/phone/1');
  if(c!==contact||stream.remoteId()!==owner){stream.close();throw Error()}
  c.stream=stream;
  async function write(text){
   const b=encoder.encode(text),frame=new Uint8Array(4+b.length);
   new DataView(frame.buffer).setUint32(0,b.length);
   frame.set(b,4);await stream.write(frame)
  }
  async function read(){
   const h=await stream.readExact(4),n=new DataView(h.buffer,h.byteOffset,4).getUint32(0);
   if(!n||n>65536)throw Error();
   const text=decoder.decode(await stream.readExact(n));
   if(c!==contact)throw Error();
   return text
  }
  await write(JSON.stringify({key,diagnostics}));
  const proof=GenieHost.challenge(await read());
  if(!proof)throw Error();
  await write(proof);
  deadline(300000);
  say('Match '+print.slice(0,4)+' '+print.slice(4)+' on the computer, then approve this phone.');
  const box=await read();
  if(c!==contact||!GenieHost.install(box))throw Error();
  c.saved=true;deviceFault='';deadline(12000);
  await write('stored');
  const mode=await read();
  if(mode!=='live'||!diagnostics){closePhoneLink('Realtime 2.1 is ready.');return}
  c.live=true;phonePair();
  while(contact===c){
   deadline(10000);
   const state=deviceFault?'error':!call?'idle':!call.ready?'connecting':call.generating?'responding':'listening';
   await write(JSON.stringify({state,assistant:GenieHost.selected(),fault:deviceFault}));
   if(await read()!=='ok')throw Error();
   await new Promise(r=>setTimeout(r,1800))
  }
 }catch{
  if(contact===c)closePhoneLink(c.saved?'Realtime 2.1 is ready. Diagnostics closed.':'Couldn’t pair. Check the code, connection and computer approval, then try again.')
 }
}
function phonePair(message='',replace=false){
 const saved=GenieHost.paired(),live=contact?.live,request=!contact&&(!saved||replace);
 const primary=by('devicePrimary'),secondary=by('deviceSecondary'),input=by('phoneCode');
 by('deviceCopy').textContent=live?'Sharing connection health with your computer while Genie stays open.':request?'On your computer, open More → Genie Link. Enter the one-time code below.':'Realtime 2.1 is set up on this phone. Your computer can be offline.';
 by('pairEntry').hidden=!request;
 by('phoneCode').value='';
 by('pairStatus').textContent=message||(live?'Connected · diagnostics only':request?'The code expires after five minutes.':'');
 by('forgetPhone').hidden=!saved||!!contact;
 primary.disabled=false;
 primary.textContent=request?'Pair this phone':contact&&!live?'Cancel pairing':'Done';
 secondary.textContent=live?'Stop sharing':request?'Cancel':contact?'':'Reconnect or share diagnostics';
 secondary.hidden=!!contact&&!live;
 primary.onclick=()=>deviceReady();
 secondary.onclick=()=>{
  if(contact)return closePhoneLink('Diagnostics closed.');
  if(request){if(saved)phonePair();else window.deviceBack()}
  else phonePair('',true)
 };
 if(!request)return;
 input.value='';by('sharePhone').checked=false;
 const value=()=>input.value.toUpperCase().replace(/[\s-]/g,'');
 (input.oninput=()=>{primary.disabled=!/^[2-9A-HJ-NP-Z]{20}$/.test(value())})();
 input.onkeydown=e=>{if(e.key==='Enter'&&!primary.disabled)primary.click()};
 primary.onclick=()=>{
  const code=value();input.value='';input.blur();
  by('pairEntry').hidden=by('forgetPhone').hidden=secondary.hidden=true;
  primary.textContent='Cancel pairing';primary.onclick=()=>closePhoneLink('Pairing cancelled.');
  by('pairStatus').textContent='Connecting…';
  pairWithOwner(code,by('sharePhone').checked)
 }
}
by('forgetPhone').onclick=()=>{
 if(confirm('Remove Realtime access from this phone? You can pair again later.')){
  closePhoneLink();GenieHost.forget();phonePair('Access removed from this phone.')
 }
};
