// One call surface for offers, outgoing calls and conferences. A minimized
// call remains bound to its original host ID across state polls.
const callSurface=(()=>{
 const l=inboxLabel;
 let view,mini,revision=0,pending=new Set();
 Object.assign(lineArt,{
  callMin:'M3 21l7-7m-6 0h6v6M21 3l-7 7m6 0h-6V4',
  callAdd:'M10 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM1.5 20.5v-2c0-5.8 17-5.8 17 0v2q0 1-1 1h-15q-1 0-1-1',
  callSound:'M14.7 7.7a5.4 5.4 0 0 1 0 8.6M17.6 4a9.2 9.2 0 0 1 0 16',
  callSilence:'m3 3 18 18M9 5a3.3 3.3 0 0 1 6.4 1v5m-6.8-1.5V12a3.4 3.4 0 0 0 5.2 2.9M5 11.7a7 7 0 0 0 11.2 5.7M19 11.7l-.3 1.9M12 19v3',
  callShare:'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3',
  callCamera:'M4 4h10q2 0 2 2v4l4-3.5q2-1.5 2 .5v10q0 2-2 .5L16 14v4q0 2-2 2H4q-2 0-2-2V6q0-2 2-2',
  callEnd:'M1 12Q12 3 23 12q1 1 0 2l-2.7 2.5q-.7.8-1.6.2L16 14.5v-3.4a13 13 0 0 0-8 0v3.4l-2.7 2.2q-.9.6-1.6-.2L1 14q-1-1 0-2',
  callRecord:'M12 3a9 9 0 1 0 .01 0ZM12 8a4 4 0 1 0 .01 0Z',
  callDots:'M5 12h.1m6.9 0h.1m6.9 0h.1'
 });
 const extra={
  callAdd:'<path d="M20 6v6m-3-3h6" fill="none" stroke="currentColor" stroke-width="2.1"/>',
  callSound:'<path d="M3 9h3l4-4q1-1 1 1v12q0 2-1 1l-4-4H3q-1 0-1-1v-4q0-1 1-1" stroke-width=".7" fill="currentColor"/>',
  callShare:'<path d="M12 15V9m-3 3 3-3 3 3" fill="none" stroke="#243149" stroke-width="2.2"/>'
 };
 function glyph(symbol){
  const el=iconEl(symbol,'waCallGlyph');
  if(extra[symbol])el.firstElementChild.insertAdjacentHTML('beforeend',extra[symbol]);
  return el
 }
 const offer=info=>info.phase==='incoming';
 const same=(a,b)=>a&&b&&a.id===b.id&&a.jid===b.jid;
 const set=(el,text)=>{if(el.textContent!==text)el.textContent=text};
 function status(info){
  if(offer(info))return info.group?l('שיחה קבוצתית נכנסת','Incoming group call'):l('שיחה קולית נכנסת','Incoming voice call');
  if(info.phase==='active'){
   if(!(info.since>0))return l('בשיחה','In call');
   const elapsed=Math.max(0,Math.floor((Date.now()-info.since)/1000));
   return elapsed<3600?callTime(elapsed):Math.floor(elapsed/3600)+':'+callTime(elapsed%3600).padStart(5,'0')
  }
  if(info.phase==='ringing')return l('מצלצל…','Ringing…');
  if(info.phase==='connecting')return l('מתחבר…','Connecting…');
  return l('מחייג…','Calling…')
 }
 // One independently addressable control per session. Keep the same nodes
 // through heartbeat updates so a second offer never steals a pending tap.
 const strip=node('div','callStrip');
 strip.hidden=true;stage.append(strip);
 let genie,genieSession,other,cellular,miniEnd;
 function refresh(){
  const assistant=call?.kind==='live'?call:null;
  if(assistant!==genieSession){
   genie?.remove();genie=null;genieSession=assistant;
   if(assistant&&!assistant.visualCall){
    genie=button('',()=>{if(call===assistant)stop(null,true)},'genieCallStop');
    genie.append(iconEl('mic'),node('bdi','','Genie'),glyph('callEnd'));
    genie.setAttribute('aria-label',l('סיום השיחה עם ג׳יני','End Genie voice'));
    strip.append(genie)
   }
  }
  if(cellular?.count&&typeof window.GenieHost?.openCalls==='function'){
   if(!other){
    other=button('',()=>GenieHost.openCalls(),'phoneCallOpen');
    other.append(iconEl('waPhone'),node('bdi'));
    strip.append(other)
   }
   set(other.lastChild,(cellular.ringing?l('שיחה נכנסת','Ringing'):l('טלפון','Phone'))+' · '+cellular.count);
  }else{other?.remove();other=null}
  const count=Number(!!lastCall)+Number(!!genie)+(cellular?.count||0);
  strip.dir=stage.dir;
  strip.hidden=!strip.childElementCount;
  strip.setAttribute('aria-label',count+' '+l('שיחות','calls'));
  strip.setAttribute('role','group');
  stage.toggleAttribute('data-call-strip',!strip.hidden);
  if(view?.answer){
   const label=assistant?l('סיום ג׳יני ומענה','End Genie & answer'):l('מענה','Answer');
   set(view.answer.lastChild,label)
  }
 }
 window.geniePhoneChanged=state=>{
  cellular=state&&Number.isSafeInteger(state.count)&&state.count>0?state:null;refresh()
 };
 function removeMini(){
  mini?.remove();miniEnd?.remove();mini=miniEnd=null
 }
 function minimize(){
  if(!lastCall||screen!=='calling'||mini)return;
  const target=lastCall;
  view=null;dismiss();
  mini=button('',()=>{if(same(target,lastCall))resume()},'waReturnCall');
  mini.append(iconEl('waPhone'),node('bdi'));
  miniEnd=button('',()=>{
   if(same(target,lastCall))act(offer(lastCall)?'reject':'hangup')
  },'miniCallEnd');
  miniEnd.append(glyph('callEnd'));
  bindWhatsAppTap?.(miniEnd,()=>same(target,lastCall)&&offer(lastCall)&&{op:'reject',id:target.id,jid:target.jid});
  strip.prepend(mini,miniEnd);paint()
 }
 function resume(){
  if(!lastCall||!mini)return;
  removeMini();paint()
 }
 function clear(){
  revision++;pending.clear();view=null;removeMini();lastCall=null;
  if(screen==='calling')dismiss();
  refresh()
 }
 function sync(info,polled){
  if(!info){
   if(!lastCall)return;
   clear();lastCall=null;
   if(tab==='calls')renderDock();
   notice(l('WhatsApp · השיחה הסתיימה','WhatsApp · Call ended'));return
  }
  if(!same(lastCall,info))clear();
  else if(offer(lastCall)!==offer(info))pending.clear();
  if(!polled)revision++;
  lastCall=info;paint()
 }
 function fail(text){
  if(!view){if(mini)notice(text);return}
  view.error.hidden=false;set(view.error,text)
 }
 async function act(op){
  const info=lastCall;
  if(!info||(!mini&&!view)||pending.has(op)||pending.has('hangup'))return;
  const responding=op==='answer'||op==='reject';
  if(offer(info)!==responding||responding&&pending.size)return;
  const params={id:info.id};
  if(responding)Object.assign(params,{jid:info.jid,name:info.name});
  if(op==='mute')params.flag=!info.muted;
  if(op==='speaker')params.flag=!info.speaker;
  if(op==='answer'&&call?.kind==='live')stop(null,true);
  revision++;
  pending.add(op);if(view)view.error.hidden=true;paint();
  const result=await ask(op,params);
  if(!same(lastCall,info)||!pending.delete(op))return;
  // A delayed mute or answer acknowledgement can predate a newer state.
  // A completed hangup can also return the *next* caller.
  if(result.error){
   if(result.error==='timeout')fail(l('אין אישור מהשירות. אפשר לנסות שוב','No response yet. Try again.'));
   else if(result.error!=='cancelled')fail(result.error==='microphone'?l('נדרשת גישה למיקרופון','Allow microphone access to answer.'):
    l('הפעולה לא הצליחה. נסו שוב.','Couldn’t complete this action. Try again.'));
   paint()
  }else if(!result.call&&op!=='reject'&&op!=='hangup'){
   // A missing acknowledgement cannot be interpreted as a hangup.
   paint()
  }else if(!result.call)sync(null);
  else if(same(info,result.call)&&!pending.has('hangup')&&
   (info.phase===lastCall.phase||result.call.phase===lastCall.phase))sync(result.call);
  else paint();
  schedule(90)
 }
 function canVideo(info){
  return info.phase==='active'&&!!info.videoAvailable&&!info.group&&!!info.id&&
   (typeof host?.videoAction==='function'||typeof host?.videoUpgrade==='function')&&!!host.canUpgradeVideo?.()
 }
 function video(){
  const info=lastCall;
  if(!view||!info||!canVideo(info))return;
  if(typeof host.videoAction==='function')host.videoAction(info.id,!!info.videoRequest);
  else host.videoUpgrade(info.id)
 }
 function details(on){
  if(!view?.more)return;
  if(view.recNotice){
   view.recNotice.hidden=true;view.details.firstChild.hidden=false;view.chat.hidden=false
  }
  view.details.hidden=!on;
  view.more.setAttribute('aria-expanded',String(on));
  view.face.hidden=on
 }
 // A fresh native tap authorizes only the call on screen. The live
 // service (including its notification Stop) owns the actual state.
 function requestRecording(v){
  if(view!==v||lastCall?.phase!=='active'||v.starting)return;
  if(lastCall.recording){recordCall(v,false);return}
  details(true);v.details.firstChild.hidden=true;v.chat.hidden=true;
  v.recNotice.hidden=false;v.details.scrollTop=0
 }
 async function recordCall(v,start){
  const target=lastCall;
  if(v.starting||view!==v||target?.phase!=='active'||!!target.recording===start)return;
  v.starting=true;v.error.hidden=true;details(false);paint();
  const result=await window.genieRecAsk(start?'waStart':'stop',{callId:target.id,...(start?{title:(target.name||'').slice(0,100)}:{})});
  v.starting=false;
  if(!same(target,lastCall))return;
  if(result.ok){
   if(!start)lastCall.recording=false;
  }else if(result.error!=='cancelled'){
   fail(result.error==='notifications'?l('יש לאפשר התראות כדי להקליט.','Enable notifications to record.'):
    result.error==='busy'?l('כבר מתבצעת הקלטה.','Another recording is active.'):
    l('ההקלטה אינה זמינה כרגע.','Recording is unavailable right now.'))
  }
  paint();schedule(100)
 }
 function openChat(){
  const t=lastCall;
  if(!view||!t?.jid)return;
  minimize();
  if(!active?.wa||active.jid!==t.jid)openNotification(t,version)
 }
 function mount(info){
  document.activeElement?.blur();
  show('calling');
  const incoming=offer(info),root=node('section','waCallScreen');
  root.lang=stage.dir==='ltr'?'en':'he';root.dir=stage.dir;
  root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-labelledby','waCallName');
  const head=node('div','waCallHead'),identity=node('div','waCaller'),name=node('h1'),state=node('p','waCallStatus');
  name.id='waCallName';name.dir='auto';state.dir=stage.dir;
  state.setAttribute('role','timer');
  identity.append(name,state);
  const tray=node('div','waCallTray '+(incoming?'waIncoming':'waLiveControls'));
  function key(cls,symbol,label,run,top=false){
   const b=button('',run?()=>{if(b.isConnected&&same(info,lastCall))run()}:null,cls);
   b.append(glyph(symbol));b.disabled=!run;
   if(top)b.setAttribute('aria-label',label);
   else{b.append(node('span','waKeyName',label));tray.append(b)}
   return b
  }
  const hide=key('waCallMin','callMin',l('מזעור השיחה','Minimize call'),minimize,true);
  const add=key('waCallAdd','callAdd',l('הוספת משתתף','Add participant'),null,true);
  head.append(hide,identity,add);
  const center=node('div','waCallCenter'),face=node('div','face waCallPhoto');
  center.dir=stage.dir;
  const initial=Array.from((info.name||'').trim())[0]||'W';
  face.append(info.group?iconEl('people'):initial);
  face.setAttribute('aria-hidden','true');face.classList.toggle('waRinging',incoming);
  const invited=node('div','waInviteList'),error=node('div','waCallError');
  error.hidden=true;error.setAttribute('role','alert');
  const v={root,name,state,face,invited,error,incoming};
  center.append(face,invited,error);
  if(incoming){
   v.decline=key('waEnd','callEnd',l('דחייה','Decline'),()=>act('reject'));
   v.answer=key('waAnswer','waPhone',l('מענה','Answer'),()=>act('answer'));
   for(const [op,b] of [['answer',v.answer],['reject',v.decline]])
    bindWhatsAppTap?.(b,()=>({op,id:info.id,jid:info.jid}))
  }else{
   v.speaker=key('waSpeaker','callSound',l('רמקול','Speaker'),()=>act('speaker'));
   v.video=key('waCallVideo','callCamera',l('וידאו','Video'),video);
   v.mute=key('waMute','callSilence','',()=>act('mute'));
   v.more=key('waCallMore','callDots',l('עוד','More'),()=>details(v.details.hidden));
   if(typeof window.GenieHost?.callRec==='function'&&window.genieRecAsk){
    v.rec=key('waRec','callRecord',l('הקלטה','Record'),()=>requestRecording(v))
   }else key('waCallShare','callShare',l('שיתוף','Share'),null);
   v.end=key('waEnd','callEnd',l('סיום','End'),()=>act('hangup'));
   v.end.setAttribute('aria-label',l('סיום השיחה','End call'));
   v.more.setAttribute('aria-expanded','false');
   v.details=node('div','waCallDetails');v.details.hidden=true;
   const chat=button('',openChat,'waCallChat');
   chat.append(iconEl('bubble'),node('span','',l('מעבר לצ׳אט','Go to chat')));
   chat.disabled=!info.jid;
   v.details.append(node('strong','',info.group?l('שיחה קבוצתית ב־WhatsApp','WhatsApp group call'):l('שיחה קולית ב־WhatsApp','WhatsApp voice call')),chat);
   if(v.rec){
    v.chat=chat;
    const notice=v.recNotice=node('section','waRecNotice');notice.hidden=true;
    const confirm=button('',()=>recordCall(v,true),'waRecAccept');
    confirm.append(iconEl('callRecord'),node('span','',l('התחלת הקלטה','Start recording')));
    notice.append(node('strong','',l('הקלטה במכשיר','Record on this device')),
     node('p','',l('שני צדי השיחה יישמרו במכשיר. יש לקבל את הסכמת המשתתפים לפני ההקלטה.','Both sides will be saved on this device. Get everyone’s consent before recording.')),
     confirm,button(l('ביטול','Cancel'),()=>details(false),'waRecCancel'));
    v.details.append(notice)
   }
   v.request=node('div','waCallRequest',l('בקשת וידאו · קבלה תשתף את המצלמה הקדמית','Video request · Accept to share your front camera'));
   v.request.setAttribute('role','status');v.request.hidden=true;
   center.append(v.details,v.request)
  }
  root.append(head,center,tray);page.append(root);
  portrait(info,face);
  return v
 }
 function paint(){
  const info=lastCall,description=(info.recording?l('● בהקלטה · ','● Recording · '):'')+status(info);
  if(mini){
   const text='WhatsApp · '+(info.name?info.name+' · ':'')+description;
   set(mini.lastChild,text);
   mini.setAttribute('aria-label',l('חזרה לשיחה','Return to call')+' · '+text);
   miniEnd.setAttribute('aria-label',(offer(info)?l('דחייה','Decline'):l('סיום שיחה','End call'))+' · WhatsApp');
   miniEnd.disabled=offer(info)?!!pending.size:pending.has('hangup');
   refresh();return
  }
  if(!view?.root.isConnected||view.incoming!==offer(info)||view.root.dir!==stage.dir)view=mount(info);
  const v=view;refresh();
  set(v.name,info.name||'WhatsApp');
  set(v.state,'WhatsApp · '+description);
  v.invited.hidden=!info.invited?.length;
  if(!v.invited.hidden)set(v.invited,l('הוזמנו','Invited')+' · '+info.invited.join(' · '));
  if(v.incoming){
   v.decline.disabled=v.answer.disabled=!!pending.size;
   return
  }
  v.end.disabled=pending.has('hangup');
  if(v.rec){
   const on=!!info.recording;
   v.rec.disabled=v.end.disabled||info.phase!=='active'||!!v.starting;
   v.rec.setAttribute('aria-pressed',String(on));
   set(v.rec.lastChild,on?l('עצירת הקלטה','Stop recording'):l('הקלטה','Record'));
   v.state.classList.toggle('waRecLive',on)
  }
  v.speaker.disabled=v.end.disabled||pending.has('speaker')||typeof info.speaker!=='boolean';
  v.speaker.setAttribute('aria-pressed',!!info.speaker);
  v.mute.disabled=v.end.disabled||pending.has('mute');
  v.mute.setAttribute('aria-pressed',!!info.muted);
  set(v.mute.lastChild,info.muted?l('ביטול השתקה','Unmute'):l('השתקה','Mute'));
  const available=canVideo(info),incoming=available&&!!info.videoRequest;
  v.video.disabled=!available||v.end.disabled;
  v.video.classList.toggle('waCameraUpgrade',available);
  v.video.classList.toggle('requested',incoming);
  v.request.hidden=!incoming;
  set(v.video.lastChild,incoming?l('קבלת וידאו','Accept video'):l('וידאו','Video'));
  v.video.setAttribute('aria-description',l('שיתוף המצלמה הקדמית','Share front camera'))
 }
 return {sync,clear,resume,refresh,get revision(){return revision},back(){
  if(view?.details&&!view.details.hidden)details(false);
  else minimize()
 }}
})();
function syncCall(info,polled=false){callSurface.sync(info,polled)}
