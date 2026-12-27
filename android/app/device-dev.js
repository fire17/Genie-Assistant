// The paired native host owns identity, duration and capture permissions.
// Nothing here is a generic click, script, logging or DOM inspection API.
;const deviceDevSurface=(()=>{
 const host=window.GenieHost;
 if(!inChatTask||!['deviceDevReady','deviceDevStart','deviceDevStop','deviceDevDisable'].every(k=>typeof host?.[k]==='function'))return null;
 const t=(he,en)=>stage.dir==='rtl'?he:en;
 const make=(tag,id,text)=>{
  const el=document.createElement(tag);
  if(id)el.id=id;
  if(tag==='button'){el.type='button';el.setAttribute('data-web-gesture','')}
  if(text)el.textContent=text;
  return el
 };
 const sources=['voice','mic','media'];
 const label=id=>({
  voice:t('הקול של ג׳רי','Jerry’s voice'),
  mic:t('מיקרופון','Microphone'),
  media:t('שמע המכשיר','Device audio'),
  previews:t('לאפשר תצוגות ממשק חתומות מג׳יני','Allow signed Genie UI previews')
 })[id];
 let state='off',audio={},jerry=null,owner=null,returnFrom=null,sheetWatch,sessionWatch,timer;
 let expanded=false,quietUntil=0;
 const held=new Set();
 /*device-observation*/
 const observes=typeof host.deviceDevObservation==='function'&&typeof observeDeviceUI==='function';
 let stopObserver,observationUntil=0;
 // The Live return and observations both require an unobstructed, non-private
 // foreground. Resuming does not depend on the optional observation bridge.
 function observationSafe(){return observes&&safeForeground()}
 function safeForeground(){
  if(state!=='active'||!bar.isConnected||document.hidden||!document.hasFocus()||
     devicePage!=='ready'||!stage.matches('.in-chat')||glass.inert||!chatInfo.hidden||
     stage.matches('[data-setup],[data-peer],[data-ringing],[data-call-strip],[data-wa-screen]')||
     window.geniePrivacy?.incognito?.()!==false||window.waPlayback?.privateClip?.()||
     call||voiceNote||!floatLayer.hidden||!by('gcLayer').hidden||document.querySelector('dialog[open],body[data-web-modal]'))return false;
  return clearOfSensitiveFields()
 }
 function stopObserving(){stopObserver?.();stopObserver=null;observationUntil=0}
 const running=()=>['authorizing','waiting','reconnecting','active'].includes(state);
 const ready=()=>{try{return host.deviceDevReady()===true}catch{return false}};
 const continuous=typeof host.deviceDevContinue==='function'&&typeof host.deviceDevSettings==='function';
 const settings=()=>{try{return continuous?host.deviceDevSettings():14}catch{return 0}};
 const windowMode=continuous&&typeof host.deviceDevWindowSupported==='function'&&host.deviceDevWindowSupported()===true;
 const appActive=()=>windowMode&&!!(settings()&16);
 const remembersPreviews=typeof host.deviceDevPreviews==='function'&&typeof host.deviceDevSetPreviews==='function';
 const savedPreviews=()=>{try{return remembersPreviews&&host.deviceDevPreviews()===true}catch{return false}};
 const local=e=>e.isTrusted&&!document.hidden&&e.currentTarget.isConnected&&!e.currentTarget.closest('[inert],[hidden]');
 const status=()=>({
  reconnecting:t('מתחברים מחדש…','Reconnecting…'),
  authorizing:t('ממתינים לאישור של Android…','Waiting for Android permission…'),
  waiting:t('ממתינים למחשב המקושר…','Waiting for the paired computer…'),
  active:t('שיתוף בפיתוח פעיל','Developer sharing is active'),
  blocked:t('יש לבדוק את הקישור למחשב, עדכוני הפיתוח והרשאת התזמון.','Check Genie Link, development updates and timing permission.')
 })[state]||'';
 const bar=make('div','deviceDevBar'),stop=make('button','deviceDevStop'),toggle=make('button','deviceDevAudio'),
       tray=make('div','deviceDevTray');
 bar.setAttribute('role','group');bar.setAttribute('data-web-gesture','');
 tray.setAttribute('aria-live','polite');toggle.setAttribute('aria-controls',tray.id);
 bar.append(stop,toggle,tray);
 // One ephemeral, text-only status from the paired developer. It has no
 // navigation or command surface, and never survives a sharing interruption.
 const bulletin=make('aside','deviceDevBulletin'),update=make('bdi'),dismiss=make('button','deviceDevDismiss','×');
 const canTalk=['deviceDevTalkEnabled','deviceDevSetTalk','deviceDevStopTalk'].every(k=>typeof host[k]==='function');
 const talkLabel=()=>t('עדכוני קול מהמעבדה','Lab voice updates');
 let bulletinTimer,talking=false;
 const cut=make('button','deviceDevCut','■');
 cut.setAttribute('aria-label',t('עצירת עדכון קולי','Stop voice update'));
 cut.onclick=e=>{if(local(e)&&talking)host.deviceDevStopTalk()};
 window.genieDevTalk=phase=>{
  if(!canTalk||state!=='active')return;
  if(phase==='settings'){renderBar();return}
  if(phase==='playing'){
   talking=true;expanded=false;renderBar();clearBulletin();
   bulletin.dataset.talk='on';
   bulletin.replaceChildren(make('strong',null,t('המעבדה','Lab')),update,cut);
   update.textContent=t('עדכון קולי מתנגן','Playing voice update');
   bar.append(bulletin)
  }else if(talking&&['stopped','played','failed'].includes(phase)){
   talking=false;clearBulletin()
  }
 };
 update.setAttribute('role','status');update.setAttribute('aria-atomic','true');
 function clearBulletin(){
  clearTimeout(bulletinTimer);delete bulletin.dataset.talk;bulletin.remove();update.textContent=''
 }
 // Keep one notice on the same expiry clock, including when audio options
 // are open. In that case it belongs in the tray's scrollable content.
 function placeBulletin(){
  if(expanded){
   if(bulletin.parentNode!==tray){tray.prepend(bulletin);tray.scrollTop=0}
  }else if(bulletin.parentNode!==bar)bar.append(bulletin)
 }
 dismiss.onclick=e=>{if(local(e))clearBulletin()};
 window.genieDevBulletin=message=>{
  if(talking)return false;
  if(state!=='active'||!bar.isConnected||document.hidden||!document.hasFocus()||!ready()||
     typeof message!=='string'||message.length>320||Array.from(message).length>160)return false;
  const text=message.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gi,' ').trim();
  if(!text||/(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:www\.|mailto:|tel:|data:|javascript:)|\b[\w-]+\.[a-z]{2,}\b)/i.test(text))return false;
  clearBulletin();
  dismiss.setAttribute('aria-label',t('סגירת עדכון פיתוח','Dismiss development update'));
  bulletin.replaceChildren(make('strong',null,t('עדכון פיתוח','Development update')),update,dismiss);
  placeBulletin();update.textContent=text;update.scrollTop=0;
  bulletinTimer=setTimeout(clearBulletin,10000);
  return true
 };
 for(const event of ['pagehide','blur'])window.addEventListener(event,clearBulletin);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearBulletin()});
 document.addEventListener('freeze',clearBulletin);
 // Live is a separate, foreground-only grant. The native host owns all proof
 // events. No transcript, option, session or result survives the grant.
 function createDevLive(){
  if(!['deviceDevLiveReady','deviceDevLiveStart','deviceDevLiveStop'].every(k=>typeof host[k]==='function'))return null;
  const capability=()=>{try{return host.deviceDevLiveReady()&15}catch{return 0}};
  // A consent-aware native entry point and a paired Lab capability are
  // both required. Older hosts continue to use the original voice gesture.
  const canRelay=caps=>(caps&12)===12&&typeof host.deviceDevLiveStartWithCaptions==='function';
  const updateChoice=()=>{
   try{
    if(!continuous||typeof host.deviceDevLiveStartWithUpdates!=='function')return -1;
    const choice=host.deviceDevLiveUpdateChoice();
    return choice===0||choice===1?choice:-1
   }catch{return -1}
  };
  let current=null,returning=null;
  const tap=event=>{try{host.deviceDevLiveTap?.(event)}catch{}};
  function blocked(code){tap('blocked');failed(code)}
  function permitted(){
   return state==='active'&&bar.isConnected&&!document.hidden&&document.hasFocus()&&devicePage==='ready'&&
    !stage.matches('[data-setup],[data-peer],[data-ringing],[data-call-strip],[data-wa-screen]')
  }
  function cancelReturn(notify){
   const ticket=returning;if(!ticket)return;
   returning=null;clearInterval(ticket.clock);ticket.panel.remove();
   delete bar.dataset.liveDock;
   if(notify)try{host.deviceDevLiveStop(ticket.id)}catch{stopSharing()}
  }
  function stopLive(notify=true){
   cancelReturn(notify);
   const s=current;if(!s)return;
   current=null;cancelAnimationFrame(s.scroll);clearTimeout(s.connect);
   s.guard.disconnect();s.localText.textContent=s.answer.textContent=s.reply.textContent=s.caption.textContent='';s.proofs.replaceChildren();s.head.remove();s.proofs.remove();
   delete bar.dataset.liveDock;
   if(notify)try{host.deviceDevLiveStop(s.id)}catch{stopSharing()}
   const panel=by('deviceDevLiveCard');
   if(panel)panel.replaceWith(card())
  }
  const endButton=id=>{
   const btn=make('button',id,t('סיום Live','End Live'));
   btn.onclick=e=>{if(local(e))stopLive()};
   return btn
  };
  function failed(code){
   if(document.hidden)return;
   const messages=new Map([
    ['screen',t('חזרו לג׳יני, סגרו חלונות פתוחים ונסו שוב.','Return to Genie, close open dialogs and retry.')],
    ['review',t('ההרשאות השתנו. בדקו אותן ולחצו שוב על התחלת Live.','Permissions changed. Review them and tap Start Live again.')],
    ['video',t('כבו את שיתוף החלון ונסו שוב.','Turn off window sharing and retry.')],
    ['timeout',t('אין מענה מ־Live. בדקו את הרשת ונסו שוב.','Live timed out. Check your network and retry.')],
    ['live-model',t('Live אינו זמין. בדקו את הגישה ב־Codex.','Live unavailable. Check access in Codex.')],
    ['mic',t('אפשרו גישה למיקרופון בהגדרות Android.','Allow microphone access in Android settings.')],
    ['busy',t('סיימו את השיחה הפעילה ונסו שוב.','End the current call and try again.')],
    ['account',t('התחברו שוב ל־Codex.','Sign in to Codex again.')],
    ['live-sdp',t('חיבור השמע נכשל. בדקו את הרשת ונסו שוב.','Audio connection failed. Check your network and retry.')],
    ['live-event',t('השיחה נקטעה. התחילו שיחת Live חדשה.','The session was interrupted. Start Live again.')],
    ['limit',t('הגעתם למגבלה. בדקו את השימוש ב־Codex.','Limit reached. Check your Codex usage.')],
    ['blocked',t('ודאו ששיתוף הפיתוח פעיל ושג׳יני בחזית.','Keep Genie in front and check developer sharing.')],
    ['live-start',t('החיבור נכשל. בדקו את הרשת ונסו שוב.','Connection failed. Check your network and retry.')]
   ]);
   const message=messages.get(code)||t('חיבור Live הופסק. נסו שוב.','Live ended. Try again.');
   const panel=by('deviceDevLiveCard');
   if(!panel)return notice(message);
   panel.querySelector('#deviceDevLiveError')?.remove();
   const warning=make('p','deviceDevLiveError',message);
   warning.setAttribute('role','alert');panel.prepend(warning);warning.scrollIntoView({block:'nearest'})
  }
  function card(){
   const panel=make('div','deviceDevLiveCard'),info=make('p','deviceDevLiveInfo');
   panel.append(make('strong',null,'Live 1.1 · Codex'),info);
   if(current){
    info.textContent=t('שיחה פעילה עד לסיום או יציאה מג׳יני.','Live ends when you stop or leave Genie.');
    if(current.allowCaptions)info.append(t(' תמלול שני הצדדים משותף עם המפתח דרך Lab.',
     ' Both sides of the conversation are shared as text with the developer via Lab.'));
    if(current.auto)info.append(t(' בקשות מחוץ לכלים המקומיים מועברות אוטומטית למפתח.',' Requests beyond local tools go to the developer automatically.'));
    if(current.updates)info.append(t(' אחרי עדכון ג׳יני תחזור ל־Live עם ספירה לאחור וביטול.',
     ' After an update, Genie will count down before resuming Live. You can cancel.'));
    panel.append(endButton('deviceDevLiveEnd'));
    return panel
   }
   const caps=capability();
   if(!(caps&1)){
    info.textContent=t('נדרש חיבור ל־Codex ואישור למיקרופון.','Live needs Codex and microphone access.');
    return panel
   }
   info.textContent=t('הקול שלך יישלח ל־OpenAI דרך Codex. תמלול זמני יוצג כאן עד לסיום או יציאה מג׳יני.',
    'Your microphone goes to OpenAI via Codex. Live captions appear here until you stop or leave Genie.');
   function option(id,text,change,checked=false){
    const button=make('button',id,text);
    button.setAttribute('role','checkbox');button.setAttribute('aria-checked',String(checked));
    button.onclick=e=>{
     if(!local(e)||current)return;
     checked=!checked;button.setAttribute('aria-checked',String(checked));change?.(checked)
    };
    panel.append(button);
    return ()=>checked
   }
   const video=caps&2&&appActive()?option('deviceDevLiveVideo',t('לשתף עם OpenAI את חלון ג׳יני, כולל הודעות גלויות','Share the Genie window with OpenAI, including visible messages')):()=>false;
   const allowLab=!!(caps&4),allowCaptions=canRelay(caps);
   const policy=make('span');
   const explicit=t(' פעולות מתבצעות בטלפון. רק בקשה מפורשת למעבדה תישלח כמשימה (עד 400 תווים או אימוג׳י). ייתכן שהתשובות יוקראו.',
    ' Actions run on this phone. Only explicit Lab requests become tasks (up to 400 characters or an emoji). Replies may be read aloud.');
   if(allowLab){policy.textContent=explicit;info.append(policy)}
   const auto=allowCaptions&&typeof host.deviceDevLiveStartAuto==='function'?
    option('deviceDevLiveAuto',t('העברה אוטומטית למפתח של בקשות מחוץ לכלים המקומיים בשיחה הזו בלבד',
     'Auto-forward requests beyond local tools to the developer for this session only'),on=>{
      policy.textContent=on?t(' בקשות אלו יישלחו למפתח כמשימות דרך Lab. ייתכן שהתשובות יוקראו.',
       ' These requests go to the developer as Lab tasks. Replies may be read aloud.'):explicit
     }):()=>false;
   if(allowCaptions)info.append(make('span','deviceDevLiveDisclosure',t(
    'בזמן Live תמלול שני הצדדים נשלח ישירות למפתח דרך חיבור ה־Lab המקושר. התמלול החלקי הוא תצוגה מקדימה, ואחריו נשלח הנוסח הסופי.',
    'While Live is active, captions from both sides go directly to the developer as text over your paired Lab connection. Partial captions are previews, followed by the final transcript.')));
   if(observes&&allowCaptions)info.append(make('span','deviceDevObservationInfo',t(
    'כשהמיקרופון מושתק, המעבדה יכולה להשמיע עדכון קצר כל שתי דקות. ההגדרה כוללת גם התראות ממשק.',
    'Lab voice updates include interface alerts and a short update every two minutes while your mic is muted.')));
   // The remembered checkbox is a preference, never a Start command.
   const choice=allowCaptions&&!(caps&2)?updateChoice():-1;
   const updates=choice<0?null:option('deviceDevLiveUpdates',t(
    'לחזור ל־Live אחרי עדכוני ג׳יני בזמן שיחה. המיקרופון יופעל בחזית אחרי 5 שניות והתמלול ישותף עם אותה מעבדה. אפשר לבטל. העברה אוטומטית של משימות תכבה.',
    'Resume Live after updates during a call. In the foreground, the mic restarts after 5 seconds and captions return to this Lab. You can cancel. Auto-forwarding turns off.'
   ),null,choice===1);
   const begin=make('button','deviceDevLiveStart',t('התחלת Live','Start Live'));
   begin.setAttribute('aria-describedby',info.id);
   begin.onclick=e=>{
    if(!e.isTrusted)return;
    tap('attempt');
    try{
     if(current)return blocked('busy');
     const sheet=by('releaseSheet');
     if(!local(e)||panel!==by(panel.id)||chatInfo.hidden||!sheet||!chatInfo.contains(sheet)||!sheet.contains(panel)||
        document.querySelector('dialog[open]'))return blocked('screen');
     if(state!=='active'||sheet.querySelector('#releaseDevelopment')?.getAttribute('aria-checked')!=='true'||!ready())return blocked('blocked');
     if(!permitted())return blocked('screen');
     const allowVideo=video(),needed=1|(allowVideo?2:0)|(allowLab?4:0),fresh=capability();
     if((fresh&needed)!==needed||!!(fresh&4)!==allowLab||canRelay(fresh)!==allowCaptions||auto()&&typeof host.deviceDevLiveStartAuto!=='function'){
      panel.replaceWith(card());return blocked('review')
     }
     if(allowVideo&&!canFrame())return blocked('video');
     if(updates&&updateChoice()!==choice){panel.replaceWith(card());return blocked('review')}
     cancelReturn(true);
     start(allowVideo,allowLab,allowCaptions,auto(),updates?.())
    }catch{stopLive();blocked('live-start')}
   };
   panel.append(begin);
   return panel
  }
  function proof(id,title,hint){
   const tile=make('div',id),badge=make('span'),status=make('bdi',null,hint);
   tile.append(badge,make('bdi',null,title),status);
   tile.setAttribute('role','status');tile.dataset.proof='waiting';
   return {tile,show(state,icon,detail){
    tile.dataset.proof=state;badge.textContent=icon;status.textContent=detail
   }}
  }
  const routes=new Map([
   ['muted',['מושתק','Muted']],['headset',['אוזניות','Headset']],['speaker',['רמקול','Speaker']],
   ['earpiece',['אפרכסת','Earpiece']],['unknown',['מדיה','Media']],
   ['focus-denied',['שמע תפוס','Audio busy']],['interrupted',['שמע נקטע','Interrupted']]
  ]);
  const toolStates=new Map([
   ['unavailable',['הכלי לא זמין','Tool unavailable']],['invalid',['נסו לנסח שוב','Please rephrase']],
   ['too-long',['ארוך מדי · נא לפצל','Too long · Split request']],
   ['checking',['בודק שוב…','Checking again…']],['no-action',['לא הופעל כלי','No tool called']],
   ['ending',['מסיים שיחה…','Ending session…']]
  ]);
  function clearToolError(s){
   if(s.toolStatus.dataset.code==='ending')return;
   s.toolStatus.textContent='';delete s.toolStatus.dataset.code
  }
  const stages=new Map([
   ['pending',['ממתין למעבדה','Queued']],['accepted',['התקבל בקישור','Accepted by link']],['returned',['חזרה תשובה','Returned']],
   ['expired',['פג הזמן','Expired']],['failed',['נכשל','Failed']]
  ]);
  function showRoute(s,route){
   if(!routes.has(route))return;
   const name=t(...routes.get(route));
   s.volume.textContent='♪ '+name;s.volume.dataset.route=route;
   s.volume.setAttribute('aria-label',t('עוצמת מדיה ב־Android','Android media volume')+' · '+name)
  }
  function audioControls(s,strip){
   const group=make('div','deviceDevLiveAudio');
   function control(source,id,label,name,path){
    const button=make('button',id),state=make('small',id+'State','…'),title=make('span',null,label);
    button.disabled=true;
    button.setAttribute('aria-label',name);
    button.setAttribute('aria-describedby',state.id);
    button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/><path d="M3 3l18 18"/></svg>';
    title.append(state);button.append(title);group.append(button);
    button.onclick=e=>{
     if(!local(e)||current!==s||!s.active||!permitted()||button.disabled)return;
     // Request a specific setting. Only the session-bound native reply changes the display.
     try{host.deviceDevLiveMute(s.id,source,button.dataset.state!=='muted')}
     catch{audioDenied()}
    };
    return value=>{
     if(value===button.dataset.state)return;
     button.dataset.state=value;
     button.setAttribute('aria-pressed',String(value==='muted'));
     state.textContent=value==='muted'?t('מושתק','Muted'):value==='held'?t('בהשהיה','Paused'):t('פעיל','On');
     button.disabled=false
    }
   }
   const mic=control('mic','deviceDevLiveMic',t('המיקרופון שלי','My mic'),t('השתקת המיקרופון שלי','Mute my microphone'),
    'M8 6a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3');
   const voice=control('voice','deviceDevLiveVoice',t('הקול של Live','Live voice'),t('השתקת הקול של Live','Mute Live voice'),
    'M3 9h4l5-4v14l-5-4H3ZM16 9a4.5 4.5 0 0 1 0 6m3-9a9 9 0 0 1 0 12');
   strip.append(group);
   return text=>{
    if(typeof text!=='string'||!/^(on|muted|held) (on|muted)$/.test(text))return;
    const [input,output]=text.split(' ');
    mic(input);voice(output)
   }
  }
  function audioDenied(){notice(t('מצב השמע לא השתנה. נסו שוב.','Audio unchanged. Tap again.'))}
  function start(video,lab,allowCaptions,auto,updates,returnId){
   const id=returnId||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
   const head=make('div','deviceDevLiveHead'),proofs=make('div','deviceDevLiveProofs');
   const move=make('button','deviceDevLiveDock'),status=make('bdi','deviceDevLiveStatus',t('מתחברים…','Connecting…'));
   const lines=make('div','deviceDevLiveCaptions'),caption=make('bdi','deviceDevLiveCaption','…'),reply=make('bdi','deviceDevLiveReply','…');
   lines.append(make('strong',null,t('אני','You')),caption,make('strong',null,'Live'),reply);
   const localProof=proof('deviceDevLiveTool',t('כלי Codex','Codex tool'),t('ממתין לכלי','Awaiting tool'));
   const labProof=proof('deviceDevLiveAgent',t('סוכן Lab','Lab agent'),lab?t('ממתין לבקשה','Awaiting request'):t('כבוי','Off'));
   const strip=make('div','deviceDevLiveStrip'),volume=make('button','deviceDevLiveVolume');
   const handoff=make('small','deviceDevLiveHandoff'),answer=make('bdi','deviceDevLiveAnswer');
   const toolStatus=make('small','deviceDevLiveToolStatus'),localText=make('bdi','deviceDevLiveLocalText');
   localText.setAttribute('role','status');localText.setAttribute('aria-label',t('תוצאה מקומית של Codex','Local Codex result'));
   answer.setAttribute('role','status');answer.setAttribute('aria-label',t('תשובה מהמעבדה','Lab answer'));
   const relay=allowCaptions?make('bdi','deviceDevLiveRelay'):null;
   const s=current={id,video,lab,allowCaptions,auto,updates,relay,receipts:0,localProof,labProof,head,proofs,status,caption,reply,volume,handoff,answer,toolStatus,localText,count:0,sheet:by('releaseSheet')};
   if(typeof host.deviceDevLiveVolume==='function'){
    showRoute(s,'unknown');volume.setAttribute('aria-live','polite');
    volume.onclick=e=>{
     if(!local(e)||current!==s||!permitted())return;
     try{host.deviceDevLiveVolume(s.id)}catch{notice(t('השתמשו בכפתורי העוצמה במכשיר','Use the phone’s volume keys'))}
    };
    strip.append(volume)
   }
   if(relay){
    const stack=make('div','deviceDevLiveState');
    relay.dir='ltr';relay.setAttribute('role','status');
    stack.append(status,relay);strip.prepend(stack)
   }else strip.prepend(status);
   if(typeof host.deviceDevLiveMute==='function')s.audio=audioControls(s,strip);
   localProof.tile.append(toolStatus);labProof.tile.append(handoff);
   // Native rechecks the lease for each event. Keep partial captions free
   // of synchronous WebView bridge calls and conversation DOM scans.
   s.guard=new MutationObserver(()=>{if(current===s&&!permitted())stopLive()});
   s.guard.observe(stage,{attributes:true,attributeFilter:['class','data-setup','data-peer','data-ringing','data-call-strip','data-wa-screen']});
   const dock=bottom=>{
    bar.dataset.liveDock=bottom?'bottom':'top';
    move.textContent=bottom?'↑':'↓';
    move.setAttribute('aria-label',bottom?t('העברה למעלה','Move to top'):t('העברה למטה','Move to bottom'))
   };
   dock(true);
   move.onclick=e=>{if(local(e)&&current===s){expanded=false;renderBar();dock(bar.dataset.liveDock!=='bottom')}};
   head.append(move,endButton('deviceDevLiveStop'));
   proofs.append(strip,lines,localProof.tile,labProof.tile,localText,answer);
   proofs.dataset.phase='connecting';
   expanded=false;renderBar();bar.prepend(head);bar.append(proofs);
   by('deviceDevLiveCard')?.replaceWith(card());
   s.connect=setTimeout(()=>{if(current===s){tap('timeout');stopLive();failed('timeout')}},45000);
   if(returnId)return;
   if(updates!==undefined)host.deviceDevLiveStartWithUpdates(id,auto,updates);
   else if(auto)host.deviceDevLiveStartAuto(id,video,lab);
   else if(allowCaptions)host.deviceDevLiveStartWithCaptions(id,video,lab);
   else host.deviceDevLiveStart(id,video,lab)
  }
  function returnSafe(){
   return !current&&ready()&&safeForeground()
  }
  function canCancel(button){
   const r=button.getBoundingClientRect();
   return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
    button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }
  // Native owns the single-use handoff and minimum delay. Only acknowledge
  // while the cancellation control is visible, focused and unobstructed.
  window.genieDeviceDevLiveReturn=(id,connect)=>{
   if(!/^[0-9a-f]{32}$/.test(id)||!returnSafe()||updateChoice()!==1||
      (capability()&13)!==13||!canRelay(capability()))return false;
   if(connect===true){
    if(!returning||returning.id!==id||performance.now()-returning.at<4900||!canCancel(returning.cancel))return false;
    cancelReturn(false);
    start(false,true,true,false,true,id);
    return current?.id===id
   }
   if(connect!==false||returning)return false;
   const panel=make('div','deviceDevLiveReturn'),label=make('span'),cancel=make('button','deviceDevLiveCancel',t('ביטול','Cancel'));
   label.setAttribute('role','status');
   panel.append(label,cancel);
   expanded=false;renderBar();bar.dataset.liveDock='bottom';bar.append(panel);
   const ticket=returning={id,panel,cancel,at:performance.now()};
   cancel.onclick=e=>{if(local(e)&&returning===ticket)cancelReturn(true)};
   const tick=()=>{
    if(returning!==ticket)return;
    const elapsed=performance.now()-ticket.at;
    if(!returnSafe()||!canCancel(cancel)||elapsed>8000)return cancelReturn(true);
    const n=Math.max(1,Math.ceil((5000-elapsed)/1000));
    if(n!==ticket.n)label.textContent=t('מיקרופון Live ושיתוף תמלול עם המעבדה יחזרו בעוד '+n+' שנ׳',
      'Live mic and Lab captions resume in '+n+'s');
    ticket.n=n
   };
   ticket.clock=setInterval(tick,200);tick();
   return returning===ticket
  };
  function captionLine(s,line,text){
   if(typeof text!=='string')return;
   const value=text.slice(-1200).replace(/^[\uDC00-\uDFFF]|[\u0000-\u001F\u202A-\u202E\u2066-\u2069]/g,' ').trim();
   if(!value||line.textContent===value)return;
   line.textContent=value;
   if(!s.scroll)s.scroll=requestAnimationFrame(()=>{
    s.scroll=0;
    if(current!==s)return;
    for(const el of [s.caption,s.reply])el.scrollTop=el.scrollHeight
   })
  }
  function validProof(text,ms){
   return typeof text==='string'&&Number.isSafeInteger(ms)&&ms>=0&&
    /^[\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F900}-\u{1FAFF}\u2600-\u27BF]\uFE0F?$/u.test(text)
  }
  window.genieDeviceDevLive=(id,kind,text,ms)=>{
   if(returning?.id===id&&kind==='stopped')return cancelReturn(false);
   const s=current;
   if(!s||s.id!==id)return;
   if(kind==='paused')return stopLive();
   if(kind==='stopped'||kind==='failed'){
    stopLive(false);
    if(kind==='failed')failed(text);
    return
   }
   if(!permitted())return stopLive();
   if(kind==='route')return showRoute(s,text);
   if(kind==='renewing'&&s.active){
    s.renewing=true;s.status.textContent=t('מחדשים חיבור…','Reconnecting…');return
   }
   if(kind==='listening'||kind==='listening-requested'){
    const confirmed=kind==='listening'&&['Auto','Live 1.1','Live 1.2'].includes(text);
    if(!s.active||confirmed||s.renewing)s.status.textContent=(s.audio?t('מחובר','Connected'):t('מקשיב','Listening'))+(confirmed?' · '+text:'')+
      (s.video?t(' · חלון משותף',' · Sharing window'):'');
    s.renewing=false;
    if(s.active)return;
    clearTimeout(s.connect);s.active=true;s.proofs.dataset.phase='listening';
    if(s.relay)s.relay.textContent='Live → Lab';
    // Settings supplies a Back callback which would reopen setup and
    // immediately revoke the new session. Only dismiss this exact sheet.
    if(s.sheet&&s.sheet===by('releaseSheet')&&!chatInfo.hidden&&chatInfo.contains(s.sheet))closeChatInfo();
    s.sheet=null;return
   }
   if(!s.active)return;
   if(kind==='audio')return s.audio?.(text);
   if(kind==='audio-denied'&&s.audio)return audioDenied();
   // Only a native acknowledgement counts. It never replaces a task,
   // tool receipt, assistant caption, route or independent Live status.
   if(kind==='caption-received'&&s.relay&&text===''){
    s.receipts++;
    s.relay.replaceChildren('Live → Lab · ',make('bdi',null,t('תמלולים שהתקבלו','Finals received')+' '+s.receipts));
    return
   }
   if(kind==='local-handoff'&&text==='request'){
    s.status.textContent=t('התקבלה משימה מ־Live','Live handoff received');return
   }
   if(kind==='local-handoff'&&['start','steer'].includes(text)){
    clearToolError(s);
    s.turns=(s.turns||0)+1;
    s.status.textContent=(text==='start'?t('משימה ב־Codex','Codex task'):t('המשך ב־Codex','Codex follow-up'))+' · '+s.turns;
    return
   }
   // Delivery is a receipt, never an answer. Keep the pending emoji so
   // only a matching return can verify it and a timeout still expires it.
   if(kind==='lab-delivered'&&s.lab){
    if(text==='emoji'&&s.pending)s.labProof.show('delivered','',t('הגיע למפתח','At developer'));
    if(text==='task'&&s.handoff.dataset.step==='accepted'){
     s.handoff.dataset.step='delivered';
     s.handoff.textContent=t('משימה ','Task ')+s.count+' · '+t('הגיע למפתח','Developer received')
    }
    return
   }
   // Delegation status never creates, satisfies or replaces emoji proof.
   if(kind==='handoff'&&s.lab&&stages.has(text)){
    if(text==='pending')clearToolError(s);
    if(text==='pending'||!s.count){s.count++;s.answer.textContent=''}
    s.handoff.dataset.step=text;
    s.handoff.textContent=t('משימה ','Task ')+s.count+' · '+t(...stages.get(text));
    return
   }
   if(kind==='lab-speech'&&s.lab&&['accepted','rejected'].includes(text)){
    s.status.textContent=text==='accepted'?t('שירות הקול קיבל את התשובה','Voice service accepted reply'):t('הקראת התשובה נכשלה','Voice reply failed');
    return
   }
   if(kind==='tool-status'&&toolStates.has(text)){
    s.toolStatus.dataset.code=text;s.toolStatus.textContent=t(...toolStates.get(text));
    if(['invalid','too-long','no-action'].includes(text)&&s.lab&&['returned','expired','failed'].includes(s.handoff.dataset.step)){
     s.handoff.textContent='';delete s.handoff.dataset.step;s.answer.textContent=''
    }
    return
   }
   if((kind==='local-text'||(kind==='lab-answer'||kind==='direct-note')&&s.lab)&&typeof text==='string'&&text.length<=320&&Array.from(text).length<=160){
    const value=text.replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g,' ').trim();
    if(!value)return;
    if(kind==='local-text'){clearToolError(s);s.localText.textContent=value}
    else s.answer.textContent=kind==='direct-note'?t('עדכון ישיר · ','Direct update · ')+value:value;
    return
   }
   if(kind==='transcript'||kind==='transcript-done'||kind==='caption'||kind==='caption-done')
    return captionLine(s,s.caption,text);
   if(kind==='assistant-caption'||kind==='assistant-caption-done')return captionLine(s,s.reply,text);
   if(kind==='lab-task-symbol'&&s.lab&&!s.pending&&s.handoff.dataset.step==='returned'&&validProof(text,ms)){
    s.labProof.show('verified',text,t('תשובת סוכן','Agent reply'));return
   }
   if(kind==='lab-pending'&&s.lab&&validProof(text,ms)){
    clearToolError(s);s.pending=text;s.labProof.show('pending','',t('ממתין לסוכן…','Awaiting agent…'))
   }else if(kind==='lab-timeout'&&s.pending){
    s.pending=false;s.labProof.show('expired','',t('אין מענה','Timed out'))
   }else if((kind==='local-tool'||kind==='lab-reply'&&s.pending===text)&&validProof(text,ms)){
    if(kind==='lab-reply')s.pending=false;
    clearToolError(s);
    const result=kind==='local-tool'?s.localProof:s.labProof;
    result.show('verified',text,ms===0?'✓':'✓ '+(ms<1000?ms+' ms':(ms/1000).toFixed(2)+' s'))
   }
  };
  window.genieDeviceDevLiveCanFrame=id=>!!(current?.active&&current.video&&current.id===id&&permitted()&&ready()&&canFrame());
  for(const event of ['pagehide','blur'])window.addEventListener(event,()=>stopLive());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopLive()});
  document.addEventListener('freeze',()=>stopLive());
  const shortcut=make('button','deviceDevLiveOpen','Live');
  shortcut.setAttribute('aria-label',t('אפשרויות Live','Live options'));
  shortcut.onclick=e=>{
   if(!local(e)||current||!permitted()||!ready())return;
   if(!by('releaseSheet')&&!window.genieReleases?.open())return;
   expanded=false;renderBar();
   requestAnimationFrame(()=>by('deviceDevLiveCard')?.scrollIntoView({block:'center'}))
  };
  bar.prepend(shortcut);
  return {card,stop:stopLive}
 }
 const live=createDevLive();
 function place(){
  if(!running()){bar.remove();return}
  // Dialogs in the top layer make the rest of the document inert.
  const dialogs=document.querySelectorAll('dialog[open]');
  if(dialogs.length)live?.stop();
  const top=dialogs[dialogs.length-1],header=top?.id==='jerryLive'&&top.querySelector('header');
  const parent=header||top||document.body;
  if(bar.parentNode!==parent){
   parent.prepend(bar);
   // Only watch removals while hosted by a modal. Inbox and transcript
   // rendering can otherwise create thousands of unrelated child changes.
   sessionWatch?.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open'],childList:!!top})
  }
 }
 function renderBar(){
  if(!running())return place();
  const selected=sources.filter(k=>audio[k]);
  const liveApp=appActive();
  bar.dir=stage.dir;bar.dataset.mode=liveApp?'window':'layout';bar.dataset.state=state;bar.setAttribute('aria-label',status());
  stop.textContent=liveApp?t('עצירת מסך','Stop view'):t('עצירה','Stop');
  stop.setAttribute('aria-label',t('עצירת השיתוף לפיתוח','Stop developer sharing'));
  toggle.setAttribute('aria-expanded',String(expanded));
  toggle.setAttribute('aria-label',t('שמע משותף','Shared audio')+' · '+(selected.map(label).join(', ')||t('כבוי','Off')));
  toggle.textContent=state==='active'?(selected.length?t('שמע ','Audio ')+selected.length:t('שקט','Off')):'…';
  tray.hidden=!expanded;
  const notice=bulletin.isConnected;
  if(expanded){
   tray.replaceChildren(make('strong',null,liveApp?t('חלון ג׳יני בשיתוף','Sharing the Genie window'):status()));
   if(canTalk&&state==='active'){
    const option=make('button','deviceDevTalk',talkLabel());
    const on=host.deviceDevTalkEnabled()===true;
    option.setAttribute('role','switch');option.setAttribute('aria-checked',String(on));
    option.append(make('span',null,on?t('פועל','On'):t('כבוי','Off')));
    option.onclick=e=>{if(local(e)&&state==='active')host.deviceDevSetTalk(!on)};
    tray.append(option)
   }
   for(const key of selected){
    const disable=make('button',null,label(key));
    disable.append(make('span',null,t('כיבוי','Turn off')));
    disable.onclick=e=>{if(local(e)&&audio[key])try{host.deviceDevDisable(key)}catch{stopSharing()}};
    tray.append(disable)
   }
   if(state==='active'&&continuous&&!audio.media&&(settings()&8)&&typeof host.deviceDevRestoreMedia==='function'){
    const authorize=make('button',null,t('אישור שמע המכשיר ב־Android','Allow device audio in Android'));
    authorize.onclick=e=>{if(local(e))host.deviceDevRestoreMedia()};
    tray.append(authorize)
   }
   tray.append(make('small',null,selected.length?t('אפשר להפעיל מחדש רק בשיתוף חדש.','Start a new session to turn audio back on.'):t('אין שיתוף שמע','No audio shared')))
  }
  if(notice)placeBulletin();
  place()
 }
 function stopSharing(){
  if(!running())return;
  stopObserving();clearBulletin();live?.stop();
  // Keep the visible stop control until the host confirms that the lease
  // has actually ended, including when the Android bridge is unavailable.
  try{host.deviceDevStop()}catch{
   stop.textContent=t('נסו שוב','Retry');
   stop.setAttribute('aria-label',t('נסו לעצור שוב או צאו מג׳יני','Retry stop or leave Genie'))
  }
 }
 stop.onclick=e=>{if(local(e))stopSharing()};
 toggle.onclick=e=>{if(local(e)){expanded=!expanded;renderBar()}};
 function setState(next){
  if(!['authorizing','waiting','reconnecting','active','off','blocked'].includes(next))next='blocked';
  // A signed, approved UI refresh reattaches to the still-active native lease.
  if((next==='active'||next==='waiting'||next==='reconnecting'||next==='authorizing')&&!sessionWatch)observeSession();
  state=next;
  if(next!=='active')stopObserving();
  else if(observes&&!stopObserver)stopObserver=observeDeviceUI(observationSafe,(kind,target)=>{
   try{host.deviceDevObservation(kind,target);observationUntil=performance.now()+5000}catch{}
  });
  if(next!=='active'){talking=false;clearBulletin();live?.stop()}
  if(!running()){
   clearTimeout(timer);sessionWatch?.disconnect();sessionWatch=null;
   if(owner===by('jerryLive')&&owner?.open)jerry?.dismiss();
   else if(owner===by('releaseSheet')&&owner&&!chatInfo.hidden)window.genieReleases?.back();
   held.clear();audio={};expanded=false;owner=returnFrom=null
  }else if(state==='active'){
   if(returnFrom?.isConnected&&returnFrom===by('releaseSheet')&&!document.hidden&&!chatInfo.hidden)
    closeChatInfo();
   returnFrom=null
  }
  renderBar();renderCard()
 }
 window.genieDeviceDevState=setState;
 window.genieDeviceDevAudio=(voice,mic,media)=>{
  if(!running())return;
  audio={voice:voice===true,mic:mic===true,media:media===true};
  renderBar()
 };
 function observeSession(){
  // Removing an open modal directly doesn't change its open attribute.
  sessionWatch=new MutationObserver(changes=>{
   if(!bar.isConnected||changes.some(c=>c.type==='attributes'))place()
  });
  if(!continuous)timer=setTimeout(stopSharing,15*60000)
 }
 function startSharing(e,choices){
  if(!local(e)||running()||!document.hasFocus())return;
  const sheet=e.currentTarget.closest('#releaseSheet');
  if(!sheet||sheet!==by('releaseSheet')||!sheet.contains(by('releaseDevelopment'))||!ready())return setState('blocked');
  state='authorizing';returnFrom=sheet;
  setState('authorizing');
  try{
   if(continuous)host.deviceDevContinue(choices.previews,(choices.voice?2:0)|(choices.mic?4:0)|(choices.app?16:choices.media?8:0));
   else host.deviceDevStart(choices.previews,choices.voice,choices.mic,choices.media)
  }
  catch{try{host.deviceDevStop()}finally{setState('blocked')}}
 }
 function renderCard(){
  const dev=chatInfo.querySelector('#releaseDevelopment');
  if(!dev)return;
  const old=by('deviceDevCard');
  if(dev.getAttribute('aria-checked')!=='true'){
   live?.stop();old?.remove();
   // A newly mounted sheet may still show default values. Native owns revocation.
   if(!continuous&&running())stopSharing();
   return
  }
  if(old?.dataset.state===state&&old.dir===stage.dir)return;
  const card=make('section','deviceDevCard'),title=make('strong',null,t('שיתוף לפיתוח','Developer sharing'));
  card.dir=stage.dir;card.dataset.state=state;
  title.append(make('small',null,continuous?t('עד לעצירה','Until stopped'):t('עד 15 דקות','Up to 15 min')));
  const info=make('p','deviceDevInfo',t(
   'המחשב המקושר יראה את מבנה המסך בג׳יני ללא טקסט ואת התמונה של ג׳רי, וישמע את השמע שסימנת. הוא יוכל לגלול ולסנן את התיבה, לפתוח תפריטים ותצוגה שקטה של ג׳רי ולסגור את ג׳רי גם בזמן שיחה. יציאה מג׳יני עוצרת את השיתוף.',
   'Your paired computer can see Genie’s layout without text and Jerry’s scene, hear selected audio, scroll and filter the inbox, open menus, preview Jerry silently and close Jerry even during a call. Leaving Genie stops sharing.'));
  if(continuous)info.textContent=t(
   'המחשב המקושר יראה את מבנה ג׳יני בלי טקסט ואת תמונת ג׳רי, ישמע את השמע שסימנת ויוכל לנווט בתיבה ולסגור את ג׳רי. השיתוף מושהה ביציאה וחוזר כשתחזרו לג׳יני, גם אחרי עדכון. עצירה או כיבוי מצב פיתוח מבטלים את החזרה.',
   'Your paired computer sees the layout without text and Jerry’s scene, hears selected audio, and can navigate the inbox and close Jerry. Sharing pauses when you leave and resumes when you return, even after updates. Stop or turn off development to end it.');
  else if(remembersPreviews)info.append(t(
   ' אחרי עדכון מאומת, שיתוף פעיל יכול להתחדש רק לזמן שנותר. ייתכן ש־Android יבקש שוב אישור לשיתוף שמע המכשיר.',
   ' After a verified update, active sharing can resume for the time left. Android may ask again to share device audio.'));
  else info.append(t(' ייתכן ש־Android יבקש אישור.',' Android may ask for permission.'));
  const bits=settings();
  const choices={app:windowMode&&!!(bits&16),previews:savedPreviews(),voice:!!(bits&2),mic:!!(bits&4),media:!!(bits&8)};
  const layoutText=info.textContent;
  const modes=make('div','deviceDevModes');
  function showMode(){
   card.dataset.mode=choices.app?'window':'layout';
   info.textContent=choices.app?t(
    'המחשב המקושר יראה את חלון ג׳יני, כולל ההודעות שמוצגות, וישמע רק את המקורות שסימנת. אפשר לנווט בתיבה ולסגור את ג׳רי. מסכי כניסה ומצב פרטי מוסתרים. השיתוף חוזר בפתיחה עד לעצירה או כיבוי מצב פיתוח.',
    'Your paired computer sees the Genie window, including visible messages, hears selected sources and can navigate the inbox and close Jerry. Sign-in and Incognito screens stay hidden. Returns on reopen until you stop or leave development mode.'):layoutText;
   if(observes)info.textContent+=t(' תקלות בממשק מדווחות לפי סוג ואזור בלבד.',' Interface issues are reported by type and area only.');
   for(const b of modes.children)b.setAttribute('aria-pressed',String((b.dataset.mode==='window')===choices.app));
   const start=card.querySelector('#deviceDevStart');
   if(start)start.textContent=choices.app?t('שיתוף חלון ג׳יני','Share Genie window'):t('התחלת שיתוף','Start sharing')
  }
  card.append(title);
  if(windowMode&&!running()){
   modes.setAttribute('role','group');modes.setAttribute('aria-label',t('תצוגה במחשב','Computer view'));
   for(const mode of ['layout','window']){
    const b=make('button',null,mode==='layout'?t('מבנה בלבד','Layout'):t('חלון ג׳יני','Genie window'));
    b.dataset.mode=mode;
    b.onclick=e=>{if(local(e)&&!running()){choices.app=mode==='window';showMode()}};
    modes.append(b)
   }
   card.append(modes)
  }
  info.setAttribute('aria-live','polite');card.append(info);
  if(canTalk)card.append(make('small','deviceDevTalkNotice',t(
   'בזמן שיתוף אפשר לקבל עדכוני קול קצרים מהמעבדה, גם דרך Live. אפשר לעצור כל עדכון ולכבות אותם בתפריט השמע.',
   'During sharing, the paired Lab can play short voice updates, including through Live. Stop a clip or turn them off in the audio menu.')));
  if(status()){
   const note=make('p','deviceDevStatus',status());note.setAttribute('role','status');card.append(note)
  }
  if(!running()){
   for(const id of [...sources,'previews']){
    const option=make('button',null,label(id));option.dataset.source=id;
    option.setAttribute('role','checkbox');option.setAttribute('aria-checked',String(choices[id]));
    option.onclick=e=>{
     if(!local(e)||running())return;
     choices[id]=!choices[id];option.setAttribute('aria-checked',String(choices[id]));
     if(id==='previews'&&remembersPreviews){
      try{host.deviceDevSetPreviews(choices.previews)}
      catch{
       let note=card.querySelector('#deviceDevSaveError');
       if(!note){
        note=make('small','deviceDevSaveError',t('לא ניתן לשמור את הבחירה לפעם הבאה.','Couldn’t save this choice for next time.'));
        note.setAttribute('role','status');option.after(note)
       }
       return
      }
      card.querySelector('#deviceDevSaveError')?.remove()
     }
    };
    card.append(option);
    if(id==='media')card.append(make('small',null,continuous?t('שמע מאפליקציות אחרות מחייב אישור של Android בכל חיבור מחדש. אפשר לאשר מתפריט השמע.','Other apps’ audio needs fresh Android approval. Use the audio menu after reconnecting.'):t('כולל שמע מאפליקציות ש־Android מאפשרת לשתף, ללא שיחות טלפון או תוכן מוגן.','Includes permitted app playback. Phone calls and protected audio are excluded.')))
   }
   if(live)card.append(make('small',null,t('לאחר השיתוף אפשר להפעיל כאן את Live.','After sharing starts, return here to start Live.')));
   const start=make('button','deviceDevStart',t('התחלת שיתוף','Start sharing'));
   start.setAttribute('aria-describedby',info.id);start.onclick=e=>startSharing(e,choices);card.append(start)
  }else{
   if(live&&state==='active')title.after(live.card());
   const end=make('button','deviceDevEnd',t('עצירת השיתוף','Stop sharing'));
   end.onclick=e=>{if(local(e))stopSharing()};card.append(end)
  }
  showMode();
  if(old)old.replaceWith(card);else dev.after(card)
 }
 // Only the Releases panel is observed. Never traverse conversation mutations.
 new MutationObserver(()=>{
  sheetWatch?.disconnect();
  const sheet=chatInfo.querySelector('#releaseSheet');
  if(!sheet)return;
  sheetWatch=new MutationObserver(renderCard);
  sheetWatch.observe(sheet,{subtree:true,attributes:true,attributeFilter:['aria-checked']});
  renderCard()
 }).observe(chatInfo,{childList:true});
 // Pausing ends the transport. Only explicit Stop revokes auto-return. A page swap
 // within the same activity does not imply that the owner left Genie.
 // A real interaction always takes ownership of a remote preview. The
 // peer can close Jerry only through an explicit command after interaction has stopped.
 const input=e=>{
  if(!running()||!e.isTrusted)return;
  if(e.type==='pointerdown')held.add(e.pointerId);
  if(e.type==='pointerup'||e.type==='pointercancel')held.delete(e.pointerId);
  if(bar.contains(e.target))return;
  owner=returnFrom=null;quietUntil=performance.now()+400;
  if(expanded){expanded=false;renderBar()}
 };
 for(const name of ['pointerdown','pointerup','pointercancel','keydown','wheel'])
  document.addEventListener(name,input,{capture:true,passive:true});
 function exposed(el){
  if(!el||el.closest('[hidden],[inert]'))return false;
  const b=el.getBoundingClientRect();
  return b.width>0&&b.height>0&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
 }
 function measure(){
  const width=innerWidth,height=innerHeight;
  const out={screen:'other',phase:'idle',rect:null,width,height,actions:[],nodes:[]};
  if(state!=='active'||document.hidden||!document.hasFocus()||devicePage!=='ready'||!stage.matches('.in-chat')||
    stage.matches('[data-setup],[data-peer],[data-ringing],[data-call-strip],[data-wa-screen]')||
    glass.inert||call||voiceNote||!floatLayer.hidden||!by('gcLayer').hidden)return out;
  const focus=document.activeElement;
  const quiet=!held.size&&!expanded&&performance.now()>=quietUntil&&!stage.matches('[data-ime],[data-dock-ime]')&&
    !focus?.matches('input,textarea,select')&&!focus?.isContentEditable;
  const modal=document.querySelector('dialog[open]'),sheet=by('releaseSheet');
  const seen=new Set();
  function add(role,el){
   if(!el||out.nodes.length>=40||seen.has(el)||el.closest('[hidden],[inert]'))return;
   const r=el.getBoundingClientRect(),x=Math.max(0,Math.ceil(r.left)),y=Math.max(0,Math.ceil(r.top));
   const w=Math.min(width,Math.floor(r.right))-x,h=Math.min(height,Math.floor(r.bottom))-y;
   if(w<2||h<2)return;
   seen.add(el);out.nodes.push([role,x,y,w,h]);return [x,y,w,h]
  }
  // Hit-test a bounded number of viewport positions. Never enumerate off-
  // screen history, read names, text, custom IDs, labels or form values.
  function rows(role,selector){
   const step=Math.max(36,height/24);
   for(let y=step/2;y<height&&out.nodes.length<40;y+=step)
    for(const x of role==='row'?[.5]:[.24,.76])
     add(role,document.elementFromPoint(x*width,y)?.closest(selector))
  }
  if(modal){
   if(modal!==by('jerryLive')||document.querySelector('dialog[open]:not(#jerryLive)'))return out;
   out.screen='jerry';
   const phase=modal.dataset.phase;
   out.phase=modal.hasAttribute('data-setup')?'setup':['waiting','active','preview'].includes(phase)?phase:'idle';
   add('header',modal.querySelector('header'));
   const scene=by('jerryScene'),rect=add('media',scene);
   add('status',by('jerryLine'));add('panel',by('jerryBody'));
   for(const id of ['jerryClose','jerryMute','jerryEnd','jerryStart'])add('button',by(id));
   if(quiet&&jerry?.canClose())out.actions.push('jerry.close');
   // Layout mode allows only Jerry's art. Captions, account
   // controls, sharing toolbar and status live in separate grid tracks.
   if(!bulletin.isConnected&&rect&&['preview','active','waiting'].includes(out.phase)&&!expanded&&exposed(scene)&&
      modal.contains(scene)&&modal.contains(bar)&&!scene.contains(bar)&&
      (!window.visualViewport||visualViewport.scale===1)&&
      getComputedStyle(scene).backgroundColor==='rgb(5, 9, 16)'&&getComputedStyle(modal).opacity==='1'){
    const [x,y,w,h]=rect;
    // Inset past the rounded corners. Any overlapping surface vetoes pixels.
    if(w>48&&h>48&&[x+12,x+w/2,x+w-12].every(a=>[y+12,y+h/2,y+h-12].every(b=>
       scene.contains(document.elementFromPoint(a,b)))))out.rect=[x+12,y+12,w-24,h-24]
   }
   return out
  }
  if(!menu.hidden&&by('inboxMore')?.getAttribute('aria-expanded')==='true'&&!active){
   out.screen='menu';add('panel',menu);
   for(const entry of menu.querySelectorAll('button'))add('button',entry);
   if(quiet)out.actions.push('menu.close');
   return out
  }
  if(document.body.hasAttribute('data-web-modal')||!menu.hidden||!by('chatActions').hidden||mailPickers)return out;
  if(sheet&&!chatInfo.hidden&&chatInfo.contains(sheet)){
   out.screen='releases';add('header',sheet.querySelector('.infoBar'));add('list',sheet.querySelector('.infoBody'));
   for(const id of ['releaseBack','releaseDevelopment','releaseCheckNow','releaseInstall'])add('button',by(id));
   add('panel',by('deviceDevCard'));add('panel',sheet.querySelector('.releaseHero'));
   if(quiet&&exposed(by('releaseBack')))out.actions.push('releases.close');
   return out
  }
  if(!chatInfo.hidden||glass.dataset.page!=='chat'||glass.dataset.picking)return out;
  if(glass.classList.contains('thread')){
   add('header',glass.querySelector('.roomHead'));add('list',by('history'));add('input',by('composeArea'));
   rows('bubble','#history .bubble');return out
  }
  if(active||by('inbox').inert||mode!=='inbox'||search.value||document.activeElement===search)return out;
  out.screen='inbox';
  add('header',glass.querySelector('#inbox .titlebar'));add('input',search);add('list',by('contacts'));
  for(const id of ['jerryKey','inboxMore','compose','chatKinds'])add('button',by(id));
  rows('row','#chatRows > *');
  out.scrollMax=Math.max(0,box.scrollHeight-box.clientHeight);
  out.scrollY=Math.max(0,Math.min(out.scrollMax,Math.round(box.scrollTop)));
  out.filter=filter==='fav'?'favorites':['all','groups','unread'].includes(filter)?filter:'other';
  if(quiet&&!inbox.inert){
   if(exposed(by('inboxMore')))out.actions.push('menu.open');
   if(out.scrollY>0)out.actions.push('list.up','list.top');
   if(out.scrollY<out.scrollMax)out.actions.push('list.down','list.bottom');
   for(const b of inboxRail.querySelectorAll('[data-filter]')){
    if(!['all','unread','fav','groups'].includes(b.dataset.filter))continue;
    add('button',b);
    if(!b.disabled&&b.dataset.filter!==filter&&exposed(b))
     out.actions.push('filter.'+(b.dataset.filter==='fav'?'favorites':b.dataset.filter))
   }
  }
  if(quiet){
   if(jerry&&exposed(by('jerryKey')))out.actions.push('jerry.open');
   if(window.genieReleases?.current&&exposed(by('inboxMore')))out.actions.push('releases.open')
  }
  return out
 }
 // Same foreground and content exclusions as the shake report. Check again
 // on both sides of the native frame copy, even when navigation was local.
 function canFrame(){
  if(!windowMode||state!=='active'||bar.dataset.mode!=='window'||!bar.isConnected||
     document.hidden||!document.hasFocus()||devicePage!=='ready'||!stage.matches('.in-chat')||
     stage.matches('[data-setup],[data-peer],[data-ringing],[data-call-strip],[data-wa-screen]')||
     window.geniePrivacy?.incognito?.()!==false||window.waPlayback?.privateClip?.()||
     voiceNote||call||glass.inert||!floatLayer.hidden||!by('gcLayer').hidden)return false;
  if(document.querySelector('dialog[open]:not(#jerryLive),#jerryLive[open][data-setup]'))return false;
  if(!chatInfo.hidden&&!chatInfo.querySelector('#releaseSheet'))return false;
  if(document.querySelector('#jerryLive[open]')&&!['preview','active','waiting'].includes(by('jerryLive').dataset.phase))return false;
  if(chatInfo.hidden&&glass.dataset.page!=='chat')return false;
  return clearOfSensitiveFields()
 }
 function clearOfSensitiveFields(){
  for(const el of document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],input[autocomplete=current-password],input[autocomplete=new-password],[data-sensitive],[data-private]')){
   if(el.getClientRects().length)return false
  }
  return true
 }
 window.genieDeviceDevCanFrame=canFrame;
 window.genieDeviceDevInspect=()=>{
  const data=measure();
  if(canFrame())data.appFrame=true;
  if(observationUntil>performance.now()&&observationSafe())data.observationSafe=true;
  return JSON.stringify(data)
 };
 window.genieDeviceDevAct=action=>{
  if(!measure().actions.includes(action))return false;
  if(action==='menu.open'){by('inboxMore').click();return !menu.hidden}
  if(action==='menu.close'){hideMenu();return menu.hidden}
  if(action.startsWith('list.')){
   const step=Math.max(1,Math.floor(box.clientHeight*.75)),before=box.scrollTop;
   box.scrollTop=action==='list.top'?0:action==='list.bottom'?box.scrollHeight:
     before+(action==='list.up'?-step:step);
   return box.scrollTop!==before
  }
  if(action.startsWith('filter.')){
   const kind=action==='filter.favorites'?'fav':action.slice(7);
   const button=[...inboxRail.querySelectorAll('[data-filter]')].find(b=>b.dataset.filter===kind);
   if(!button||button.disabled||!exposed(button))return false;
   pickInboxFilter(button);return filter===kind
  }
  if(action==='jerry.open'&&jerry.open()){owner=by('jerryLive');return true}
  if(action==='releases.open'&&window.genieReleases.open()){owner=by('releaseSheet');return true}
  if(action==='jerry.close'||action==='releases.close'){
   owner=null;
   return action==='jerry.close'?jerry.closeVisible():window.genieReleases.back()
  }
  return false
 };
 return {bindJerry(api){jerry=api}}
})();
