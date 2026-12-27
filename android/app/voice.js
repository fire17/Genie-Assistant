let deviceLinked=false,deviceInput=0,deviceOutput=0;
const pcmBytes=str=>Uint8Array.from(atob(str),ch=>ch.charCodeAt(0)).buffer;
function deviceSocket(s){
 const ws={readyState:1,bufferedAmount:0,
   send(text){if(typeof text==='string'){if(s.direct)s.turns.reply(JSON.parse(text));else GenieHost.send('T',text)}},
   close(){this.readyState=3;if(s.magic)s.magic.close();else if(s.direct){s.turns.close();GenieHost.realtime(false,0)}else if(s.linked)GenieHost.send('E','');else GenieHost.listen(false)}
 };
 return ws
}
function beginDeviceRealtime(s){
 if(s!==call||!s.direct)return;
 if(s.magic)return s.magic.start();
 const gain=geniePrefs.volume()/100;
 // Repeat the same scoped start after Android grants microphone access.
 // An older paired host continues on its existing transcript/tool path.
 if(s.layoutCaptions)GenieHost.realtimeLayout(gain);
 else GenieHost.realtime(true,gain)
}
async function toggle(kind,origin=195,design=null){
 if(!design?.visualCall)design=null;
 const magic=!!design&&typeof GenieHost.magicLive==='function';
 if(design&&(call||voiceNote||!inChatTask||(!magic&&!GenieHost.paired())))return false;
 if(call)return stop();
 if(voiceNote)return;
 const ctx=context(),s=start('live',ctx,origin,null,design);
 s.direct=magic||(!!design||!deviceLinked)&&GenieHost.paired();
 s.linked=deviceLinked||s.direct;
 deviceFault='';
 if(magic){s.magic=phoneMagicPort(s,design);s.turns=s.magic.driver}
 else if(design){
  const send=msg=>GenieHost.control(JSON.stringify(msg));
  s.layoutCaptions=typeof GenieHost.realtimeLayout==='function';
  s.turns=design.visualCall({
   captionsArmed:s.layoutCaptions,
   send,notify:msg=>s.ws?.onmessage?.({data:JSON.stringify(msg)}),
   stopPlayback:tag=>send({type:'stop_layout_audio',tag})
  })
 }else if(s.direct)s.turns=deviceTurns(msg=>GenieHost.control(JSON.stringify(msg)),msg=>s.ws?.onmessage?.({data:JSON.stringify(msg)}),()=>{
    deviceOutput=0;
    for(const source of s.sources){try{source.stop()}catch{}}
    s.until=0
 },true);
 deviceInput=deviceOutput=0;
 if(s.direct){
   // Only Android may play this call. Web Audio remains available for the lab.
   s.ai.node.disconnect();s.speaker.disconnect();
   s.ai.read=()=>deviceOutput*=.92
 }
 s.user.read=()=>deviceInput*=.92;
 try{
  if(!s.direct)await ctx.resume();
  if(call!==s)return;
  if(s.linked){link(s);
   if(s.magic){clearTimeout(s.watch);s.watch=setTimeout(()=>{if(call===s)stop('timeout')},43000)}
   if(s.direct)beginDeviceRealtime(s);else GenieHost.send('B','')}
  else {s.ws=deviceSocket(s);s.ready=true;deviceStatus();GenieHost.listen(true)}
 }catch{stop('audio')}
 if(design)return s===call;
}
window.deviceEvent=(type,data)=>{
 const s=call;
 // Incoming calls may pause the activity before WebView visibility changes.
 if(type==='pause'||type==='home')window.dispatchEvent(new Event('genieRecordingInterrupted'));
 if(type==='tool'){receiveChatTool(data);return}
 if(type==='toolResult'){resolveChatTool(data);return}
 if(type==='chatCover'){document.documentElement.toggleAttribute('data-chat-cover',data==='1');return}
 if(type==='chatUnavailable'){phoneToast('לא ניתן לפתוח את הצ׳אט');return}
 if(type==='clockHold'){deviceClockEvent('pause');return}
 if(type==='clockTick'||type==='clockResume'||type==='pause')deviceClockEvent(type);
 if(type==='clockTick'||type==='clockResume')return;
 if(type==='lineChanged'){if(devicePage==='line')lineOptions();return}
 if(type==='chatRoute')return routeChatLaunch();
 if(type==='resume'){if(inChatTask){window.genieLab?.resume?.();window.agentPeer?.resume?.();routeChatLaunch()}refreshInvite();return roleState()}
 if(type==='pause'){if(inAssistant)endOverlay();else if(s)stop();return}
 if(type==='shareUnavailable'){by('pairStatus').textContent='Sharing is unavailable. Try Copy code.';return}
 if(type==='defaultsUnavailable'){by('deviceCopy').textContent='Open Android Settings → Apps → Default apps → Digital assistant app.';return}
 if(type==='home'){if(s)stop();if(!inChatTask){exitUtilities();closeMessages()}return}
 if(type==='assist'){beginOverlay(data);return}
 if(type==='L'||type==='D'){
   deviceLinked=type==='L';if(s&&!s.magic&&s.linked!==deviceLinked)stop();return
 }
 if(type==='P'){
   const ctx=context(),raw=pcmBytes(data);
   const probe={ctx,ai:monitor(ctx),until:0,sources:new Set()};
   probe.ai.node.connect(ctx.destination);playPCM(probe,raw);
   setTimeout(()=>ctx.close(),1200);GenieHost.send('S',data);return
 }
 if(type==='Q'){
   // Numeric geometry only, for the emulator's pre-pair UI checks.
   const box=selector=>{
     const r=stage.querySelector(selector)?.getBoundingClientRect();
     return r?[r.x,r.y,r.width,r.height].map(Math.round):null
   };
   // The list that accepts continuous drag gestures is painted and hit-tested
   // by WebView. Report its actual scroll surface and first reachable row.
   const list=by('contacts'),row=box('#contacts .contact');
   let dragList;
   if(GenieHost.rawInboxGestures&&row&&row[2]&&row[3]&&list&&!list.closest('[hidden],[inert]')){
     const hit=document.elementFromPoint(row[0]+row[2]/2,row[1]+row[3]/2);
     if(hit?.closest('.contact')===list.querySelector('.contact')&&['auto','scroll'].includes(getComputedStyle(list).overflowY))
       dragList=[list.clientHeight,list.scrollHeight]
   }
   GenieHost.send('T',JSON.stringify({type:'health',drawn:GenieHost.drawnFrames?.()||0,open:!!s,user:+stage.dataset.user,ai:+stage.dataset.ai,
     panels:GenieHost.panelStats?JSON.parse(GenieHost.panelStats()):{},
     viewport:{width:innerWidth,height:innerHeight,typing:!!stage.deviceLayout?.typing,
       clockFace:box('#opalFace[data-kind="alarm"] .opValue'),wheel:box('.awStudio:not([hidden]) .awWheel'),
       menu:box('#inboxMore'),row,dragList,avatar:box('#who .face'),input:box('#draft'),
       search:box('#searchBox'),dock:box('#appDock'),inbox:box('#inbox'),
       keyboardEdge:stage.deviceLayout?.typing?(stage.deviceLayout.height-stage.deviceLayout.foot)*parseFloat(stage.style.getPropertyValue('--ratio')):null,
       record:box('#record'),history:box('#history'),line:box('#stripe')}}));
   return
 }
 if(!s)return;
 if(type==='permission'){
   if(data==='yes'){if(s.direct)beginDeviceRealtime(s);else GenieHost.listen(true)}
   else failDevice('mic');
   return
 }
 if(s.magic){
   if(type==='magicBlocked'&&s.magic.key===data)s.magic.receive('end','blocked');
   // Paired text, API audio and frames from previous sessions are unrelated.
   return
 }
 if(s.direct){
   if(type==='lineConnection'){
     const he=stage.dir==='rtl';
     return phoneToast(data==='resumed'?(he?'החיבור חזר. אפשר לדבר.':'Reconnected. You can speak now.'):
       (he?'מחדשים חיבור. הדיבור מושהה.':'Reconnecting. Voice paused.'))
   }
   if(type==='failure')return failDevice(data);
   if(type==='duplex'){
     const [input,output]=data.split(',').map(Number);
     deviceInput=clamp(input);deviceOutput=clamp(output);return
   }
   if(type==='phase'){
     const p=JSON.parse(data),now=clock();
     if(p.length!==15||!p.every(Number.isFinite))return;
     inputs.timeOffset=p[0]-now;elapsedMotion=p[3];opened=now-p[1];
     for(const [track,i] of [[inputs.user,7],[inputs.ai,11]]){
       track.now=p[i];track.lit=p[i+1];track.slow=p[i+2];track.phase=p[i+3];track.last=now
     }
     return
   }
   if(type==='adopt'){s.turns.adopt(JSON.parse(data));return}
   if(type==='realtime'){s.turns.event(JSON.parse(data));deviceStatus();return}
 }
 if(!s.linked){
   if(type==='level')deviceInput=clamp(+data/10);
   if(type==='words'){stop();typedQuick(data)}
   if(type==='unavailable'){failDevice('unavailable')}
   return
 }
 if(type==='J'){s.ws?.onmessage?.({data});deviceStatus();return}
 if(type==='M'){
    const pcm=new Int16Array(pcmBytes(data));let total=0;
    for(const n of pcm)total+=n*n;
    deviceInput=clamp(Math.sqrt(total/pcm.length)/3000);
    GenieHost.send('U',data)
 }
 if(type==='A'&&s.ready){
    s.ws.onmessage({data:pcmBytes(data)});GenieHost.send('S',data)
 }
};
