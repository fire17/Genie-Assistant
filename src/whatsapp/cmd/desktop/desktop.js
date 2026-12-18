(()=>{
 const key=location.hash.slice(1)||sessionStorage.getItem('genie.launch');
 if(!key||!/^[a-f0-9]{64}$/.test(key)){document.body.textContent='Open Genie Chat from the desktop app.';return}
 sessionStorage.setItem('genie.launch',key);
 history.replaceState(null,'','/');
 document.title='Genie Chat';
 const style=document.createElement('style');
 style.textContent='body main,body main.editing{display:block;max-width:100%;width:min(100vw,calc((100svh - 30px)*.431757));padding:0;margin:15px auto}#studio,body footer{display:none!important}#stage{margin:0!important}';
 document.head.append(style);
 const post=async data=>{
  const response=await fetch('/request',{method:'POST',headers:{'X-Genie-Session':key,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!response.ok)throw Error('Unavailable');
  return response.json()
 };
 let call=null;
 function stop(){
  const c=call;call=null;
  if(!c)return;
  c.stream?.getTracks().forEach(t=>t.stop());
  c.capture?.disconnect();c.source?.disconnect();c.audio?.close();c.socket?.close()
 }
 async function start(){
  const c=call={audio:new AudioContext({sampleRate:16000})};
  try{
   await c.audio.resume();
   c.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   const socket=c.socket=new WebSocket('ws://'+location.host+'/audio');
   socket.binaryType='arraybuffer';
   await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
   socket.send(key);
   socket.onclose=()=>{if(call===c)stop()};
   let play=0;
   socket.onmessage=event=>{
    if(c!==call)return;
    const data=new Int16Array(event.data),buffer=c.audio.createBuffer(1,data.length,16000);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++)samples[i]=data[i]/32768;
    const time=c.audio.currentTime;if(play>time+.3)return;
    const track=c.audio.createBufferSource();track.buffer=buffer;track.connect(c.audio.destination);
    play=Math.max(play,time+.015);track.start(play);play+=buffer.duration
   };
   c.source=c.audio.createMediaStreamSource(c.stream);
   c.capture=c.audio.createScriptProcessor(1024,1,1);
   const frame=new Int16Array(960),silence=new Int16Array(960);let n=0;
   c.capture.onaudioprocess=ev=>{
    for(const sample of ev.inputBuffer.getChannelData(0)){
     frame[n++]=c.active?Math.max(-1,Math.min(1,sample))*32767:0;
     if(n===960){
      // Keep the local socket alive throughout ringing. Only send
      // microphone samples once WhatsApp has established the call.
      if(socket.readyState===1&&socket.bufferedAmount<8000)socket.send(c.active?frame:silence);
      n=0
     }
    }
   };
   c.source.connect(c.capture);c.capture.connect(c.audio.destination)
  }catch(error){stop();throw error}
 }
 window.GenieWhatsApp={desktop:true,async request(id,raw){
  const reply=data=>window.waReply(id,JSON.stringify(data));
  try{
   const r=JSON.parse(raw);
   if(r.op==='number')return reply({phone:''});
   const target=String(r.jid||'').split('@')[0].replace(/[^0-9-]/g,'');
   const prompt={react:(r.text?'React with '+r.text:'Remove reaction')+' on WhatsApp?\n'+r.name,revise:'Edit WhatsApp message?\n'+r.name+'\n\n'+r.text,revoke:'Delete for everyone on WhatsApp?\n'+r.name,dial:'Call '+target+' on WhatsApp?\n'+r.name,send:'Send to '+target+' on WhatsApp?\n'+r.name+'\n\n'+r.text,logout:'Unlink and remove your synced chats from this computer?'};
   prompt.upload=(r.flag?'Send a one-time voice note':'Send this attachment')+' to '+target+' on WhatsApp?\n'+r.name+'\n'+r.filename+' · '+r.size+' bytes\n'+(r.text||'');
   const groups={groupAdd:'Add member',groupRemove:'Remove member',groupPromote:'Make group admin',groupDemote:'Remove admin privileges',groupSubject:'Change group name',groupTopic:r.text?'Change description':'Clear description',groupLock:r.flag?'Only admins can edit group info':'Everyone can edit group info',groupAnnounce:r.flag?'Only admins can send messages':'Everyone can send messages'};
   if(r.op==='sendReadReceipt'){
    if(!r.id||!confirm('Send a WhatsApp read receipt for this message only? Your account privacy settings still apply.\n'+target+'\n'+r.name))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(Object.hasOwn(groups,r.op)){
    const member=String(r.id||'').split('@')[0].replace(/[^0-9-]/g,'');
    if(!confirm(groups[r.op]+' on WhatsApp?\n'+target+'\n'+r.name+'\n\n'+(member?'Member '+member+'\n':'')+(r.text||'')))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(Object.hasOwn(prompt,r.op)&&!confirm(prompt[r.op]))return reply({error:'cancelled'});
   if(r.op==='answer'||r.op==='reject'){
    if(!r.id||!confirm((r.op==='answer'?'Answer this WhatsApp call and share your microphone?':'Decline this WhatsApp call?')+'\n'+target+'\n'+r.name))return reply({error:'cancelled'});
    r.phase='confirmed';
    const current=(await post({op:'state'})).call;
    if(current?.phase!=='incoming'||current.id!==r.id||current.jid!==r.jid)return reply({error:'expired'})
   }
   if(r.op==='dial'||r.op==='answer')await start();
   const result=await post(r);
   if((r.op==='dial'||r.op==='answer')&&call)call.dialed=true;
   if(r.op==='hangup'||r.op==='logout'||call?.dialed&&(!result.call||result.call.phase==='incoming')&&['state','dial','answer'].includes(r.op))stop();
   if(call&&result.call)call.active=result.call.phase==='active'&&!result.call.muted;
   reply(result)
  }catch(e){if(call)stop();reply({error:'connection'})}
 }};
 window.addEventListener('pagehide',stop);
 setInterval(()=>post({op:'state'}).catch(()=>{}),120000)
})();
