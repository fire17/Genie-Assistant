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
   if(call!==c)throw Error();
   c.stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
   // Permissions may resolve after page exit or cancellation.
   if(call!==c){c.stream.getTracks().forEach(t=>t.stop());throw Error()}
   const socket=c.socket=new WebSocket('ws://'+location.host+'/audio');
   socket.binaryType='arraybuffer';
   await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=socket.onclose=reject});
   if(call!==c)throw Error();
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
   c.source.connect(c.capture);c.capture.connect(c.audio.destination);
   return c
  }catch(error){if(call===c)stop();throw error}
 }
 // Only the bundled chat obtains this binder, once, at startup. Each
 // control snapshots its own destination and action during a real gesture.
 let gesture,upload,conference,invitation,epoch=0;
 const l=(en,he)=>document.getElementById?.('stage')?.dir==='rtl'?he:en;
 function bindIntent(control,read,type='click'){
  control.addEventListener(type,event=>{
   gesture=null;
   if(!event.isTrusted||!control.isConnected||control.disabled||control.closest('[hidden],[inert]')||
      document.hidden||!document.hasFocus())return;
   const action=read(event);
   if(!action?.jid)return;
   if(action.op==='invite'){
    invitation={control:new WeakRef(control),action,expires:Date.now()+30_000};return
   }
   const tap=gesture={event,control,action};
   setTimeout(()=>{if(gesture===tap)gesture=null},0)
  },true);
  // Clicking submit activates the form after the click dispatch. Accept
  // only the matching submit, never a standalone requestSubmit().
  if(control.type==='submit')control.form?.addEventListener('submit',event=>{
   if(gesture?.control===control&&event.isTrusted&&event.submitter===control)gesture.event=event
  },true)
 }
 // Capture one exact, ordered set from the private SuperLists review.
 // A grant cannot be passed through request(), replayed or retargeted.
 bindIntent.broadcast=(event,messages)=>{
  const control=event.currentTarget,revision=epoch;
  if(!event.isTrusted||event.type!=='click'||!event.eventPhase||!control?.isConnected||control.disabled||
     control.closest('[hidden],[inert]')||document.hidden||!document.hasFocus())return;
  const expires=Date.now()+120000;
  return messages.map(({jid,name,text})=>{
   let unused=true;
   return ()=>{
    if(!unused||!control.isConnected||!control.disabled||control.closest('[hidden],[inert]')||
       revision!==epoch||document.hidden||!document.hasFocus()||Date.now()>=expires)return {error:'cancelled'};
    unused=false;
    return post({op:'send',jid,name,text})
   }
  })
 };
 function take(r){
  const tap=gesture;gesture=null;
  if(!tap?.event.eventPhase||document.hidden||!document.hasFocus()||!tap.control.isConnected&&r.op!=='react')return;
  const expected=tap.action;
  if(!Object.entries(expected).every(([k,v])=>JSON.stringify(r[k])===JSON.stringify(v)))return;
  if(Object.keys(r).some(k=>!Object.hasOwn(expected,k)&&k!=='name'&&!(r.op==='beginUpload'&&k==='transfer')))return;
  return tap.control
 }
 function clearGrants(){epoch++;gesture=upload=conference=invitation=null}
 function approve(title,detail,action){
  return window.genieConsent?.({title,detail,action,dir:'auto'})??false
 }
 function confirmNewGroup(snapshot){
  const count=snapshot.members.length;
  const detail=[snapshot.text,l('Add '+count+' people? They may see each other’s details.','להוסיף '+count+' אנשים? ייתכן שהפרטים שלהם יהיו גלויים זה לזה.')];
  for(const p of snapshot.members)detail.push(p.name+'\n'+(p.jid.endsWith('@lid')?'WhatsApp ID · ':'+')+p.jid.split('@')[0]);
  return approve(l('Create WhatsApp group?','ליצור קבוצת WhatsApp?'),detail.join('\n\n'),l('Create','יצירה'))
 }
 // A trusted tap authorizes an exact review request, never an arbitrary
 // ticket. Only Go issues the single-use ticket for the final submission.
 const reviews={sendMention:'reviewMention',sendPlace:'reviewPlace',sendContact:'reviewContact',forwardMedia:'reviewForward'};
 async function submitReview(r){
  const control=take(r),start=epoch;
  if(!control)return {error:'cancelled'};
  const {name,...query}=r;
  const review=await post({...query,op:reviews[r.op]});
  if(!review.id||review.jid!==r.jid||r.forwardItems&&review.items?.length!==r.forwardItems.length||
    r.op==='sendMention'&&(!review.text||!review.members?.length)||r.op==='sendPlace'&&!review.coordinates||
    r.op==='sendContact'&&(review.name!==r.text||review.phone!=='+'+r.id.split('@')[0]))
   return {error:review.error||'changed',failed:review.failed,sent:review.sent};
  if(document.hidden||epoch!==start||!control.isConnected){
   const cancel={sendMention:'cancelMention',sendPlace:'cancelPlace'}[r.op];
   if(cancel)await post({op:cancel,id:review.id}).catch(()=>{});
   return {error:'cancelled'}
  }
  return post({op:r.op,id:review.id,phase:'confirmed'})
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
 window.GenieWhatsApp={desktop:true,singleTapUploads:()=>true,
  takeTapBinder(){delete this.takeTapBinder;return bindIntent},
  async request(id,raw){
  let started;const requestEpoch=epoch;
  const reply=data=>window.waReply(id,JSON.stringify(data));
  try{
   let r=JSON.parse(raw);
   // Go matches JSON field names case-insensitively. Reject ambiguous
   // input before checking any consent or forwarding the request.
   const keys=Object.keys(r);
   if(typeof r.op!=='string'||new Set(keys.map(k=>k.toLowerCase())).size!==keys.length)return reply({error:'invalid'});
   if(r.op==='typing'){
    if(window.geniePrivacy?.incognito()!==false||keys.length!==4||!r.jid||!r.account||
       !['composing','recording','paused'].includes(r.phase)||
       r.phase!=='paused'&&(document.hidden||!document.hasFocus()))return reply({error:'cancelled'});
    return reply(await post(r))
   }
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
   const denied=()=>reply({error:'cancelled'});
   if(Object.hasOwn(reviews,r.op))return reply(await submitReview(r));
   if(r.op==='beginUpload'){
    if(!take(r)||!['upload','uploadVisualOnce','sticker'].includes(r.kind)||!/^[a-f0-9-]{36}$/i.test(r.transfer))return denied();
    upload={jid:r.jid,kind:r.kind,transfer:r.transfer,expires:Date.now()+15*60_000};
    return reply({})
   }
   if(r.op==='uploadCancel'&&upload?.transfer===r.transfer)upload=null;
   if(['uploadPart','uploadVisualPart','upload','uploadVisualOnce','sendMadeSticker'].includes(r.op)){
    const kind=r.op==='sendMadeSticker'?'sticker':r.op.startsWith('uploadVisual')?'uploadVisualOnce':'upload';
    if(!upload||upload.jid!==r.jid||upload.transfer!==r.transfer||upload.kind!==kind||Date.now()>=upload.expires)return denied();
    if(!r.op.endsWith('Part')){
     upload=null;
     if(document.hidden||kind==='sticker'&&!r.sticker)return denied();
     if(kind==='sticker')delete r.transfer;
     if(kind!=='upload')r.phase='confirmed'
    }
   }
   if(['dial','answer','reject','sendSticker','sendReadReceipt','react','revise','createPoll','votePoll'].includes(r.op)){
    if(!take(r)||!['dial','createPoll'].includes(r.op)&&!r.id||r.op==='sendSticker'&&!r.before)return denied();
    if(!['dial','react','revise'].includes(r.op))r.phase='confirmed'
   }
   if(r.op==='send'&&!take(r)){
    // Invitations are encoded asynchronously after Invite or Accept.
    const grant=invitation,control=grant?.control.deref();invitation=null;
    if(!control?.isConnected||!control.disabled||grant.action.jid!==r.jid||document.hidden||
       Date.now()>=grant.expires||!r.text?.startsWith(grant.action.header)||
       !/^[a-zA-Z0-9_-]{112}$/.test(r.text.slice(grant.action.header.length)))return denied();
    r={op:'send',jid:r.jid,name:r.name,text:r.text}
   }
   if(r.op==='reviewConference'){
    const control=take(r);
    if(!control||!r.before||!Array.isArray(r.members)||r.members.length<2||r.members.length>31)return denied();
    const ticket=conference={control:new WeakRef(control),expires:Date.now()+30_000};
    const result=await post(r);
    if(result.id)ticket.id=result.id;
    return reply(result)
   }
   if(r.op==='cancelConference'&&conference?.id===r.id)conference=null;
   if(r.op==='createGroup'){
    const snapshot=await post({op:'describeGroup',id:r.id});
    if(!r.id||snapshot.id!==r.id||!snapshot.members?.length)return reply({error:'changed'});
    if(!await confirmNewGroup(snapshot))return reply({error:'cancelled'});
    return reply(await post({op:'createGroup',id:r.id,phase:'confirmed'}))
   }
   if(r.op==='dialGroup'){
    // The host ticket pins the reviewed roster and its version. The engine
    // verifies it again on dial, including after a microphone permission UI.
    const ticket=conference;conference=null;
    if(!r.id||ticket?.id!==r.id||!ticket.control.deref()?.isConnected||Date.now()>=ticket.expires||document.hidden)return denied();
    r={op:'dialGroup',id:r.id,phase:'confirmed'}
   }
   if(r.op==='logout'){
    if(!await approve(l('Unlink WhatsApp?','לנתק את WhatsApp?'),l('Remove synced chats from this computer.','השיחות שסונכרנו יוסרו מהמחשב הזה.'),l('Unlink','ניתוק')))return denied();
    clearGrants()
   }
   if(r.op==='revoke'&&!await approve(l('Delete for everyone on WhatsApp?','למחוק לכולם ב־WhatsApp?'),r.name,l('Delete','מחיקה')))return denied();
   if(r.op==='earlier'){
    if(!r.id||!await approve(l('Load older WhatsApp messages?','לטעון הודעות WhatsApp קודמות?'),
      l('Request earlier messages from your phone and save them on this device.','הודעות קודמות ייטענו מהטלפון ויישמרו במכשיר הזה.')+'\n'+target+'\n'+r.name,
      l('Load','טעינה')))return denied();
    r.phase='confirmed'
   }
   if(r.op.startsWith('group')){
    const groups={groupInvite:l('Show the existing group invite link','הצגת הקישור להזמנה לקבוצה'),groupAdd:l('Add member','הוספת חבר לקבוצה'),
     groupRemove:l('Remove member','הסרה מהקבוצה'),groupPromote:l('Make group admin','מינוי למנהל קבוצה'),groupDemote:l('Remove admin privileges','הסרת הרשאות ניהול'),
     groupSubject:l('Change group name','שינוי שם הקבוצה'),groupTopic:r.text?l('Change description','שינוי התיאור'):l('Clear description','מחיקת התיאור'),
     groupLock:r.flag?l('Only admins can edit group info','רק מנהלים יכולים לערוך את פרטי הקבוצה'):l('Everyone can edit group info','כולם יכולים לערוך את פרטי הקבוצה'),
     groupAnnounce:r.flag?l('Only admins can send messages','רק מנהלים יכולים לשלוח הודעות'):l('Everyone can send messages','כולם יכולים לשלוח הודעות')};
    if(Object.hasOwn(groups,r.op)){
     const member=String(r.id||'').split('@')[0].replace(/[^0-9-]/g,'');
     if(!await approve(groups[r.op]+l(' on WhatsApp?',' ב־WhatsApp?'),target+'\n'+r.name+'\n\n'+(member?l('Member ','משתתף ')+member+'\n':'')+(r.text||''),l('Confirm','אישור')))return denied();
     r.phase='confirmed'
    }
   }
   if(r.op==='answer'||r.op==='reject'){
    const current=(await post({op:'state'})).call;
    if(current?.phase!=='incoming'||current.id!==r.id||current.jid!==r.jid)return reply({error:'expired'})
   }
   if(r.op==='dial'||r.op==='dialGroup'||r.op==='answer'){
    if(r.op!=='answer'&&(await post({op:'state'})).call||call)return reply({error:'busy'});
    if(document.hidden||requestEpoch!==epoch)return denied();
    started=await start();
    if(call!==started||document.hidden||requestEpoch!==epoch){
     if(call===started)stop();
     return denied()
    }
   }
   const result=await post(r);
   if((r.op==='dial'||r.op==='dialGroup'||r.op==='answer')&&call)call.dialed=true;
   if(r.op==='hangup'||r.op==='logout'||call?.dialed&&(!result.call||result.call.phase==='incoming')&&['state','dial','dialGroup','answer'].includes(r.op))stop();
   if(call&&result.call)call.active=result.call.phase==='active'&&!result.call.muted;
   reply(result)
  }catch(e){if(started&&call===started)stop();reply({error:'connection'})}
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
 document.addEventListener?.('visibilitychange',()=>{if(document.hidden)clearGrants()});
 window.addEventListener('pagehide',()=>{clearGrants();stop()});
 setInterval(()=>post({op:'state'}).catch(()=>{}),120000)
})();
