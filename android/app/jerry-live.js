// WebRTC owns the two audio streams. Only a single offer, its answer and
// captions cross the local bridge. Nothing is added to the message history.
;(()=>{
 /*jerry-stage*/
 const native=window.GenieProviders;
 if(!inChatTask||typeof native?.jerryStart!=='function')return;
 const onboarding=['jerrySetupStatus','jerryConnect','jerryCancelSetup'].every(k=>typeof native[k]==='function');
 const assets=/*local-cat*/{},t=(he,en)=>stage.dir==='rtl'?he:en;
 const cat='<svg aria-hidden="true" viewBox="0 0 64 64" fill="none">'+
  '<path fill="#ffb05f" d="M7 31C4 17 7 5 9 5Q16 6 24 15Q32 13 40 15Q48 6 55 5C57 5 60 17 57 31C67 51 48 59 32 59S-3 51 7 31Z"/>'+
  '<path fill="#cc683b" d="m11 12 8 7-8 6zm42 0-8 7 8 6zM21 16l5 9 1-11 5 12 5-12 1 11 5-9Q31 10 21 16Z"/>'+
  '<path fill="#ffefd5" d="M32 38C14 31 9 50 22 55Q32 61 42 55C55 50 50 31 32 38"/>'+
  '<g fill="#193f3c"><ellipse cx="20" cy="33" rx="4" ry="5"/><ellipse cx="44" cy="33" rx="4" ry="5"/></g>'+
  '<path stroke="#60382f" stroke-width="2.5" stroke-linecap="round" d="M24 46q4 6 8-1 4 7 8 1M32 45v-4M5 40l9 2M5 48l9-2M59 40l-9 2M59 48l-9-2"/>'+
  '<path fill="#b15442" d="M28 40q4-2 8 0l-4 4Z"/></svg>';
 const button=document.createElement('button');
 button.type='button';button.id='jerryKey';button.innerHTML=cat;button.setAttribute('aria-haspopup','dialog');
 // Keep the original inbox geometry until the cat is revealed.
 const personal=!!native.jerryPersonalized?.(),setting='genie.jerry.visible.v1';
 let taps=0,lastTap=0,saved;
 try{saved=localStorage.getItem(setting)}catch{}
 function visible(on){
  if(on)by('magicButton').after(button);else button.remove();
  try{localStorage.setItem(setting,on?'1':'0')}catch{}
 }
 if(saved==='1'||(saved==null&&(personal||assets.personal)))visible(true);
 by('boxTitle').addEventListener('click',e=>{
  if(!e.isTrusted||screen||!by('exitChat').hidden)return;
  const now=performance.now();
  taps=now-lastTap<750?taps+1:1;lastTap=now;
  if(taps===5){taps=0;visible(!button.isConnected)}
 });
 const label=()=>button.setAttribute('aria-label',t('שיחה חיה עם ג׳רי','Talk to Jerry'));
 label();new MutationObserver(label).observe(stage,{attributes:true,attributeFilter:['dir']});
 const dialog=document.createElement('dialog');
 dialog.id='jerryLive';dialog.setAttribute('aria-labelledby','jerryName');
 document.body.append(dialog);
 let session=null,screen=null;
 const back=window.deviceBack;
 window.deviceBack=()=>{if(!screen)return back();close();return true};
 const show=(el,on)=>{el.hidden=!on};
 function close(){
  if(!screen)return;
  const cancel=screen.pending;
  clearTimeout(screen.probe);
  finish();screen.renderer?.close();screen=null;dialog.close();dialog.replaceChildren();button.focus({preventScroll:true});
  if(cancel)native.jerryCancelSetup()
 }
 dialog.oncancel=e=>{e.preventDefault();close()};
 const onCall=()=>stage.hasAttribute('data-call-strip')||stage.getAttribute('data-wa-screen')==='calling';
 // The installer and sign-in browser pause the activity. Preserve only a
 // setup in progress. A live call or a microphone grant never survives pause.
 function interrupt(){
  if(!screen)return;
  if(!session&&!onCall()&&!call&&!voiceNote&&(screen.pending||screen.away)){
   screen.away=true;return
  }
  close()
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)interrupt();
  else if(screen)screen.away=false
 });
 window.addEventListener('pagehide',close);
 window.addEventListener('genieRecordingInterrupted',interrupt);
 new MutationObserver(()=>{if(screen&&onCall())close()}).observe(stage,{attributes:true,attributeFilter:['data-call-strip','data-wa-screen']});
 const release=stream=>stream?.getTracks().forEach(track=>track.stop());
 // Android owns installation, account approval and resumption. The page
 // receives only a phase and an optional download percentage.
 function setup(phase,percent=-1){
  const x=screen;
  if(!x||session)return;
  const messages={
   checking:t('בודקים את החיבור…','Checking connection…'),
   missing:t('חיבור ראשון ל־Codex','Set up Codex on this phone'),
   update:t('יש עדכון ל־Codex','Codex needs an update'),
   signin:t('כניסה עם חשבון ChatGPT','Use your ChatGPT plan'),
   downloading:t('מורידים את Codex…','Downloading Codex…'),
   permission:t('אישור התקנה ב־Android','Allow installation in Android'),
   installing:t('התקנת Codex','Installing Codex'),
   authorizing:t('השלמת הכניסה בדפדפן','Finish signing in in your browser'),
   busy:t('כבר יש משימה פעילה','Another task is in progress'),
   blocked:t('החיבור אינו זמין במכשיר הזה','Connection unavailable on this device'),
   offline:t('אין חיבור לרשת','You’re offline'),
   verification:t('אימות הרכיב נכשל','Couldn’t verify Codex'),
   preparation:t('ההכנה להתקנה נכשלה','Couldn’t prepare installation'),
   download:t('ההורדה לא הושלמה','Download interrupted'),
   storage:t('אין מספיק מקום בטלפון','Not enough storage on this phone'),
   unavailable:t('החיבור ל־Codex לא זמין כרגע','Codex is unavailable right now'),
   cancelled:t('החיבור בוטל','Setup cancelled'),
   failed:t('לא הצלחנו להתחבר','Couldn’t connect to Codex'),
   credits:t('יש לבדוק את יתרת הקרדיטים','Check your credit balance'),
   subscription:t('נדרש מינוי ChatGPT מתאים','Eligible ChatGPT plan required'),
   limit:t('הגעת למגבלת השימוש','Usage limit reached')
  };
  if(phase==='ready'){
   x.pending=false;x.phase='';
   clearTimeout(x.probe);
   finish();dialog.dataset.setup='ready';
   x.status.textContent=t('מחובר ל־Codex','Connected to Codex');
   return
  }
  if(!Object.hasOwn(messages,phase))phase='failed';
  const working=['downloading','permission','installing','authorizing'].includes(phase);
  const loading=working||phase==='checking';
  x.pending=working||phase==='checking'&&!!x.pending;
  x.phase=phase;dialog.dataset.setup=phase;
  show(x.picker,false);show(x.start,false);show(x.setup,!loading);show(x.cancel,x.pending);
  show(x.code,!loading&&onboarding&&typeof native.jerryDeviceCode==='function'&&
   ['signin','missing','update','cancelled','failed','unavailable'].includes(phase));
  show(x.progress,loading);
  const known=phase==='downloading'&&Number.isInteger(percent)&&percent>=0&&percent<=100;
  if(known)x.progress.value=percent;
  else x.progress.removeAttribute('value');
  x.version.textContent=known?percent+'%':'';
  if(x.status.textContent!==messages[phase])x.status.textContent=messages[phase];
  x.setup.textContent=phase==='missing'||phase==='signin'?t('כניסה ל־Codex','Sign in to Codex'):
   phase==='update'?t('המשך עם Codex','Continue with Codex'):t('ניסיון נוסף','Try again');
  x.info.textContent=({
   missing:t('הורדה חד־פעמית של כ־96 מ״ב. אחרי אישור ההתקנה ב־Android נמשיך לכניסה עם חשבון ChatGPT.',
    'One download of about 96 MB. Approve the Android installation, then sign in with ChatGPT.'),
   update:t('העדכון דורש הורדה של כ־96 מ״ב ואישור התקנה ב־Android.','The update downloads about 96 MB. Android will ask you to approve installation.'),
   downloading:t('בסיום ההורדה תתבקשו לאשר התקנה ב־Android.','Android will ask you to approve the installation.'),
   permission:t('אשרו התקנה ממקור זה וחזרו לג׳רי.','Allow installs from this source, then return to Jerry.'),
   installing:t('אשרו את ההתקנה במסך של Android וחזרו לג׳רי.','Confirm installation in Android, then return to Jerry.'),
   authorizing:t('אחרי האישור ב־OpenAI חזרו לג׳רי. המיקרופון יישאר כבוי.','Return to Jerry after approval at OpenAI. Your microphone stays off.'),
   verification:t('ההתקנה נעצרה. נסו להוריד מחדש.','Installation stopped. Try downloading again.'),
   preparation:t('נסו שוב כדי לבדוק את הקובץ בטלפון.','Try again to check the file on this phone.'),
   download:t('בדקו את החיבור ואת המקום הפנוי ונסו שוב.','Check your connection and free space, then retry.'),
   storage:t('פנו מקום בטלפון ונסו שוב.','Free up space on this phone, then try again.'),
   offline:t('בדקו את החיבור לאינטרנט ונסו שוב.','Check your internet connection and try again.'),
   busy:t('נסו שוב כשהמשימה תסתיים.','Try again when the task finishes.'),
   credits:t('החיבור דורש יתרה של אפס קרדיטים נוספים ורכישה אוטומטית כבויה.','Codex needs zero extra credits and automatic credit purchases turned off.'),
   subscription:t('יש להיכנס עם מינוי אישי Plus או Pro.','Sign in with a personal Plus or Pro plan.'),
   limit:t('אפשר לנסות שוב אחרי איפוס המגבלה.','Try again when your limit resets.')
  })[phase]||x.disclosure
 }
 window.genieJerrySetup=(phase,percent)=>{
  if(!onboarding||!screen?.phase||session)return;
  if(onCall()||call||voiceNote)return close();
  clearTimeout(screen.probe);
  if(!document.hidden)screen.away=false;
  setup(phase,percent)
 };
 function check(x,connect,device=false){
  x.pending=connect;
  setup('checking');
  // Pause can race the bridge before Android accepts a tap. Watch only
  // for the first reply. Native setup owns the download and login timeout.
  x.probe=setTimeout(()=>{
   if(screen!==x||x.phase!=='checking')return;
   if(x.pending)native.jerryCancelSetup();
   setup('unavailable')
  },15000);
  try{if(device)native.jerryDeviceCode();else if(connect)native.jerryConnect();else native.jerrySetupStatus()}
  catch{setup('failed')}
 }
 function finish(reason=''){
  const s=session;session=null;
  if(s){
   clearTimeout(s.timeout);clearTimeout(s.disconnect);clearTimeout(s.ice);s.resolveIce?.();
   releaseOutput(s);
   if(s.granted)native.jerryStop(s.key);
   release(s.mic);s.pc?.close();s.context?.close().catch(()=>{});
   screen?.renderer?.level(0);
  }
  if(!screen)return;
  const x=screen;
  x.sound.disabled=x.modelButton.disabled=true;show(x.options,false);show(x.worlds,false);
  x.sound.removeAttribute('data-help');x.sound.setAttribute('aria-pressed','false');
  x.caption.textContent='';x.who.textContent='';x.version.textContent='';
  dialog.style.removeProperty('--power');delete dialog.dataset.phase;delete dialog.dataset.setup;
  show(x.progress,false);show(x.code,false);show(x.cancel,false);x.info.textContent=x.disclosure;
  show(x.picker,true);show(x.start,true);show(x.end,false);show(x.mute,false);
  show(x.setup,['missing','signin','update','account'].includes(reason));
  x.status.textContent=({
   busy:t('כבר יש שיחה או משימה פעילה','Another call or task is active'),
   mic:t('כדי לדבר יש לאפשר גישה למיקרופון','Allow microphone access to talk'),
   allow:t('המיקרופון מוכן. אפשר להתחיל','Microphone ready. Tap to start'),
   missing:t('צריך להתקין את Codex בטלפון','Install Codex on this phone'),
   update:t('דרוש עדכון ל־Codex','Update Codex to continue'),
   signin:t('יש להתחבר ל־Codex בטלפון','Sign in to Codex on this phone'),
   account:t('החשבון השתנה. יש להתחבר שוב','Account changed. Reconnect to Codex'),
   blocked:t('החיבור אינו זמין כרגע','This connection is unavailable'),
   limit:t('הגעת למגבלת השימוש','Usage limit reached'),
   'live-model':t('המודל שבחרת לא זמין','Selected model unavailable'),
   'live-link':t('חיבור הקול ל־Codex נותק','Codex voice connection lost'),
   'live-start':t('Codex דחה את פתיחת השיחה','Codex declined the call request'),
   'live-session':t('Codex לא הצליח לפתוח שיחה','Codex couldn’t open a voice session'),
   'live-version':t('גרסת הקול אינה תואמת','Incompatible Codex voice version'),
   'live-sdp':t('חיבור השמע לא הושלם','Couldn’t negotiate audio'),
   'live-closed':t('השיחה נסגרה בזמן החיבור','Call closed while connecting'),
   'live-browser':t('דרוש עדכון ל־Android WebView','Update Android WebView for voice'),
   'live-device':t('לא ניתן להפעיל שמע במכשיר','Couldn’t start device audio'),
   'live-event':t('שירות הקול החזיר שגיאה','Voice service returned an error'),
   offline:t('חיבור השמע נכשל','Voice connection failed'),
   unsupported:t('חיבור הקול נדחה','Voice connection declined'),
   timeout:t('החיבור ארך זמן רב מדי','Connection timed out'),
   ended:t('השיחה הסתיימה','Call ended'),
   sound:t('השמע לא זמין כרגע','Audio playback unavailable'),
   '':t('מוכן לשיחה','Ready to talk')
  })[reason]||t('לא ניתן להתחבר כרגע','Could not connect right now');
  if(!x.setup.hidden)show(x.start,false);
  x.start.textContent=native.jerryHasMic()?t('שיחה חיה','Start live call'):t('לאפשר מיקרופון','Allow microphone');
  x.tryAuto=!!x.model&&reason==='live-model';
  if(x.tryAuto)x.start.textContent=t('ניסיון בבחירה אוטומטית','Try Auto');
  x.setup.textContent=reason==='update'?t('עדכון Codex','Update Codex'):t('חיבור Codex','Connect Codex');
  if(onboarding&&!x.setup.hidden)setup(reason==='account'?'signin':reason)
 }
 const speakerIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path class="open" d="M15.5 8q4 4 0 8m3-11q7 7 0 14"/><path class="shut" d="M16 9l6 6m0-6l-6 6"/></svg>';
 const closeIcon='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5l14 14M5 19L19 5"/></svg>';
 const caret='<svg aria-hidden="true" viewBox="0 0 14 14"><path d="m3 5 4 4 4-4"/></svg>';
 const paw='<svg viewBox="0 0 22 22" aria-hidden="true" fill="currentColor"><ellipse cx="8" cy="5" rx="2.4" ry="3.6"/><ellipse cx="14.4" cy="5" rx="2.4" ry="3.6"/><ellipse cx="3.1" cy="10" rx="2.1" ry="3.2" transform="rotate(-20 3.1 10)"/><ellipse cx="19" cy="10" rx="2.1" ry="3.2" transform="rotate(20 19 10)"/><path d="M5 14C9 8 13 8 17 14Q21 20 15 20Q11 18 7 20Q1 20 5 14"/></svg>';
 const orbital='<svg aria-hidden="true" viewBox="0 0 32 30"><circle cx="16" cy="15" r="10"/><ellipse cx="16" cy="15" rx="16" ry="4" transform="rotate(-33 16 15)"/><circle fill="#ffca88" stroke="none" cx="26" cy="7" r="2.7"/></svg>';
 const wave='<span class="jerrySignal" aria-hidden="true">'+Array.from({length:11},(_,i)=>'<i style="--a:'+(0.22+i*.078)+';--i:'+i+'"></i>').join('')+'</span>';
 const scenes=[['שדה אור','Light field'],['חלל','Space'],['יער','Forest'],['חוף','Beach'],['שלג','Snow']];
 const modelKey='genie.jerry.model.v1',worldKey='genie.jerry.world.v1';
 function savedChoice(key,values){
  try{const saved=localStorage.getItem(key);if(values.includes(saved))return saved}catch{}
  return values[0]
 }
 function soundState(s){
  if(session!==s)return;
  const muted=!!s.hushed;
  if(!s.needsPlayback)delete screen.sound.dataset.help;
  if(s.gain)s.gain.gain.value=muted||s.direct?0:1;
  if(s.audio)s.audio.muted=muted||!s.direct;
  screen.sound.setAttribute('aria-pressed',String(muted));
  screen.sound.setAttribute('aria-label',muted?t('הפעל שמע','Turn sound on'):t('השתק שמע','Mute sound'))
 }
 function enter(e){
  if(screen||!e?.isTrusted||!button.isConnected||document.hidden||onCall()||call||voiceNote)return;
  dialog.dir=stage.dir;
  const portrait=personal?'https://appassets.androidplatform.net/art/jerry.png':assets.image;
  const models=['','gpt-live-1.1','gpt-live-1.2'];
  dialog.innerHTML='<section>'+
   '<header dir="ltr"><h2 id="jerryName">'+orbital+'JERRY</h2>'+
    '<button type="button" id="jerryModel" aria-expanded="false" aria-controls="jerryOptions">Codex'+caret+'</button>'+
    '<div><button id="jerrySound" aria-label="'+t('השתק שמע','Mute sound')+'">'+speakerIcon+'</button>'+
    '<button type="button" id="jerryClose" aria-label="'+t('סגירה','Close')+'">'+closeIcon+'</button></div></header>'+
   '<div id="jerryScene"><div id="jerryFace">'+(portrait?'<img alt="" src="'+portrait+'">':cat)+'</div>'+
    '<button id="jerryWorld" aria-controls="jerryWorlds" aria-expanded="false">'+paw+t('העולם של ג׳רי','Jerry’s world')+caret+'</button>'+
    '<div id="jerryWorlds" hidden>'+scenes.map(names=>'<button>'+t(...names)+'</button>').join('')+'</div>'+
    '<aside id="jerryOptions" hidden><span>'+t('מודל לשיחה הבאה','Next call model')+'</span><div id="jerryChoices"></div></aside></div>'+
   '<div id="jerryBody"><div id="jerryLine">'+wave+'<div id="jerryStatus" role="status"></div>'+wave+'</div>'+
   '<div id="jerryWords"><strong id="jerryWho"></strong><span id="jerryCaption" dir="auto"></span></div>'+
   '<progress hidden id="jerryProgress" max="100" aria-labelledby="jerryStatus"></progress>'+
   '<div id="jerryPicker" role="group" aria-label="'+t('מודל מבוקש','Requested model')+'">'+
   models.map((id,i)=>'<button type="button" dir="auto" data-model="'+id+'">'+[t('אוטומטי','Auto'),'Live 1.1','Live 1.2'][i]+'</button>').join('')+'</div>'+
   '<div id="jerryActions"><button id="jerrySetup" aria-describedby="jerryInfo"></button><button id="jerryCancel">'+t('ביטול','Cancel')+'</button><button id="jerryStart"></button><button id="jerryEnd"></button><div id="jerryVersion" dir="auto"></div><button id="jerryMute"></button></div>'+
   '<button hidden type="button" id="jerryCode">'+t('שימוש בקוד מכשיר','Use a device code')+'</button>'+
   '<p id="jerryInfo">'+t('שיחה קולית עם OpenAI דרך מינוי ChatGPT ב־Codex. ללא מצלמה או גישה לצ׳אטים.','Voice via Codex on your ChatGPT plan. No camera or chat access.')+'</p></div></section>';
  const x=screen={model:savedChoice(modelKey,models)};
  for(const field of ['Status','Version','Picker','Caption','Who','Start','Mute','End','Setup','Cancel','Progress','Info','Code','Sound','Options','Worlds','World','Model','Choices','Face'])x[field==='Model'?'modelButton':field.toLowerCase()]=by('jerry'+field);
  x.disclosure=x.info.textContent;
  const panel=(btn,el,open)=>{show(el,open);btn.setAttribute('aria-expanded',String(open))};
  const menus=()=>{panel(x.modelButton,x.options,false);panel(x.world,x.worlds,false)};
  x.world.onclick=()=>{const open=x.worlds.hidden;menus();panel(x.world,x.worlds,open)};
  x.modelButton.onclick=()=>{const open=x.options.hidden;menus();if(session)panel(x.modelButton,x.options,open)};
  x.face.addEventListener('pointerdown',menus);
  const world=idx=>{
   for(const [i,b] of [...x.worlds.children].entries())b.setAttribute('aria-pressed',String(i===idx));
   x.renderer?.world?.(idx);menus()
  };
  for(const [i,b] of [...x.worlds.children].entries())b.onclick=()=>{
   world(i);try{localStorage.setItem(worldKey,String(i))}catch{}
  };
  const pick=model=>{
   x.model=model;
   for(const b of [...x.picker.children,...x.choices.children])b.setAttribute('aria-pressed',String(b.dataset.model===model));
   try{localStorage.setItem(modelKey,model)}catch{}
  };
  for(const b of x.picker.children){
   const choice=b.cloneNode(true);x.choices.append(choice);
   choice.onclick=()=>{pick(choice.dataset.model);menus()};
   b.onclick=()=>{
    if(session||x.picker.hidden)return;
    pick(b.dataset.model);
    if(x.tryAuto){
     x.tryAuto=false;
     x.start.textContent=native.jerryHasMic()?t('חיבור מחדש','Reconnect'):t('לאפשר מיקרופון','Allow microphone')
    }
    x.status.textContent=x.model?t('בכפוף לזמינות בחשבון','Subject to account availability'):t('בחירת המודל של Codex','Codex chooses the model')
   }
  }
  pick(x.model);
  x.sound.onclick=e=>{
   const s=session;if(!s||!e.isTrusted)return;
   if(s.needsPlayback){
    s.needsPlayback=false;s.hushed=false;
    s.context?.resume().catch(()=>{});
    if(s.audio){s.direct=true;soundState(s);s.audio.play().catch(()=>{if(session===s)finish('sound')})}
    x.status.textContent=t('בשיחה','Live')
   }else s.hushed=!s.hushed;
   soundState(s)
  };
  by('jerryClose').onclick=close;
  x.cancel.onclick=()=>{if(x.pending)close()};
  x.code.onclick=e=>{
   if(!e.isTrusted||!x.code.isConnected||x.code.hidden||session||document.hidden||onCall()||call||voiceNote)return;
   check(x,true,true)
  };
  x.setup.onclick=e=>{
   if(!e.isTrusted||!x.setup.isConnected||x.setup.hidden||session||document.hidden||onCall()||call||voiceNote)return;
   if(onboarding)return check(x,true);
   close();native.request(2147483646,JSON.stringify({op:'manage',provider:'codex'}))
  };
  x.start.onclick=e=>{
   if(!e.isTrusted||!x.start.isConnected||x.start.hidden)return;
   if(x.tryAuto)x.picker.firstElementChild.click();
   start()
  };
  x.end.onclick=close;
  x.mute.onclick=e=>{
   if(!e.isTrusted||!session?.started||!x.mute.isConnected)return;
   const track=session?.mic?.getAudioTracks()[0];if(!track)return;
   track.enabled=!track.enabled;
   x.mute.textContent=track.enabled?t('השתקה','Mute'):t('ביטול השתקה','Unmute');
   x.mute.setAttribute('aria-pressed',String(!track.enabled))
  };
  finish();dialog.showModal();
  // The trusted tap on the home cat is the call gesture. Native still
  // checks account, foreground, billing, current calls and mic permission.
  if(native.jerryHasMic())start();
  else if(onboarding)check(x,false);
  requestAnimationFrame(()=>{
   if(screen!==x)return;
   try{x.renderer=createJerryStage(x.face,portrait)}catch{}
   world(Number(savedChoice(worldKey,['0','1','2','3','4'])))
  })
 }
 button.onclick=enter;
 function start(){
  if(session||!screen||screen.phase)return;
  screen.away=false;delete dialog.dataset.setup;
  if(call||voiceNote||onCall()||document.hidden)return finish('busy');
  if(!window.RTCPeerConnection||!navigator.mediaDevices?.getUserMedia)return finish('live-browser');
  const x=screen,s=session={key:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),model:x.model};
  x.sound.disabled=false;x.modelButton.disabled=false;soundState(s);
  x.caption.textContent=t('עוד רגע…','Just a moment…');
  show(x.picker,false);show(x.start,false);show(x.end,true);x.end.textContent=t('ביטול','Cancel');
  dialog.dataset.phase='waiting';x.status.textContent=t('מתחברים…','Connecting…');
  s.timeout=setTimeout(()=>{if(session===s)finish('timeout')},40000);
  if(!native.jerryHasMic()){
   // A system permission prompt can pause the Activity. Never auto-start on return.
   navigator.mediaDevices.getUserMedia({audio:true,video:false}).then(m=>{release(m);if(session===s)finish('allow')},
    ()=>{if(session===s)finish('mic')});return
  }
  try{
   if(typeof stopNotePlayback==='function')stopNotePlayback();
   window.peerBubble?.pause?.();
   s.context=new AudioContext();s.context.resume().catch(()=>{if(session===s)finish('sound')});
   s.granted=true;native.jerryStart(s.key,s.model)
  }catch{finish('live-device')}
 }
 function releaseOutput(s){
  clearTimeout(s.watchSound);cancelAnimationFrame(s.raf);
  if(s.remote)s.remote.getAudioTracks()[0].onunmute=null;
  if(s.audio){s.audio.muted=true;s.audio.pause();s.audio.srcObject=null;s.audio.remove();s.audio=null}
  for(const node of [s.source,s.meter,s.gain])if(node)node.disconnect();
  s.remote=null;s.source=s.meter=s.gain=null
 }
 function meter(s,stream){
  // Chromium needs a playing element to pull remote WebRTC frames. Keep it
  // muted. The Web Audio destination is the single audible output.
  releaseOutput(s);
  s.remote=stream;
  const sound=s.audio=document.createElement('audio');
  sound.hidden=true;sound.muted=true;sound.autoplay=true;sound.setAttribute('playsinline','');
  dialog.append(sound);sound.srcObject=stream;
  const context=s.context,source=s.source=context.createMediaStreamSource(stream);
  const meter=s.meter=context.createAnalyser(),gain=s.gain=context.createGain();
  meter.fftSize=1024;soundState(s);
  source.connect(meter);meter.connect(gain);gain.connect(context.destination);
  const resume=()=>{
   if(s!==session||s.audio!==sound)return;
   Promise.all([context.resume(),sound.paused?sound.play():undefined]).catch(()=>{
    if(s===session&&s.audio===sound)helpPlayback(s)
   })
  };
  stream.getAudioTracks()[0].onunmute=resume;
  resume();
  const data=new Uint8Array(meter.fftSize);
  let last=0;
  function frame(now){
   if(s!==session||s.audio!==sound)return;
   if(now-last>=32){
    last=now;meter.getByteTimeDomainData(data);
    let sum=0;for(const b of data)sum+=(b-128)*(b-128);
    const rms=Math.sqrt(sum/data.length)/128;
    if(rms>.006){
     s.heard=now;
     if(s.needsPlayback&&context.state==='running'&&!s.direct){
      s.needsPlayback=false;screen.status.textContent=t('בשיחה','Live');soundState(s)
     }
    }
    const power=Math.min(1,rms*6);
    dialog.style.setProperty('--power',power.toFixed(2));
    screen.renderer?.level(power,data,context.sampleRate)
   }
   s.raf=requestAnimationFrame(frame)
  }
  s.raf=requestAnimationFrame(frame)
 }
 function helpPlayback(s){
  if(session!==s||s.hushed||s.direct)return;
  s.needsPlayback=true;
  screen.status.textContent=t('לשמיעה, לחצו על הרמקול','Tap the speaker for sound');
  screen.sound.setAttribute('aria-label',t('הפעל שמע','Enable audio'));
  screen.sound.dataset.help='true'
 }
 async function negotiate(s){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,sampleRate:48000,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
  if(session!==s){release(stream);return}
  s.mic=stream;
  const pc=s.pc=new RTCPeerConnection({iceServers:[]}),events=pc.createDataChannel('oai-events');
  const track=stream.getAudioTracks()[0];
  track.onended=()=>{if(session===s)finish('mic')};
  // Negotiation may connect before the server confirms the session.
  track.enabled=false;
  pc.addTrack(track,stream);
  pc.ontrack=e=>{
   if(s!==session||e.track.kind!=='audio'||e.track===s.remote?.getAudioTracks()[0])return;
   try{meter(s,new MediaStream([e.track]))}catch{finish('sound')}
  };
  pc.onconnectionstatechange=()=>{
   if(s!==session)return;
   clearTimeout(s.disconnect);
   if(['closed','failed'].includes(pc.connectionState))finish('offline');
   else if(pc.connectionState==='disconnected')s.disconnect=setTimeout(()=>{if(session===s)finish('offline')},6000)
  };
  events.onclose=()=>{if(s===session)finish('ended')};
  events.onmessage=e=>{
   if(s!==session||typeof e.data!=='string'||e.data.length>65536)return;
   let msg;try{msg=JSON.parse(e.data)}catch{return}
   if(msg?.type==='error'){
    const code=msg.error?.code;
    return finish(code==='rate_limit_exceeded'?'limit':
     ['model_not_found','invalid_model','unsupported_model'].includes(code)?'live-model':'live-event')
   }
   if(msg?.type!=='session.started'&&msg?.type!=='session.updated')return;
   const reported=msg.session?.model||msg.model;
   const family=typeof reported==='string'&&/^(gpt-live-1\.[12])(?:-codex)?(?:-\d{4}-\d\d-\d\d)?$/.exec(reported);
   if(s.model&&reported&&(!family||family[1]!==s.model))return finish('live-model');
   if(family)s.confirmed=reported;
   // A model update can refine the label. It must never grant or restore the mic.
   if(s.started){if(s.confirmed)screen.version.textContent=s.confirmed;return}
   if(msg.type!=='session.started')return;
   if(document.hidden||onCall()||call||voiceNote)return finish('busy');
   s.started=true;track.enabled=true;clearTimeout(s.timeout);dialog.dataset.phase='active';
   screen.status.textContent=s.needsPlayback?t('לשמיעה, לחצו על הרמקול','Tap the speaker for sound'):t('בשיחה','Live');
   screen.caption.textContent=t('אני מקשיב','I’m listening');
   screen.version.textContent=s.confirmed||(s.model?t('התבקש ','Requested ')+s.model:t('בחירה אוטומטית','Automatic model'));
   screen.end.textContent=t('ניתוק','End call');screen.mute.textContent=t('השתקה','Mute');
   screen.mute.setAttribute('aria-pressed','false');show(screen.mute,true)
  };
  await pc.setLocalDescription(await pc.createOffer());
  if(s!==session)return;
  if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{
   s.resolveIce=resolve;s.ice=setTimeout(resolve,3500);
   pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')resolve()}
  });
  clearTimeout(s.ice);
  if(s===session)native.jerryOffer(s.key,pc.localDescription.sdp,assets.profile||'')
 }
 window.genieJerryEvent=(key,kind,value)=>{
  const s=session;
  if(!s||s.key!==key)return;
  if(kind==='end')return finish(value||'ended');
  if(kind==='ready'&&!s.ready){
   s.ready=true;
   negotiate(s).catch(e=>{if(session===s)finish(e.name==='NotAllowedError'||!s.mic?'mic':'offline')})
  }else if(kind==='answer'&&s.pc&&!s.answered){
   s.answered=true;s.pc.setRemoteDescription({type:'answer',sdp:value}).catch(()=>{if(session===s)finish('live-sdp')})
  }else if(/^(assistant|user)(Delta|Done)$/.test(kind)){
   const user=kind.startsWith('user'),done=kind.endsWith('Done');
   if(!user&&value&&s.started&&!s.watchSound&&!s.direct){
    const now=performance.now();
    s.watchSound=setTimeout(()=>{
     s.watchSound=0;
     if(session===s&&s.started&&!s.hushed&&(!s.heard||s.heard<now-2500))helpPlayback(s)
    },1800)
   }
   const text=((s.user===user&&!s.final&&!done?screen.caption.textContent:'')+value).slice(-320);
   screen.who.textContent=user?t('אני','You'):t('ג׳רי','Jerry');
   screen.caption.textContent=text.split(/\s+/).slice(-15).join(' ');screen.caption.parentElement.scrollTop=screen.caption.parentElement.scrollHeight;
   s.user=user;s.final=done
  }
 }
})();
