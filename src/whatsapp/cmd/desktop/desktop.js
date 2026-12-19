(()=>{
 const key=location.hash.slice(1)||sessionStorage.getItem('genie.launch');
 if(!key||!/^[a-f0-9]{64}$/.test(key)){document.body.textContent='Open Genie Chat from the desktop app.';return}
 sessionStorage.setItem('genie.launch',key);
 history.replaceState(null,'','/');
 document.title='Genie Chat';
 const style=document.createElement('style');
 style.textContent='body main,body main.editing{display:block;max-width:100%;width:min(100vw,calc((100svh - 30px)*.431757));padding:0;margin:15px auto}#studio,body footer{display:none!important}#stage{margin:0!important}';
 document.head.append(style);
 const sendJSON=async(path,body)=>{
  const response=await fetch(path,{method:'POST',headers:{'X-Genie-Session':key,'Content-Type':'application/json'},body});
  if(!response.ok)throw Error('Unavailable');
  return response.json()
 };
 const post=data=>sendJSON('/request',JSON.stringify(data));
 // Snapshot now and serialize operations so a pending save cannot undo an unlink.
 let pending=Promise.resolve();
 window.geniePeerStorage=Object.freeze({async item(key,value){
  const body=JSON.stringify({key,value});
  const result=pending.then(()=>sendJSON('/peer-storage',body));
  pending=result.then(()=>{},()=>{});
  return result
 }});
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
 // Browser confirm() can truncate large approvals. Keep both the full list
 // and explicit controls reachable even on a small desktop window.
 function confirmNewGroup(snapshot,conference=false){
  const heading=conference?'WhatsApp group voice call?':'Create WhatsApp group?',yes=conference?'Call':'Create';
  return confirmList(heading,yes,row=>{
   if(conference)row(snapshot.text+'\n\nCall these '+snapshot.members.length+' people? Your microphone will be shared when the call connects.');
   else row(snapshot.text+'\n\nAdd '+snapshot.members.length+' people? They may see each other’s details.');
   for(const p of snapshot.members)row(p.name+'\n'+(p.jid.endsWith('@lid')?'WhatsApp ID · ':'+')+p.jid.split('@')[0])
  })
 }
 function confirmList(heading,yes,populate){
  return new Promise(resolve=>{
   const dialog=document.createElement('dialog'),head=document.createElement('h2'),body=document.createElement('div'),foot=document.createElement('div');
   dialog.setAttribute('aria-label',heading);
   dialog.style.cssText='width:min(440px,88vw);margin:auto;padding:20px;border-radius:20px;border:1px solid #c0deff52;color:#e5f5ff;background:#181e36;box-shadow:0 20px 100px #0009;direction:ltr;text-align:left';
   head.style.cssText='margin:0 0 14px;font-size:20px';head.textContent=heading;
   body.style.cssText='overflow:auto;max-height:52vh;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5';
   body.tabIndex=0;
   const row=text=>{const label=document.createElement('div');label.dir='auto';label.style.cssText='padding:10px 0;border-top:1px solid #ffffff20';label.textContent=text;body.append(label)};
   populate(row);
   foot.style.cssText='display:flex;gap:10px;justify-content:flex-end;padding-top:13px';
   for(const action of ['Cancel',yes]){
    const b=document.createElement('button');b.type='button';b.textContent=action;
    b.style.cssText='border-radius:16px;padding:12px 20px;color:#13223c;font-weight:600;background:'+(action===yes?'#abfff3':'#d2d9e6');
    b.onclick=()=>dialog.close(action);foot.append(b)
   }
   dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue===yes)};
   dialog.append(head,body,foot);document.body.append(dialog);dialog.showModal()
  })
 }
 // Bind a reply or refresh to the exact clicked action, including
 // keyboard activation, for this event dispatch only.
 let buttonTap;
 window.addEventListener('click',event=>{
  buttonTap=null;
  if(!event.isTrusted)return;
  const button=event.target.closest?.('#history .post[data-wa-id] .waQuickReplies > button[data-wa-answer]:enabled,button[data-wa-refresh][data-wa-chat]:enabled');
  if(!button)return;
  const {waRefresh,waChat,waAnswer}=button.dataset;
  const row=button.closest('.post');
  const action=waRefresh!==undefined?{op:'refreshButtons',jid:waChat,id:waRefresh}:
   {op:'quickReply',jid:row.chatPost?.jid,id:row.dataset.waId,offset:Number(waAnswer),revision:button.parentElement.dataset.revision};
  const tap=buttonTap={event,action};
  setTimeout(()=>{if(buttonTap===tap)buttonTap=null},0)
 },true);
 window.GenieWhatsApp={desktop:true,async request(id,raw){
  const reply=data=>window.waReply(id,JSON.stringify(data));
  try{
   const r=JSON.parse(raw);
   if(r.op==='quickReply'||r.op==='refreshButtons'){
    const tap=buttonTap;buttonTap=null;
    if(!tap?.event.eventPhase||document.hidden||!document.hasFocus()||
       !r.jid||!r.id||Object.keys(r).length!==Object.keys(tap.action).length||
       !Object.entries(tap.action).every(([key,value])=>r[key]===value)||
       r.op==='quickReply'&&(!Number.isSafeInteger(r.offset)||r.offset<0||!/^[0-9a-f]{64}$/.test(r.revision)))
     return reply({error:'cancelled'});
    return reply(await post(tap.action))
   }
   if(r.op==='number')return reply({phone:''});
   const target=String(r.jid||'').split('@')[0].replace(/[^0-9-]/g,'');
   const prompt={react:(r.text?'React with '+r.text:'Remove reaction')+' on WhatsApp?\n'+r.name,revise:'Edit WhatsApp message?\n'+r.name+'\n\n'+r.text,revoke:'Delete for everyone on WhatsApp?\n'+r.name,dial:'Call '+target+' on WhatsApp?\n'+r.name,send:'Send to '+target+' on WhatsApp?\n'+r.name+'\n\n'+r.text,logout:'Unlink and remove your synced chats from this computer?'};
   prompt.upload=(r.flag?'Send a one-time voice note':'Send this attachment')+' to '+target+' on WhatsApp?\n'+r.name+'\n'+r.filename+' · '+r.size+' bytes\n'+(r.text||'');
   if(r.op==='uploadVisualOnce'){
    if(!confirm('Send view-once media to '+target+' on WhatsApp?\n'+r.name+'\n'+r.filename+' · '+r.size+' bytes\n'+(r.text||'')))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(r.op==='createGroup'){
    const snapshot=await post({op:'describeGroup',id:r.id});
    if(!r.id||snapshot.id!==r.id||!snapshot.members?.length)return reply({error:'changed'});
    if(!await confirmNewGroup(snapshot))return reply({error:'cancelled'});
    return reply(await post({op:'createGroup',id:r.id,phase:'confirmed'}))
   }
   if(r.op==='dialGroup'){
    const snapshot=await post({op:'describeConference',id:r.id});
    if(!r.id||snapshot.id!==r.id||!snapshot.members?.length)return reply({error:'changed'});
    if(!await confirmNewGroup(snapshot,true))return reply({error:'cancelled'});
    if(call||(await post({op:'state'})).call)return reply({error:'busy'});
    r.phase='confirmed'
   }
   const groups={groupInvite:'Show the existing group invite link',groupAdd:'Add member',groupRemove:'Remove member',groupPromote:'Make group admin',groupDemote:'Remove admin privileges',groupSubject:'Change group name',groupTopic:r.text?'Change description':'Clear description',groupLock:r.flag?'Only admins can edit group info':'Everyone can edit group info',groupAnnounce:r.flag?'Only admins can send messages':'Everyone can send messages'};
   if(r.op==='createPoll'||r.op==='votePoll'){
    const title=r.op==='createPoll'?'Send poll? '+(r.flag?'Multiple answers':'Single answer'):r.options.length?'Submit vote?':'Withdraw vote?';
    if(!confirm([title,r.jid,r.name,'',r.text,...r.options.map(o=>'• '+o)].join('\n')))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(r.op==='sendMention'){
    const review=await post({op:'reviewMention',jid:r.jid,id:r.id,text:r.text,tags:r.tags});
    if(!review.id||!review.jid||!review.text||!review.members?.length)return reply({error:review.error||'changed'});
    if(!await confirmList('Send with WhatsApp mentions?','Send',row=>{
     row('To\n'+review.jid+'\n'+review.recipient);
     row('Mentioned ('+review.members.length+')');
     for(const person of review.members)row(person.identity+'\n@'+person.name);
     if(review.author)row('Reply to\n'+review.author+'\n'+review.quote);
     row('Message as sent\n'+review.text)
    })){
     await post({op:'cancelMention',id:review.id}).catch(()=>{});
     return reply({error:'cancelled'})
    }
    return reply(await post({op:'sendMention',id:review.id,phase:'confirmed'}))
   }
   if(r.op==='sendPlace'){
    const review=await post({op:'reviewPlace',jid:r.jid,place:r.place});
    if(!review.id||!review.jid||!review.coordinates)return reply({error:review.error||'changed'});
    if(!await confirmList('Share location on WhatsApp?','Share',row=>{
     row('To\n'+review.jid+'\n'+review.recipient);
     row('Static location\n'+review.coordinates);
     if(review.name)row(review.name);
     if(review.address)row(review.address)
    })){
     await post({op:'cancelPlace',id:review.id}).catch(()=>{});
     return reply({error:'cancelled'})
    }
    return reply(await post({op:'sendPlace',id:review.id,phase:'confirmed'}))
   }
   if(r.op==='sendContact'){
    const review=await post({op:'reviewContact',jid:r.jid,id:r.id,text:r.text});
    if(!review.id||!review.jid||!review.name||!review.phone)return reply({error:review.error||'changed'});
    if(!await confirmList('Share contact on WhatsApp?','Share',row=>{
     row('To\n'+review.jid+'\n'+review.recipient);
     row('Contact to share\n'+review.name+'\n'+review.phone)
    }))return reply({error:'cancelled'});
    return reply(await post({op:'sendContact',id:review.id,phase:'confirmed'}))
   }
   if(r.op==='forwardMedia'){
    const review=await post({op:'reviewForward',jid:r.jid,before:r.before,id:r.id,revision:r.revision,forwardItems:r.forwardItems});
    if(!review.id||!review.jid)return reply({error:review.error||'changed',failed:review.failed,sent:review.sent});
    if(r.forwardItems){
     if(!review.items?.length||review.items.length!==r.forwardItems.length)return reply({error:'changed'});
     const ok=await confirmList('Forward '+review.items.length+' messages?','Forward',row=>{
      row(review.jid+'\n'+review.name);
      review.items.forEach(({item,caption},i)=>row((i+1)+'. '+item+(caption?'\n'+caption:'')))
     });
     if(!ok)return reply({error:'cancelled'})
    }else if(!confirm(['Forward on WhatsApp?',review.jid,review.name,'',review.item,review.caption].join('\n')))return reply({error:'cancelled'});
    return reply(await post({op:'forwardMedia',id:review.id,phase:'confirmed'}))
   }
   if(r.op==='sendMadeSticker'){
    if(!r.sticker||!r.jid||!confirm('Send this new WhatsApp sticker?\n'+r.jid+'\n'+r.name))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(r.op==='sendSticker'){
    if(!r.id||!r.before||!confirm('Send a WhatsApp sticker?\n'+target+'\n'+r.name))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
   if(r.op==='earlier'){
    if(!r.id||!confirm('Request older WhatsApp messages from your phone and save them on this device?\n'+target+'\n'+r.name))return reply({error:'cancelled'});
    r.phase='confirmed'
   }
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
   if(r.op==='dial'||r.op==='dialGroup'||r.op==='answer')await start();
   const result=await post(r);
   if((r.op==='dial'||r.op==='dialGroup'||r.op==='answer')&&call)call.dialed=true;
   if(r.op==='hangup'||r.op==='logout'||call?.dialed&&(!result.call||result.call.phase==='incoming')&&['state','dial','dialGroup','answer'].includes(r.op))stop();
   if(call&&result.call)call.active=result.call.phase==='active'&&!result.call.muted;
   reply(result)
  }catch(e){if(call)stop();reply({error:'connection'})}
 }};
 // Called only for a user-selected destination. The host rechecks each
 // block. A truncated stream must abort, never commit a partial file.
 window.GenieWhatsApp.saveVisual=async(filename,handle,size,current)=>{
  if(!/^[A-Z2-7]{26,64}$/.test(handle)||!current())return false;
  const file=await window.showSaveFilePicker({suggestedName:filename});
  if(!current())return false;
  const response=await fetch('/genie-document/'+handle,{cache:'no-store',redirect:'error',mode:'same-origin'});
  if(!response.ok||!response.body||Number(response.headers.get('Content-Length'))!==size)throw Error();
  if(!current()){await response.body.cancel();return false}
  let remaining=size;
  const checked=new TransformStream({
   transform(block,controller){
    remaining-=block.byteLength;
    if(remaining<0)throw Error();
    controller.enqueue(block)
   },
   flush(){if(remaining!==0)throw Error()}
  });
  await response.body.pipeThrough(checked).pipeTo(await file.createWritable());
  return true
 };
 window.addEventListener('pagehide',stop);
 setInterval(()=>post({op:'state'}).catch(()=>{}),120000)
})();
