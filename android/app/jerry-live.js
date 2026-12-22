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
 button.setAttribute('data-web-gesture','');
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
 const release=stream=>stream?.getTracks().forEach(track=>safely(()=>track.stop()));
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
   }else if(s.silentFault&&!s.announcedFault&&!s.reportedVoice&&!s.hushed){
    // A reply with no detected voice. Report at hangup only, so a late
    // frame or working fallback can clear the condition.
    deviceStory('call_error');deviceStory(s.silentFault)
   }
   deviceStory('call_end');
   clearTimeout(s.timeout);clearTimeout(s.disconnect);clearTimeout(s.ice);s.resolveIce?.();
   // Stop capture and signal the native owner before touching remote media.
   safely(()=>release(s.mic));
   if(s.granted)safely(()=>native.jerryStop(s.key));
   safely(()=>releaseOutput(s));
   safely(()=>s.pc?.close());
   safely(()=>s.context?.close().catch(()=>{}));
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
 function soundState(s){
  if(session!==s)return;
  const x=screen,muted=!!s.hushed;
  if(!s.needsPlayback)delete x.sound.dataset.help;
  // Always silence the old sink before any other sink can be heard.
  if(s.audio&&(muted||s.route!=='direct'))s.audio.muted=true;
  if(s.gain)s.gain.gain.value=muted||s.route!=='graph'?0:1;
  if(muted||s.route!=='phone'||s.pcmOrigin)stopDecoder(s);
  else if(s.receivedTrack&&!s.decoder&&!s.decoderFailed)startDecoder(s);
  if(s.feeding&&(muted||s.route!=='phone')){
   s.feeding=false;native.jerrySilence(s.key)
  }
  if(s.audio&&!muted&&s.route==='direct')s.audio.muted=false;
  x.sound.setAttribute('aria-pressed',String(muted));
  x.sound.setAttribute('aria-label',muted?t('הפעל שמע','Turn sound on'):t('השתק שמע','Mute sound'));
  x.output.disabled=!s.gain;
  const name=s.route==='phone'?'Android':s.route==='graph'?'Web Audio':t('ישיר','Direct');
  x.output.textContent=t('החלפת שמע · ','Switch audio · ')+name
 }
 function selectOutput(s,route){
  if(session!==s||document.hidden)return;
  if(s.pcmOrigin){
   s.route=route==='phone'&&s.pump?'phone':'graph';
   s.needsPlayback=false;soundState(s);s.context.resume().catch(()=>helpPlayback(s));return
  }
  if(!s.audio)return;
  const audio=s.audio,id=s.attempt=(s.attempt||0)+1;
  s.route=route;s.needsPlayback=false;s.manualAt=performance.now();
  soundState(s);
  if(s.started)screen.status.textContent=t('בשיחה','Live');
  s.context?.resume().catch(()=>{});
  audio.play().catch(()=>{
   if(session!==s||s.audio!==audio||s.attempt!==id||s.hushed)return;
   // A rejected unmuted play can still pull audio through a muted element.
   if(route==='direct'&&s.gain)return selectOutput(s,'graph');
   helpPlayback(s)
  })
 }
 function nextOutput(s){
  cancelRecovery(s);s.pickedOutput=true;
  if(s.pcmOrigin)return selectOutput(s,s.route==='graph'?'phone':'graph');
  selectOutput(s,s.route==='phone'?'direct':s.route==='direct'&&s.gain?'graph':s.pump?'phone':'direct')
 }
 // Pull decoded samples from the receiver itself when supported. On some
 // WebViews a suspended Web Audio graph can be flat despite incoming Opus.
 // Only one path may feed Android at a time. Never retain a frame on mute.
 function stopDecoder(s){
  const reader=s.decoder;
  s.decoder=null;s.decodedAt=0;s.decodedLevel=0;
  if(reader)safely(()=>reader.cancel().catch(()=>{}))
 }
 function startDecoder(s){
  if(typeof native.jerryPcm!=='function'||typeof MediaStreamTrackProcessor!=='function')return;
  let reader;
  try{
   reader=new MediaStreamTrackProcessor({track:s.receivedTrack,maxBufferSize:3}).readable.getReader()
  }catch{s.decoderFailed=true;return}
  s.decoder=reader;s.decoderSince=s.decoderSignalAt=performance.now();s.graphSignal=0;
  const samples=new Float32Array(2048),bytes=new Uint8Array(4096),view=new DataView(bytes.buffer);
  const active=()=>s===session&&reader===s.decoder&&s.route==='phone'&&!s.pcmOrigin&&!s.hushed&&!document.hidden;
  async function run(){
   try{
    while(active()){
     const {value:frame,done}=await reader.read();
     if(done)break;
     try{
      if(!active()||!s.started)continue;
      const n=frame.numberOfFrames,rate=frame.sampleRate;
      if(n<=0||n>samples.length||rate<8000||rate>96000)break;
      frame.copyTo(samples,{planeIndex:0,format:'f32-planar'});
      let sum=0;
      for(let i=0;i<n;i++){
       const v=samples[i];sum+=v*v;
       view.setInt16(2*i,Math.max(-32768,Math.min(32767,Math.round(v*32768))),true)
      }
      s.feeding=true;
      if(!native.jerryPcm(s.key,rate,btoa(String.fromCharCode(...bytes.subarray(0,2*n))))){
       selectOutput(s,'direct');break
      }
      const rms=s.decodedLevel=Math.sqrt(sum/n);
      s.decodedAt=performance.now();
      if(rms>.006){s.heard=s.decoderSignalAt=s.decodedAt;markVoice(s,rms)}
     }finally{frame.close()}
    }
   }catch{}finally{
    if(s.decoder===reader){s.decoderFailed=true;stopDecoder(s)}
    safely(()=>reader.releaseLock())
   }
  }
  run()
 }
 // Only the received audio track is connected. This node never takes the
 // local microphone as input. Each output buffer is silent in the browser.
 function phoneSink(s,source){
  if(typeof native.jerryPcm!=='function'||!s.context.createScriptProcessor)return;
  const pump=s.context.createScriptProcessor(1024,1,1);
  const bytes=new Uint8Array(pump.bufferSize*2),pcm=new DataView(bytes.buffer);
  pump.onaudioprocess=e=>{
   e.outputBuffer.getChannelData(0).fill(0);
   if(session!==s||s.pump!==pump||!s.started||s.route!=='phone'||s.hushed||document.hidden)return;
   const data=e.inputBuffer.getChannelData(0);
   if(s.decoder){
    // Fresh but silent decoder frames can starve a working Web Audio sink.
    // Require real signal in consecutive graph buffers, never a quiet pause.
    if(performance.now()-s.decoderSignalAt<160){s.graphSignal=0;return}
    let sum=0;for(const v of data)sum+=v*v;
    if(sum/data.length<=.006*.006){s.graphSignal=0;return}
    if(++s.graphSignal<3)return;
    s.decoderFailed=true;stopDecoder(s)
   }
   for(let i=0;i<data.length;i++)pcm.setInt16(i*2,Math.max(-32768,Math.min(32767,Math.round(data[i]*32768))),true);
   s.feeding=true;
   try{
    if(native.jerryPcm(s.key,e.inputBuffer.sampleRate,btoa(String.fromCharCode(...bytes))))return
   }catch{}
   selectOutput(s,'direct')
  };
  source.connect(pump);pump.connect(s.context.destination);s.pump=pump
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
 function openJerry(){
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
    '<aside id="jerryOptions" hidden><span>'+t('מודל לשיחה הבאה','Next call model')+'</span><div id="jerryChoices"></div><button type="button" id="jerryOutput"></button></aside></div>'+
   '<div id="jerryBody"><div id="jerryLine">'+wave+'<div id="jerryStatus" role="status"></div>'+wave+'</div>'+
   '<div id="jerryWords"><strong id="jerryWho"></strong><span id="jerryCaption" dir="auto"></span></div>'+
   '<progress hidden id="jerryProgress" max="100" aria-labelledby="jerryStatus"></progress>'+
   '<div id="jerryPicker" role="group" aria-label="'+t('מודל מבוקש','Requested model')+'">'+
   models.map((id,i)=>'<button type="button" dir="auto" data-model="'+id+'">'+[t('אוטומטי','Auto'),'Live 1.1','Live 1.2'][i]+'</button>').join('')+'</div>'+
   '<div id="jerryActions"><button id="jerrySetup" aria-describedby="jerryInfo"></button><button id="jerryCancel">'+t('ביטול','Cancel')+'</button><button id="jerryStart"></button><button id="jerryEnd"></button><div id="jerryVersion" dir="auto"></div><button id="jerryMute"></button></div>'+
   '<button hidden type="button" id="jerryCode">'+t('שימוש בקוד מכשיר','Use a device code')+'</button>'+
   '<p id="jerryInfo">'+t('שיחה קולית עם OpenAI דרך מינוי ChatGPT ב־Codex. ללא מצלמה או גישה לצ׳אטים.','Voice via Codex on your ChatGPT plan. No camera or chat access.')+'</p></div></section>';
  const x=screen={model:savedChoice(modelKey,models)};
  for(const field of ['Status','Version','Picker','Caption','Who','Start','Mute','End','Setup','Cancel','Progress','Info','Code','Sound','Options','Output','Worlds','World','WorldMenu','AutoWorld','Model','Choices','Face'])x[field==='Model'?'modelButton':field.toLowerCase()]=by('jerry'+field);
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
  x.output.onclick=e=>{
   if(!e.isTrusted||!session||x.options.hidden||!session.gain)return;
   menus();nextOutput(session)
  };
  x.sound.onclick=e=>{
   const s=session;if(!s||!e.isTrusted)return;
   if(s.needsPlayback)return nextOutput(s);
   cancelRecovery(s);s.hushed=!s.hushed;s.energy=undefined;s.silentFault='';
   s.muteRevision=(s.muteRevision||0)+1;
   if(s.hushed)discardPcm(s);
   if(!s.hushed&&s.audio?.paused)return selectOutput(s,s.route);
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
   deviceStory('call_connect');start()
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
  // Native controls sit above the WebView, including its top layer.
  document.body.setAttribute('data-web-modal','');
  // The trusted tap on the home cat is the call gesture. Native still
  // checks account, foreground, billing, current calls and mic permission.
  if(native.jerryHasMic())start();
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
   // The remote element can play even when Web Audio isn't available.
   try{s.context=new AudioContext();s.context.resume().catch(()=>{})}catch{}
   s.granted=true;native.jerryStart(s.key,s.model)
  }catch{finish('live-device')}
 }
 // The official realtime connection can also supply mono PCM frames.
 // Pick one source for the call. Give the negotiated stream first refusal
 // and never queue audio from both transports.
 function discardPcm(s){
  clearTimeout(s.choosePcm);s.choosePcm=0;s.waiting=[];s.queued=0;s.until=0;
  if(s.nodes)for(const n of s.nodes){n.onended=null;try{n.stop()}catch{}n.disconnect()}
  s.nodes?.clear()
 }
 function enqueuePcm(s,encoded,origin){
  if(!s.started||s.hushed||document.hidden||!s.context||typeof encoded!=='string'||
    !encoded.length||encoded.length>64000||s.pcmOrigin&&origin!==s.pcmOrigin||
    !s.pcmOrigin&&s.heard)return;
  let raw;
  try{raw=atob(encoded)}catch{return}
  if(raw.length<2||raw.length>48000||raw.length%2)return;
  if(!s.waiting)s.waiting=[];
  if(s.waiting.length>=96||(s.queued||0)+raw.length>144000)return;
  s.waiting.push({origin,raw});s.queued=(s.queued||0)+raw.length;
  if(s.pcmOrigin)return playPcm(s);
  if(!s.choosePcm)s.choosePcm=setTimeout(()=>playPcm(s),200)
 }
 function playPcm(s){
  s.choosePcm=0;
  if(s!==session||s.hushed||document.hidden||!s.pcmOrigin&&s.heard)return discardPcm(s);
  const ctx=s.context;
  for(const {origin,raw} of s.waiting){
   if(s.pcmOrigin&&origin!==s.pcmOrigin)continue;
   if(!s.pcmOrigin){
    // An empty/silent extra track must not take over a healthy call.
    if(!/[^\x00]/.test(raw))continue;
    stopDecoder(s);s.pcmOrigin=origin;
    if(s.audio)s.audio.muted=true;
    if(s.source)s.source.disconnect();
    if(!s.meter){
     s.meter=ctx.createAnalyser();s.gain=ctx.createGain();
     s.meter.connect(s.gain);s.gain.connect(ctx.destination);
     try{phoneSink(s,s.meter)}catch{}
     animateSpeech(s,null)
    }
    s.route=s.pump?'phone':'graph';s.nodes=new Set();
    soundState(s);dialog.dataset.source='pcm';
    ctx.resume().catch(()=>{if(session===s)helpPlayback(s)})
   }
   if(s.nodes.size>=128||s.until-ctx.currentTime>3)break;
   const buf=ctx.createBuffer(1,raw.length/2,24000),out=buf.getChannelData(0);
   for(let i=0;i<out.length;i++)out[i]=((raw.charCodeAt(i*2)|raw.charCodeAt(i*2+1)<<8)<<16>>16)/32768;
   const n=ctx.createBufferSource();n.buffer=buf;n.connect(s.meter);
   n.onended=()=>{n.disconnect();s.nodes.delete(n)};
   s.nodes.add(n);
   const at=Math.max(s.until||0,ctx.currentTime+.018);
   n.start(at);s.until=at+buf.duration
  }
  s.waiting=[];s.queued=0
 }
 function releaseOutput(s){
  stopDecoder(s);s.decoderFailed=false;discardPcm(s);delete dialog.dataset.source;
  cancelRecovery(s);clearTimeout(s.watchSound);s.watchSound=0;clearTimeout(s.probe);s.probe=0;
  s.energy=undefined;s.silentFault='';cancelAnimationFrame(s.raf);
  s.heard=0;s.route='';s.needsPlayback=false;
  if(s.pump){s.pump.onaudioprocess=null;safely(()=>s.pump.disconnect());s.pump=null}
  if(s.feeding){s.feeding=false;safely(()=>native.jerrySilence(s.key))}
  if(s.receivedTrack)s.receivedTrack.onunmute=null;
  s.receivedTrack=null;
  if(s.audio){
   const audio=s.audio;s.audio=null;
   safely(()=>{audio.muted=true;audio.pause()});
   safely(()=>{audio.srcObject=null});audio.remove()
  }
  for(const node of [s.source,s.meter,s.gain])if(node)safely(()=>node.disconnect());
  s.remote=null;s.source=s.meter=s.gain=null
 }
 function meter(s,stream,receiver){
  releaseOutput(s);
  s.remote=stream;
  if(s.started)screen.status.textContent=t('בשיחה','Live');
  const sound=s.audio=document.createElement('audio');
  sound.hidden=true;sound.muted=true;sound.autoplay=true;sound.setAttribute('playsinline','');
  dialog.append(sound);sound.srcObject=stream;
  const context=s.context;
  if(!context||context.state==='closed')return selectOutput(s,'direct');
  const source=s.source=context.createMediaStreamSource(stream);
  const meter=s.meter=context.createAnalyser(),gain=s.gain=context.createGain();
  meter.fftSize=1024;soundState(s);
  source.connect(meter);meter.connect(gain);gain.connect(context.destination);
  try{phoneSink(s,meter)}catch{}
  s.receivedTrack=stream.getAudioTracks()[0];
  selectOutput(s,s.pump?'phone':'direct');
  if(s.receivedTrack)s.receivedTrack.onunmute=()=>{
   if(session===s&&s.audio===sound&&sound.paused)selectOutput(s,s.route)
  };
  animateSpeech(s,receiver);if(s.started)probeOutput(s)
 }
 function markVoice(s,level){
  if(s!==session||!s.started||s.hushed||document.hidden||!(level>.006))return;
  s.signalAt=performance.now();s.silentFault='';
  if(!s.reportedVoice){
   if(s.recovering||s.announcedFault)screen.status.textContent=t('בשיחה','Live');
   cancelRecovery(s);s.reportedVoice=true;deviceStory('call_speak')
  }
 }
 function animateSpeech(s,receiver){
  const {meter,context,audio:sound}=s;
  const data=new Uint8Array(meter.fftSize);
  const line=by('jerryLine');
  let last=0,previous=-1;
  function frame(now){
   if(s!==session||s.audio!==sound)return;
   if(now-last>=32){
    last=now;meter.getByteTimeDomainData(data);
    let sum=0;for(const b of data)sum+=(b-128)*(b-128);
    const rms=Math.sqrt(sum/data.length)/128;
    if(rms>.006)s.heard=now;
    // Avoid invalidating the full scene on every audio frame. Let the
    // renderer ease back to idle once there is no more speech to animate.
    let level=s.decodedAt&&now-s.decodedAt<160?Math.max(rms,s.decodedLevel):rms;
    // Synchronization headers can advertise speech even if the
    // decoder has stalled. Use these only to diagnose a broken route.
    markVoice(s,level);
    if(!level&&receiver?.getSynchronizationSources){
     try{
      const src=receiver.getSynchronizationSources()[0];
      if(src&&now-src.timestamp<180&&src.audioLevel>.006)s.sourceAt=now
     }catch{}
    }
    const power=Math.min(100,Math.round(level*600));
    if(power!==previous)line.style.setProperty('--power',String(power/100));
    if(power||previous>0)screen.renderer?.level(power/100,level===rms?data:null,context.sampleRate);
    previous=power
   }
   s.raf=requestAnimationFrame(frame)
  }
  s.raf=requestAnimationFrame(frame)
 }
 function cancelRecovery(s){
  clearTimeout(s.recoverTimer);s.recoverTimer=0;s.recovering=false;
  s.generation=(s.generation||0)+1
 }
 function recoverSilence(s){
  if(s.retried||s.reportedVoice||s.hushed||s.needsPlayback||s.pcmOrigin||s.speaking||
    document.hidden||!s.started||typeof native.jerryReplay!=='function')return;
  const generation=s.generation;
  const current=()=>session===s&&!s.reportedVoice&&!s.hushed&&!s.needsPlayback&&
    !document.hidden&&!s.speaking&&!s.pcmOrigin&&generation===s.generation;
  // Wait for late RTP and the last transcript fragment. Never ask for
  // playback based on text alone. No strings cross this bridge.
  s.recoverTimer=setTimeout(async()=>{
   if(!current())return;
   const state=await checkSound(s,true);
   if(!current()||!state?.silent||state.muted||s.retried)return;
   s.retried=true;
   // Only the on-device runtime can replay its own last complete reply.
   // Never synthesize a new user turn, change voice or redial.
   try{s.recovering=native.jerryReplay(s.key)===true}catch{}
   if(!s.recovering)return;
   screen.status.textContent=t('מנסה להשמיע שוב…','Retrying voice…');
   probeOutput(s);
   s.recoverTimer=setTimeout(async()=>{
    if(!current())return;
    const end=await checkSound(s,true);
    if(!current()||!end||end.muted||!s.silentFault||s.announcedFault)return;
    s.announcedFault=true;deviceStory('call_error');deviceStory(s.silentFault)
   },4400)
  },2150)
 }
 // Probe the receiver independently of rendering and transcripts. Only
 // remote audio, never the local microphone. Stop after startup or exit.
 function probeOutput(s){
  clearTimeout(s.probe);
  let left=8;
  async function probe(){
   s.probe=0;
   if(session!==s||!s.started||s.hushed||document.hidden)return;
   await checkSound(s,false);
   if(session===s&&!s.hushed&&!s.pcmOrigin&&!document.hidden&&--left&&
      (!s.reportedVoice||s.route==='phone'&&!s.heard))s.probe=setTimeout(probe,520)
  }
  s.probe=setTimeout(probe,420)
 }
 async function checkSound(s,afterReply=true){
  if(s!==session||!s.started||!s.pc||s.hushed||document.hidden)return;
  const sound=s.audio,attempt=s.attempt,revision=s.muteRevision;
  let level=0,energy,packets=0,measured=false,samples=0,concealed=0,bytes=0;
  try{
   const stats=await s.pc.getStats();
   for(const row of stats.values())if(row.type==='inbound-rtp'&&(row.kind==='audio'||row.mediaType==='audio')){
    measured=true;packets+=row.packetsReceived||0;bytes+=row.bytesReceived||0;
    samples+=row.totalSamplesReceived||0;concealed+=row.concealedSamples||0;
    if(Number.isFinite(row.audioLevel))level=Math.max(level,row.audioLevel);
    if(Number.isFinite(row.totalAudioEnergy))energy=(energy||0)+row.totalAudioEnergy
   }
  }catch{}
  if(session!==s||sound!==s.audio||s.hushed||attempt!==s.attempt||revision!==s.muteRevision||document.hidden)return;
  if(energy!==undefined){
   if(s.energy!==undefined){
    const delta=Math.sqrt(Math.max(0,energy-s.energy));
    if(s.route==='direct'&&!s.audio?.paused)markVoice(s,delta);
    level=Math.max(level,delta)
   }
   s.energy=energy
  }
  if(level>.006)s.sourceAt=performance.now();
  let device='',player='';
  try{[device,player]=(native.jerryOutputStatus?.(s.key)||'').split(':')}catch{}
  const now=performance.now(),heard=now-s.heard<3900&&!!s.heard,signal=now-s.signalAt<3900;
  const senderActive=now-s.sourceAt<2400;
  const decoded=!!s.decodedAt&&now-s.decodedAt<160;
  // When the native stream is starved, immediately let the browser play
  // the original WebRTC track. Don't wait for captions or restart the mic.
  // Wait through short gaps before the first frame. A stream of all
  // zeroes must not hold the phone sink just because buffers are moving.
  const stalled=!decoded&&(!s.decoder||now-s.decoderSince>1800);
  if(s.route==='phone'&&!s.pickedOutput&&now-s.manualAt>340&&
     (player==='failed'||!heard&&(signal||senderActive)&&stalled||stalled&&s.context?.state!=='running'||
      afterReply&&(!heard||player==='ready'))){
   selectOutput(s,s.pcmOrigin?'graph':'direct')
  }
  if(!afterReply)return;
  const loss=samples>0&&concealed>.85*samples;
  if(!s.reportedVoice&&!s.pcmOrigin&&device!=='muted'){
   s.silentFault=!s.remote?'unavailable':!measured||senderActive?'configuration':!packets||loss?'connection':'service'
  }
  const x=screen;
  if(s.needsPlayback)return;
  if(device==='muted')x.status.textContent=t('הגבירו את עוצמת השיחה בטלפון','Turn up the call volume');
  else if(!heard&&!signal)x.status.textContent=!packets?t('לא הגיע שמע מג׳רי','No incoming audio'):t('התקבל שקט מג׳רי','No voice signal');
  else x.status.textContent=({
   headset:t('שמע באוזניות','Headset audio'),earpiece:t('שמע באפרכסת','Earpiece audio'),
   speaker:t('שמע ברמקול','Speaker audio')
  })[device]||t('מתקבל שמע','Receiving audio');
  // Opus packet sizes vary even for silence. Require a running receiver
  // and measured quiet playback, never just missing or undecodable media.
  const quiet=!senderActive&&Number.isFinite(energy)&&energy<.00001&&level<.001;
  const active=decoded||!!(s.audio&&!s.audio.paused&&s.audio.currentTime>0);
  return {silent:!!s.silentFault&&measured&&packets>0&&!loss&&bytes>0&&
    (decoded||samples>0)&&quiet&&active,muted:device==='muted'}
 }
 function helpPlayback(s){
  if(session!==s||s.hushed)return;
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
  const sender=pc.addTrack(track,stream);
  // Prefer the same duplex Opus format as the desktop peer. Avoid
  // negotiating redundant encoding as the primary audio payload.
  const transceiver=pc.getTransceivers().find(t=>t.sender===sender);
  if(transceiver?.setCodecPreferences)try{
   const codecs=RTCRtpReceiver.getCapabilities('audio').codecs;
   const opus=codecs.filter(c=>c.mimeType.toLowerCase()==='audio/opus'&&c.clockRate===48000);
   if(opus.length)transceiver.setCodecPreferences([...opus,...codecs.filter(c=>/audio\/(PCMU|PCMA|G722)$/i.test(c.mimeType))])
  }catch{}
  pc.ontrack=e=>{
   if(s!==session||s.pcmOrigin||e.track.kind!=='audio'||e.track===s.remote?.getAudioTracks()[0])return;
   try{
    const original=e.streams?.find(stream=>stream.getAudioTracks().length===1&&stream.getAudioTracks()[0]===e.track);
    meter(s,original||new MediaStream([e.track]),e.receiver)
   }catch{if(s.audio)selectOutput(s,'direct');else finish('sound')}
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
   if(msg?.type==='output_audio.delta'||msg?.type==='response.output_audio.delta'||msg?.type==='response.audio.delta'){
    return enqueuePcm(s,msg.audio||msg.delta,'channel')
   }
   if(msg?.type==='input_audio_buffer.speech_stopped')s.speaking=false;
   if(msg?.type==='input_audio_buffer.speech_started'||msg?.type==='response.cancelled'){
    if(msg.type==='input_audio_buffer.speech_started')s.speaking=true;
    cancelRecovery(s);
    discardPcm(s);if(s.pcmOrigin&&s.feeding)native.jerrySilence(s.key);return
   }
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
   s.started=true;track.enabled=true;deviceStory('call_listen');probeOutput(s);clearTimeout(s.timeout);dialog.dataset.phase='active';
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
  if(kind==='pcm')return enqueuePcm(s,value,'server');
  if(kind==='ready'&&!s.ready){
   s.ready=true;
   negotiate(s).catch(e=>{if(session===s)finish(e.name==='NotAllowedError'||!s.mic?'mic':'offline')})
  }else if(kind==='answer'&&s.pc&&!s.answered){
   s.answered=true;s.pc.setRemoteDescription({type:'answer',sdp:value}).catch(()=>{if(session===s)finish('live-sdp')})
  }else if(/^(assistant|user)(Delta|Done)$/.test(kind)){
   const user=kind.startsWith('user'),done=kind.endsWith('Done');
   if(!s.retried||user)cancelRecovery(s);
   if(user&&done)s.speaking=false;
   if(!user&&done&&value)recoverSilence(s);
   if(!user&&value&&s.started&&!s.watchSound){
    s.watchSound=setTimeout(()=>{s.watchSound=0;checkSound(s)},1800)
   }
   if(!user&&done&&s.started)screen.follow(value);
   const text=((s.user===user&&!s.final&&!done?screen.caption.textContent:'')+value).slice(-320);
   screen.who.textContent=user?t('אני','You'):t('ג׳רי','Jerry');
   screen.caption.textContent=text.split(/\s+/).slice(-15).join(' ');screen.caption.parentElement.scrollTop=screen.caption.parentElement.scrollHeight;
   s.user=user;s.final=done
  }
 }
})();
