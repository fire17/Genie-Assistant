// Presentation only. Android owns both ends of the voice session.
;(()=>{
 /*jerry-stage*/
 const native=window.GenieProviders;
 if(!inChatTask||typeof native?.jerryStartMode!=='function')return;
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
 button.setAttribute('data-web-gesture','');
 button.setAttribute('aria-description',t('ג׳רי החתול','Jerry the cat'));
 button.setAttribute('data-visual-description','Jerry the cat · ג׳רי החתול');
 button.type='button';button.id='jerryKey';button.innerHTML=cat;button.setAttribute('aria-haspopup','dialog');
 // Keep the original inbox geometry until the cat is revealed.
 const personal=!!native.jerryPersonalized?.(),setting='genie.jerry.visible.v1';
 let taps=0,lastTap=0,saved;
 try{saved=localStorage.getItem(setting)}catch{}
 function visible(on){
  if(on)by('magicButton').after(button);else button.remove();
  try{localStorage.setItem(setting,on?'1':'0')}catch{}
 }
 if(saved!=='0')by('magicButton').after(button);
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
 // A track, bridge or renderer can already be gone when Android closes
 // a modal. Teardown of one resource must never strand the rest of the call.
 const safely=action=>{try{action()}catch{}};
 function close(){
  const x=screen;
  if(!x)return;
  screen=null;clearTimeout(x.probe);
  finish();
  safely(()=>x.renderer?.close());
  if(x.pending)safely(()=>native.jerryCancelSetup());
  document.body.removeAttribute('data-web-modal');
  if(dialog.open)dialog.close();
  dialog.replaceChildren();
  if(button.isConnected&&!document.hidden)button.focus({preventScroll:true})
 }
 // A WebView or another overlay may dismiss the dialog without calling
 // our buttons. A queued close event from the old call must spare a new one.
 const dismissed=()=>{if(screen&&!dialog.open)close()};
 dialog.addEventListener('close',dismissed);
 new MutationObserver(dismissed).observe(dialog,{attributes:true,attributeFilter:['open']});
 dialog.oncancel=e=>{e.preventDefault();close()};
 window.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!dialog.open)return;
  e.preventDefault();e.stopImmediatePropagation();close()
 },true);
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
   // Existing paired QA timing vocabulary only. Never pass a provider
   // payload, room identifier, transcript, volume or audio to the link.
   if(reason&&reason!=='ended'&&reason!=='allow'){
    deviceStory('call_error');
    if(reason==='mic')deviceStory('mic');
    else if(reason==='timeout')deviceStory('timeout');
    else if(reason==='live-model')deviceStory('model');
    else if(reason==='offline'||reason==='live-link')deviceStory('connection');
    else if(reason==='signin'||reason==='account')deviceStory('auth')
   }
   deviceStory('call_end');
   clearTimeout(s.timeout);
   if(s.granted)safely(()=>native.jerryStop(s.key));
   safely(()=>screen?.renderer?.level(0));
  }
  if(!screen)return;
  const x=screen;
  x.sound.disabled=x.modelButton.disabled=true;show(x.options,false);show(x.worldmenu,false);x.world.setAttribute('aria-expanded','false');x.modelButton.setAttribute('aria-expanded','false');
  x.sound.removeAttribute('data-help');x.sound.setAttribute('aria-pressed','false');
  x.caption.textContent='';x.who.textContent='';x.version.textContent='';
  by('jerryLine').style.removeProperty('--power');delete dialog.dataset.phase;delete dialog.dataset.setup;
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
 // Only predefined visual cues in Jerry’s final reply can change this
 // call's backdrop. Never send the UI state or persist the words.
 const autoKey='genie.jerry.autoWorld.v1';
 const cues=[
  /חזרנו הביתה|\bwe(?:'|’)re back home\b/i,
  /עכשיו אנחנו בחלל|\bnow we(?:'|’)re in (?:outer )?space\b/i,
  /עברנו ליער|\bwe(?:'|’)ve moved to the forest\b/i,
  /עברנו לחוף|\bwe(?:'|’)ve moved to the beach\b/i,
  /יורד שלג|\bit(?:'|’)s snowing\b/i
 ];
 const modelKey='genie.jerry.model.v1',worldKey='genie.jerry.world.v1';
 function savedChoice(key,values){
  try{const saved=localStorage.getItem(key);if(values.includes(saved))return saved}catch{}
  return values[0]
 }
 const routeKey='genie.jerry.audio.v1';
 function soundState(s){
  const muted=!!s.hushed;
  screen.sound.setAttribute('aria-pressed',String(muted));
  screen.sound.setAttribute('aria-label',muted?t('הפעל שמע','Turn sound on'):t('השתק שמע','Mute sound'))
 }
 function enter(e){
  if(!e?.isTrusted||!button.isConnected||document.hidden)return;
  dismissed();
  if(screen)return;
  deviceStory('call_connect');
  if(onCall()||call||voiceNote){
   deviceStory('call_error');deviceStory('call_end');
   notice(voiceNote?t('יש לסיים את ההקלטה לפני שיחה עם ג׳רי','Finish recording before calling Jerry'):
    t('יש לסיים את השיחה הפעילה לפני שיחה עם ג׳רי','End the current call before calling Jerry'));
   return
  }
  try{openJerry()}catch{
   deviceStory('script_error');deviceStory('call_error');
   if(!session)deviceStory('call_end');
   close();
   notice(t('לא הצלחנו לפתוח את ג׳רי. נסו שוב','Couldn’t open Jerry. Try again.'))
  }
 }
 function openJerry(preview=false){
  dialog.dir=stage.dir;
  const portrait=personal?'https://appassets.androidplatform.net/art/jerry.png':assets.image;
  const models=['','gpt-live-1.1','gpt-live-1.2'];
  dialog.innerHTML='<section>'+
   '<header dir="ltr"><h2 id="jerryName">'+orbital+'JERRY</h2>'+
    '<button type="button" id="jerryModel" aria-expanded="false" aria-controls="jerryOptions">Codex'+caret+'</button>'+
    '<div><button id="jerrySound" aria-label="'+t('השתק שמע','Mute sound')+'">'+speakerIcon+'</button>'+
    '<button type="button" id="jerryClose" aria-label="'+t('סגירה','Close')+'">'+closeIcon+'</button></div></header>'+
   '<div id="jerryScene"><div id="jerryFace">'+(portrait?'<img alt="" src="'+portrait+'">':cat)+'</div>'+
    '<button id="jerryWorld" aria-controls="jerryWorldMenu" aria-expanded="false">'+paw+t('העולם של ג׳רי','Jerry’s world')+caret+'</button>'+
    '<div id="jerryWorldMenu" hidden><div id="jerryWorlds">'+scenes.map(names=>'<button>'+t(...names)+'</button>').join('')+'</div>'+
    '<button type="button" id="jerryAutoWorld" role="switch">'+t('נוף לפי השיחה','Follow the story')+'</button></div>'+
    '<aside id="jerryOptions" hidden><span>'+t('מודל לשיחה הבאה','Next call model')+'</span><div id="jerryChoices"></div><button type="button" id="jerryCallMode">'+t('מצב שיחה בפעם הבאה','Call mode next time')+'</button></aside></div>'+
   '<div id="jerryBody"><div id="jerryLine">'+wave+'<div id="jerryStatus" role="status"></div>'+wave+'</div>'+
   '<div id="jerryWords"><strong id="jerryWho"></strong><span id="jerryCaption" dir="auto"></span></div>'+
   '<progress hidden id="jerryProgress" max="100" aria-labelledby="jerryStatus"></progress>'+
   '<div id="jerryPicker" role="group" aria-label="'+t('מודל מבוקש','Requested model')+'">'+
   models.map((id,i)=>'<button type="button" dir="auto" data-model="'+id+'">'+[t('אוטומטי','Auto'),'Live 1.1','Live 1.2'][i]+'</button>').join('')+'</div>'+
   '<div id="jerryActions"><button id="jerrySetup" aria-describedby="jerryInfo"></button><button id="jerryCancel">'+t('ביטול','Cancel')+'</button><button id="jerryStart"></button><button id="jerryEnd"></button><div id="jerryVersion" dir="auto"></div><button id="jerryMute"></button></div>'+
   '<button hidden type="button" id="jerryCode">'+t('שימוש בקוד מכשיר','Use a device code')+'</button>'+
   '<p id="jerryInfo">'+t('שיחה קולית עם OpenAI דרך מינוי ChatGPT ב־Codex. ללא מצלמה או גישה לצ׳אטים.','Voice via Codex on your ChatGPT plan. No camera or chat access.')+'</p></div></section>';
  const x=screen={preview,model:savedChoice(modelKey,models)};
  for(const field of ['Status','Version','Picker','Caption','Who','Start','Mute','End','Setup','Cancel','Progress','Info','Code','Sound','Options','CallMode','Worlds','World','WorldMenu','AutoWorld','Model','Choices','Face'])x[field==='Model'?'modelButton':field.toLowerCase()]=by('jerry'+field);
  x.disclosure=x.info.textContent;
  const panel=(btn,el,open)=>{show(el,open);btn.setAttribute('aria-expanded',String(open))};
  const menus=()=>{panel(x.modelButton,x.options,false);panel(x.world,x.worldmenu,false)};
  x.world.onclick=()=>{const open=x.worldmenu.hidden;menus();panel(x.world,x.worldmenu,open)};
  x.modelButton.onclick=()=>{const open=x.options.hidden;menus();if(session)panel(x.modelButton,x.options,open)};
  x.face.addEventListener('pointerdown',menus);
  const auto=enabled=>x.autoworld.setAttribute('aria-checked',String(enabled));
  auto(savedChoice(autoKey,['1','0'])==='1');
  x.autoworld.onclick=()=>{
   const enabled=x.autoworld.getAttribute('aria-checked')!=='true';
   auto(enabled);try{localStorage.setItem(autoKey,enabled?'1':'0')}catch{}
  };
  const world=(idx,manual=true)=>{
   for(const [i,b] of [...x.worlds.children].entries())b.setAttribute('aria-pressed',String(i===idx));
   x.renderer?.world?.(idx);
   if(manual)menus()
  };
  x.follow=text=>{
   if(x.autoworld.getAttribute('aria-checked')!=='true'||!x.worldmenu.hidden)return;
   const phrase=text.normalize('NFD').replace(/[\u0591-\u05c7]/gu,'').replace(/\s+/g,' ');
   const idx=cues.findIndex(c=>c.test(phrase));
   if(idx>=0)world(idx,false)
  };
  for(const [i,b] of [...x.worlds.children].entries())b.onclick=()=>{
   world(i);try{localStorage.setItem(worldKey,String(i))}catch{}
  };
  const pick=(model,persist=true)=>{
   x.model=model;
   for(const b of [...x.picker.children,...x.choices.children])b.setAttribute('aria-pressed',String(b.dataset.model===model));
   if(persist)try{localStorage.setItem(modelKey,model)}catch{}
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
  pick(x.model,!preview);
  const route=on=>x.callmode.setAttribute('aria-pressed',String(on));
  route(savedChoice(routeKey,['media','call'])==='call');
  x.callmode.onclick=e=>{
   if(!e.isTrusted||!session||x.options.hidden)return;
   const on=x.callmode.getAttribute('aria-pressed')!=='true';
   route(on);
   try{localStorage.setItem(routeKey,on?'call':'media')}catch{}
  };
  x.sound.onclick=e=>{
   const s=session;if(!s||!e.isTrusted)return;
   s.hushed=!s.hushed;native.jerryHush(s.key,s.hushed);soundState(s);
   if(s.hushed)power(0)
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
   x.preview=false;
   if(x.tryAuto)x.picker.firstElementChild.click();
   deviceStory('call_connect');start()
  };
  x.end.onclick=close;
  x.mute.onclick=e=>{
   if(!e.isTrusted||!session?.started||!x.mute.isConnected)return;
   session.muted=!session.muted;native.jerryMute(session.key,session.muted);
   x.mute.textContent=session.muted?t('ביטול השתקה','Unmute'):t('השתקה','Mute');
   x.mute.setAttribute('aria-pressed',String(session.muted))
  };
  finish();dialog.showModal();
  // Native controls sit above the WebView, including its top layer.
  document.body.setAttribute('data-web-modal','');
  // The trusted tap on the home cat is the call gesture. Native still
  // checks account, foreground, billing, current calls and mic permission.
  if(preview){
   dialog.dataset.phase='preview';
   x.status.textContent=t('תצוגה שקטה · המיקרופון כבוי','Silent preview · Mic off')
  }else if(native.jerryHasMic())start();
  else{
   // A setup screen is not an active call. Permission and retry need a new tap.
   deviceStory('call_end');
   if(onboarding)check(x,false)
  }
  requestAnimationFrame(()=>{
   if(screen!==x)return;
   try{x.renderer=createJerryStage(x.face,portrait)}catch{}
   world(Number(savedChoice(worldKey,['0','1','2','3','4'])))
  })
 }
 button.onclick=enter;
 // Developer navigation renders the same stage without starting setup,
 // asking for permissions, or simulating a tap on the real call button.
 if(typeof deviceDevSurface!=='undefined')deviceDevSurface?.bindJerry({
  open(){
   if(screen||session||dialog.open||!button.isConnected||document.hidden||onCall()||call||voiceNote)return false;
   try{openJerry(true);return !!(screen?.preview&&dialog.open&&!session)}
   catch{close();return false}
  },
  dismiss(){
   // Automatic lease cleanup owns only a silent, untouched preview.
   if(!screen?.preview||session||!dialog.open)return false;
   close();return true
  },
  canClose(){
   return !!(screen&&dialog.open&&!screen.pending&&!screen.away&&!screen.phase&&
    !dialog.hasAttribute('data-setup')&&!document.hidden&&!voiceNote&&!call&&!onCall())
  },
  closeVisible(){
   if(!this.canClose())return false;
   // Same teardown as the local X. It stops only this call's key.
   close();return !dialog.open&&!screen&&!session
  }
 });
 function start(){
  if(session||!screen||screen.phase)return;
  screen.away=false;delete dialog.dataset.setup;
  if(call||voiceNote||onCall()||document.hidden)return finish('busy');
  const x=screen,s=session={key:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),model:x.model};
  x.sound.disabled=false;x.modelButton.disabled=false;soundState(s);
  x.caption.textContent=t('עוד רגע…','Just a moment…');
  show(x.picker,false);show(x.start,false);show(x.end,true);x.end.textContent=t('ביטול','Cancel');
  dialog.dataset.phase='waiting';x.status.textContent=t('מתחברים…','Connecting…');
  s.timeout=setTimeout(()=>{if(session===s)finish('timeout')},40000);
  if(!native.jerryHasMic()){
   // A grant may pause the Activity. The next call still needs a fresh tap.
   try{native.jerryRequestMic();finish('mic')}catch{finish('mic')}
   return
  }
  try{
   if(typeof stopNotePlayback==='function')stopNotePlayback();
   window.peerBubble?.pause?.();
   s.granted=true;
   native.jerryStartMode(s.key,s.model,x.callmode.getAttribute('aria-pressed')==='true')
  }catch{finish('live-device')}
 }
 function power(percent){
  const value=Math.min(100,Math.max(0,Number(percent)||0))/100;
  by('jerryLine').style.setProperty('--power',String(value));
  screen.renderer?.level(value)
 }
 window.genieJerryEvent=(key,kind,value)=>{
  const s=session,x=screen;
  if(!s||s.key!==key||!x)return;
  if(kind==='end')return finish(value||'ended');
  if(kind==='started'&&!s.started){
   if(document.hidden||onCall()||call||voiceNote)return finish('busy');
   s.started=true;clearTimeout(s.timeout);dialog.dataset.phase='active';deviceStory('call_listen');
   x.caption.textContent=t('אני מקשיב','I’m listening');x.status.textContent=t('בשיחה','Live');
   x.version.textContent=value||(s.model?t('התבקש ','Requested ')+s.model:t('בחירה אוטומטית','Automatic model'));
   x.end.textContent=t('ניתוק','End call');x.mute.textContent=t('השתקה','Mute');
   x.mute.setAttribute('aria-pressed','false');show(x.mute,true);return
  }
  if(!s.started)return;
  if(kind==='level'&&!s.hushed){
   if(+value>0&&!s.heard){s.heard=true;deviceStory('call_speak')}
   power(value)
  }else if(kind==='status'){
   if(value==='renewing'){s.final=true;s.heard=false;power(0)}
   x.status.textContent=({
    renewing:t('מחדשים חיבור…','Reconnecting…'),
    live:t('בשיחה','Live'),recovery:t('מנסה להשמיע שוב…','Retrying voice…'),
    muted:t('הגבירו את עוצמת השמע','Turn up the volume'),
    waiting:t('עדיין מחכים לתשובה','Still waiting for a reply'),
    silent:t('לא התקבל קול מג׳רי','No voice signal'),
    connection:t('מחדשים חיבור…','Reconnecting…')
   })[value]||t('בשיחה','Live')
  }else if(kind==='fault'&&['connection','configuration','unavailable','service','timeout','mic'].includes(value)){
   deviceStory('call_error');deviceStory(value);s.heard=false
  }else if(/^(assistant|user)(Delta|Done)$/.test(kind)){
   const user=kind.startsWith('user'),done=kind.endsWith('Done');
   if(!user&&done&&s.started)screen.follow(value);
   const text=((s.user===user&&!s.final&&!done?screen.caption.textContent:'')+value).slice(-320);
   screen.who.textContent=user?t('אני','You'):t('ג׳רי','Jerry');
   screen.caption.textContent=text.split(/\s+/).slice(-15).join(' ');screen.caption.parentElement.scrollTop=screen.caption.parentElement.scrollHeight;
   s.user=user;s.final=done
  }
 }
})();
