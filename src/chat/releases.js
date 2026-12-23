// Verification, automatic scheduling and installation belong to the host.
// Manual controls request only the revision displayed on a trusted tap.
window.genieReleases=(()=>{
 const l=inboxLabel,inbox=by('inbox'),films=createReleaseFilms(l);
 const banner=btn(null,'releaseAction',install);
 banner.id='releaseBanner';banner.hidden=true;
 const top=node('div','releaseTop'),lookup=inbox.querySelector('.lookup');
 lookup.before(top);top.append(banner,lookup);
 let state=window.GenieHost?{}:{current:releaseNotes[0]?.version,preview:true};
 let read=0,waiting=false,welcomeOffer,success=0,expiry;
 const canDevelop=()=>typeof window.GenieHost?.developmentUpdates==='function'&&
  typeof window.GenieHost?.setDevelopmentUpdates==='function';
 const language=()=>stage.dir==='ltr'?'en':'he';
 const version=n=>'Genie '+n;
 const offered=()=>state.available>state.current&&(['available','ready','error','installing'].includes(state.phase)||
  state.development&&state.phase==='deferred');
 // The inbox banner sits behind calls. Announce an offered version once
 // without moving focus or inviting an install while voice is active.
 let announced=0,callExpiry;
 const callNotice=node('div');callNotice.id='releaseCallNotice';callNotice.setAttribute('role','status');
 function clearCallNotice(){clearTimeout(callExpiry);callNotice.remove()}
 function showCallOffer(){
  if(!state.development||!offered()||state.phase==='error'){
   announced=0;clearCallNotice();return
  }
  if(document.hidden||announced===state.available)return;
  const jerry=document.querySelector('#jerryLive[open]:is([data-phase=active],[data-phase=waiting])');
  if(!jerry&&!stage.matches('[data-call-strip],[data-wa-screen=calling]')&&
   call?.kind!=='live'&&!by('deviceDevLiveProofs'))return;
  clearCallNotice();announced=state.available;
  callNotice.dir=stage.dir;
  callNotice.replaceChildren(node('bdi','',version(announced)),node('span','',by('deviceDevLiveProofs')?l('העדכון בהכנה · Live יושהה להתקנה','Preparing update · Live will pause'):l('עדכון זמין אחרי השיחה','Update available after the call')));
  (jerry||document.body).append(callNotice);
  callExpiry=setTimeout(clearCallNotice,7000)
 }
 const pending=()=>state.whatsNew>0&&state.whatsNew===state.current&&read!==state.current;

 const automatic=()=>state.development&&['available','deferred'].includes(state.phase);
 const done=()=>success>0&&state.development&&success===state.current&&!offered();
 function progress(){
  if(done())return l('העדכון הושלם','Updated');
  if(state.phase==='deferred')return by('deviceDevLiveProofs')?l('העדכון בהכנה…','Preparing update…'):l('כשג׳יני תתפנה','When Genie is idle');
  if(automatic())return l('העדכון בהכנה…','Preparing…');
  return l('העדכון בהתקנה…','Installing…')
 }
 function install(e){
  const button=e.currentTarget;
  if(!e.isTrusted||!button.isConnected||button.disabled||button.closest('[inert],[hidden]')||
     !offered()||automatic()||state.phase==='installing'||button.dataset.phase!==state.phase||
     Number(button.dataset.version)!==state.available)return;
  window.installGenieRelease(state.available)
 }
 function renderAction(button){
  const complete=done()&&button===banner;
  button.hidden=!offered()&&!complete;
  if(button.hidden)return;
  const phase=complete?'success':state.phase,number=complete?success:state.available;
  const busy=phase==='installing'||automatic(),retry=phase==='error',resume=phase==='ready';
  const title=retry?l('העדכון לא הושלם','Update incomplete'):
   busy||complete?progress():resume&&state.development?l('ממתין לאישור','Approval needed'):l('עדכון מוכן','Update ready');
  const action=retry?l('ניסיון חוזר','Retry'):resume?l('המשך','Continue'):l('התקנה','Install');
  button.lang=language();button.dataset.version=number;button.dataset.phase=phase;
  button.toggleAttribute('data-development',!!state.development);
  if(state.development)button.setAttribute('aria-live','polite');else button.removeAttribute('aria-live');
  button.disabled=busy||complete;button.setAttribute('aria-busy',String(busy));
  button.setAttribute('aria-label',button.disabled?title+' '+version(number):
   state.development?title+' · '+version(number)+' · '+action:l('התקנת ג׳יני ','Install Genie ')+number);
  const name=node('bdi','',version(number));name.dir='ltr';
  button.replaceChildren(iconEl(complete?'local':'agents','releaseSpark'),node('strong','',title),name);
  if(!button.disabled)button.append(node('span','releaseCTA',action))
 }
 // A phone can stay on the welcome screen without ever opening a linked
 // inbox. Offer the same release there without changing the onboarding flow.
 function showWelcomeOffer(){
  if(!welcomeOffer)return;
  welcomeOffer.hidden=!offered()&&!done();
  if(welcomeOffer.hidden)return;
  welcomeOffer.dir=stage.dir;
  const number=node('bdi','',version(done()?success:state.available));number.dir='ltr';
  welcomeOffer.disabled=done()||automatic()||state.development&&state.phase==='installing';
  welcomeOffer.dataset.version=state.available;welcomeOffer.dataset.phase=state.phase;
  const label=welcomeOffer.disabled?progress():
   state.development&&state.phase==='ready'?l('המשך','Continue'):
   state.development&&state.phase==='error'?l('ניסיון חוזר','Retry'):
   state.phase==='installing'?l('בהתקנה…','Installing…'):l('עדכון מוכן','Update ready');
  welcomeOffer.replaceChildren(iconEl(done()?'local':'updates'),node('span','',label),number)
 }
 function mountOffer(shell,route){
  if(!shell||welcomeOffer)return;
  welcomeOffer=btn('','',e=>{
   if(!e.isTrusted||!offered()||stage.dataset.waScreen!=='welcome')return;
   if(state.development)return install(e);
   if(open(()=>{
    if(!welcomeOffer.hidden)welcomeOffer.focus({preventScroll:true});
    route()
   }))route()
  });
  welcomeOffer.id='welcomeRelease';
  shell.querySelector('.waBrand').after(welcomeOffer);showWelcomeOffer()
 }
 function renderCheck(sheet){
  const control=sheet.querySelector('.releaseCheck');
  if(!control)return;
  const status=control.querySelector('[role=status]'),button=control.querySelector('button');
  const disabled=state.check==='disabled',busy=state.check==='checking'||state.phase==='installing';
  const message=disabled?l('בדיקת עדכונים כבויה בהגדרות','Update checks are off in Settings'):
   state.check==='offline'?l('הבדיקה נכשלה. נסו שוב כשיש חיבור.','Couldn’t check. Try again when connected.'):
   state.check==='busy'?l('אפשר לבדוק כשג׳יני פנויה','Try again when Genie is idle'):
   busy?l('מתבצעת בדיקה…','Checking for updates…'):
   offered()?l('עדכון זמין','Update available'):
   state.check==='current'?l('הגרסה עדכנית','You’re up to date'):
   l('עדכונים ללא צורך בקישור','No Genie Link required');
  if(status.textContent!==message)status.textContent=message;
  control.hidden=state.phase==='installing';
  button.hidden=disabled;button.disabled=disabled||busy;
  button.textContent=l('בדיקה עכשיו','Check now');
  button.setAttribute('aria-busy',String(busy))
 }
 function checkControl(){
  const control=node('div','releaseCheck'),status=node('span');
  status.setAttribute('role','status');
  const button=btn('','',e=>{
   if(!e.isTrusted||button.disabled||!button.isConnected||button.closest('[inert],[hidden]'))return;
   window.GenieHost.checkUpdates()
  });
  button.id='releaseCheckNow';
  control.append(status,button);return control
 }
 function developmentControl(){
  const button=btn('','',e=>{
   if(!e.isTrusted||!button.isConnected||button.closest('[inert],[hidden]')||!canDevelop())return;
   // Only the host can commit the preference. Its next publication is the acknowledgement.
   window.GenieHost.setDevelopmentUpdates(!state.development)
  });
  button.id='releaseDevelopment';button.setAttribute('role','switch');
  button.setAttribute('aria-labelledby','developmentLabel');
  button.setAttribute('aria-describedby','developmentHint');
  const name=node('strong','',l('עדכוני פיתוח','Development updates')),hint=node('span'),track=node('i');
  name.id='developmentLabel';hint.id='developmentHint';track.setAttribute('aria-hidden','true');
  button.append(name,hint,track);return button
 }
 function renderDevelopment(sheet){
  const button=sheet.querySelector('#releaseDevelopment');
  if(!button)return;
  button.setAttribute('aria-checked',String(state.development));
  const text=l('ג׳יני עשויה להתקין גרסאות פיתוח חתומות אוטומטית לפני סיום הבדיקות. המסך נשאר דולק כשג׳יני בחזית. ',
   'May automatically install signed early builds before QA is complete. Keeps the screen on while using Genie. ')+
   (state.check==='disabled'?l('לעדכון אוטומטי יש להפעיל בדיקת עדכונים בהגדרות.','For automatic updates, enable checks in Settings.'):
   l('מתקין Android עשוי להיפתח מעל אפליקציות אחרות לאישור.','Android may ask for approval over other apps.'));
  const hint=button.querySelector('#developmentHint');
  if(hint.textContent!==text)hint.textContent=text
 }
 // The native host derives the code and writes it directly to the clipboard.
 // The sheet receives only opt-in state and the outcome of a trusted action.
 const canDirect=()=>['directUpdates','copyUpdateCode','disableDirectUpdates'].every(k=>typeof window.GenieHost?.[k]==='function');
 let directPending=null,directTimer;
 function directControl(){
  const row=node('details'),summary=node('summary'),text=node('p'),actions=node('div','releaseDirectActions');
  row.id='releaseDirect';row.open=!!by('releaseDirect')?.open;
  const title=node('strong','',l('עדכונים למכשיר הזה','Updates for this phone'));
  summary.append(title,node('span','releaseDirectState'),iconEl('next','releaseChevron'));
  text.id='directUpdateInfo';
  text.textContent=l('אפשר לשתף קוד באופן פרטי עם צוות ג׳יני כדי לקבל הצעות עדכון למכשיר הזה. קובצי ה־APK ציבוריים וחתומים על ידי ג׳יני. ביטול הקוד עוצר הצעות חדשות עבורו.',
   'Share your code privately with the Genie team to receive offers for this phone. The APKs are public and signed by Genie. Revoking the code stops future offers for it.');
  const copy=btn('','',e=>directAction(e,'copy')),revoke=btn('','',e=>directAction(e,'revoke'));
  copy.id='copyUpdateCode';revoke.id='disableDirectUpdates';
  copy.setAttribute('aria-describedby',text.id);revoke.setAttribute('aria-describedby',text.id);
  revoke.textContent=l('ביטול קוד','Revoke code');
  actions.append(copy,revoke);
  const result=node('p','releaseDirectResult');result.setAttribute('role','status');
  row.append(summary,text,actions,result);
  return row
 }
 function renderDirect(sheet){
  const row=sheet.querySelector('#releaseDirect');
  if(!row||!canDirect())return;
  const on=window.GenieHost.directUpdates()===true;
  row.dataset.enabled=String(on);
  row.querySelector('.releaseDirectState').textContent=on?l('פעיל','On'):l('כבוי','Off');
  const copy=row.querySelector('#copyUpdateCode'),revoke=row.querySelector('#disableDirectUpdates');
  copy.textContent=on?l('העתקת קוד','Copy code'):l('הפעלה והעתקת קוד','Enable and copy code');
  copy.disabled=revoke.disabled=!!directPending;
  revoke.hidden=!on
 }
 function directAction(e,action){
  const button=e.currentTarget;
  if(!e.isTrusted||directPending||button.disabled||!button.isConnected||button.closest('[inert],[hidden]')||
    !button.closest('details[open]')||!canDirect())return;
  const sheet=button.closest('#releaseSheet');
  directPending={sheet,action};
  sheet.querySelector('.releaseDirectResult').textContent='';
  renderDirect(sheet);
  directTimer=setTimeout(()=>window.genieDirectResult(false),10000);
  try{
   if(action==='copy')window.GenieHost.copyUpdateCode();
   else window.GenieHost.disableDirectUpdates()
  }catch{window.genieDirectResult(false)}
 }
 window.genieDirectResult=ok=>{
  if(!directPending)return;
  const {sheet,action}=directPending;
  clearTimeout(directTimer);directPending=null;
  const active=by('releaseSheet');
  if(active)renderDirect(active);
  if(active!==sheet)return;
  const result=sheet.querySelector('.releaseDirectResult');
  if(!result)return;
  result.textContent=ok!==true?l('הפעולה נכשלה. נסו שוב.','Couldn’t complete this action. Try again.'):
   action==='copy'?l('הקוד הועתק. שתפו אותו באופן פרטי בלבד.','Code copied. Share it privately.'):l('הקוד בוטל.','Code revoked.');
  if(result.closest('details[open]'))result.scrollIntoView({block:'nearest'})
 };
 function changes(note){
  const list=node('ul','releaseChanges');
  for(const text of note.changes[language()])list.append(node('li','',text));
  return list
 }
 // The signed release note describes this exact build. The phone's update
 // preference and installation status are separate from release readiness.
 const stages={development:['פיתוח','Development'],qa:['בדיקות','QA'],
  'beta-ready':['מוכנה לבטא','Beta-ready'],stable:['יציבה','Stable'],experiment:['ניסוי','Experiment']};
 function identity(name,note){
  if(!note||!Object.hasOwn(stages,note.stage))return name;
  const row=node('span','releaseIdentity'),badge=node('span','releaseStage',l(...stages[note.stage]));
  badge.dataset.stage=note.stage;
  if(note.stage==='experiment'&&note.cohort){
   const tag=node('bdi','',note.cohort);tag.dir='ltr';badge.append(' · ',tag)
  }
  row.append(name,badge);return row
 }
 function current(note){
  const hero=node('div','releaseHero'),top=node('div','releaseCurrent');
  const status=node('span','releaseStatus',state.preview?l('תצוגה מקדימה','Preview'):l('מותקנת','Installed'));
  if(!state.preview)status.prepend(iconEl('local'));
  const name=node('strong','',version(state.current));name.dir='ltr';
  top.append(iconEl('agents','releaseSpark'),identity(name,note),status);hero.append(top);
  if(note)hero.append(node('h3','',note.title[language()]),changes(note));
  if(state.current>state.installed){
   const builds=node('small','releaseBuilds'),numbers=node('bdi','','Android '+state.installed+' · UI '+state.current);
   numbers.dir='ltr';builds.append(numbers);hero.append(builds)
  }
  return hero
 }
 function history(notes,expanded){
  const group=node('div','releaseHistory');
  for(const note of notes){
   const item=node('details'),summary=node('summary');
   const label=node('span','releaseLabel'),name=node('bdi','',version(note.version));name.dir='ltr';
   label.append(identity(name,note),node('span','',note.title[language()]));
   summary.append(label,iconEl('next','releaseChevron'));
   item.dataset.version=note.version;item.open=expanded.has(String(note.version));
   item.append(summary,changes(note));group.append(item)
  }
  return group
 }
 function renderSheet(sheet){
  sheet.lang=language();
  const title=sheet.dataset.fresh?l('מה חדש בג׳יני','What’s new in Genie'):l('גרסאות ועדכונים','Releases');
  sheet.setAttribute('aria-label',title);
  if(!sheet.closest('#releaseGate'))chatInfo.setAttribute('aria-label',title);
  sheet.querySelector('h2').textContent=title;
  const exit=sheet.querySelector('#releaseBack');
  exit.setAttribute('aria-label',sheet.dataset.fresh?l('סגירה','Close'):l('חזרה','Back'));
  const body=sheet.querySelector('.infoBody'),y=body.scrollTop;
  const expanded=new Set([...body.querySelectorAll('details[open]')].map(d=>d.dataset.version));
  const older=releaseNotes.filter(note=>note.version<state.current);
  const parts=[];
  if(typeof window.GenieHost?.checkUpdates==='function')parts.push(checkControl());
  if(canDevelop())parts.push(developmentControl());
  if(canDirect())parts.push(directControl());
  parts.push(current(releaseNotes.find(note=>note.version===state.current)));
  if(older.length)parts.push(node('h3','releaseEarlier',l('גרסאות קודמות','Earlier versions')),history(older,expanded));
  body.replaceChildren(...parts);
  films.mount(sheet,body,state,releaseNotes.filter(n=>n.version<=state.current));
  renderCheck(sheet);renderDevelopment(sheet);renderDirect(sheet);body.scrollTop=y
 }
 // Settings is also reachable before linking. The chat itself is inert
 // then, so cover the welcome screen without changing the pairing state.
 let gateBack=null;
 function mountWelcome(sheet,onClose){
  const gate=by('waGate'),cover=node('div');
  cover.id='releaseGate';gate.inert=true;cover.append(sheet);stage.append(cover);
  const route=new MutationObserver(()=>{if(stage.dataset.waScreen!=='welcome')leave()});
  route.observe(stage,{attributes:true,attributeFilter:['data-wa-screen']});
  function leave(){
   route.disconnect();cover.remove();gate.inert=false;gateBack=null;
   window.removeEventListener('keydown',escape,true)
  }
  gateBack=()=>{
   leave();by('welcomeSettings')?.focus({preventScroll:true});
   if(typeof onClose==='function')onClose()
  };
  function escape(e){
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back()}
  }
  window.addEventListener('keydown',escape,true)
 }
 function open(onClose){
  const welcome=stage.dataset.waScreen==='welcome';
  if(gateBack||!chatInfo.hidden||glass.inert&&!welcome||!state.current)return false;
  const sheet=node('div'),bar=node('div','infoBar'),body=node('div','infoBody scroll');
  const fresh=!state.development&&pending();
  sheet.id='releaseSheet';sheet.setAttribute('role','region');
  if(fresh)sheet.dataset.fresh='true';
  const exit=dockBtn(fresh?'x':'next','',back,'infoBack');exit.id='releaseBack';
  const action=btn(null,'releaseAction',install);action.id='releaseInstall';
  bar.append(exit,node('h2'));sheet.append(bar,action,body);
  if(welcome)mountWelcome(sheet,onClose);
  else{
   hideMenu();
   chatInfo.restoreTo=by('inboxMore');
   chatInfo.back=()=>{
    closeChatInfo();
    if(typeof onClose==='function')onClose()
   };
   chatInfo.replaceChildren(sheet);chatInfo.hidden=false;
   by('room').inert=inbox.inert=true
  }
  renderSheet(sheet);renderAction(action);
  exit.focus({preventScroll:true});
  if(fresh){
   read=state.current;stopWaiting();
   markReleaseRead()
  }
  return true
 }
 function back(){
  if(gateBack){gateBack();return true}
  if(chatInfo.hidden||!by('releaseSheet'))return false;
  chatInfo.back();return true
 }

 // A launch may restore a specific chat, a call, or onboarding. Don't
 // interrupt it. Watch only navigation edges while a real upgrade waits.
 const watch=new MutationObserver(showWhenReady);
 function stopWaiting(){
  if(!waiting)return;
  waiting=false;watch.disconnect();
  document.removeEventListener('visibilitychange',showWhenReady);
  search.removeEventListener('blur',showWhenReady);
  search.removeEventListener('input',showWhenReady)
 }
 function clearSuccess(){
  clearTimeout(expiry);success=0
 }
 function markReleaseRead(){window.readGenieRelease(read)}
 function acknowledge(){
  stopWaiting();clearSuccess();
  read=state.current;
  if(!offered()){
   success=read;renderAction(banner);showWelcomeOffer();
   expiry=setTimeout(()=>{clearSuccess();renderAction(banner);showWelcomeOffer()},4200)
  }
  markReleaseRead()
 }
 function showWhenReady(){
  if(!pending())return stopWaiting();
  const safe=!document.hidden&&!stage.matches('[data-peer],[data-setup],[data-ime],[data-dock-ime],[data-ringing]')&&
   !document.body.hasAttribute('data-web-modal');
  const home=safe&&stage.matches('.in-chat:not([data-wa-screen])')&&!glass.inert&&
   glass.dataset.page==='chat'&&!glass.dataset.picking&&!inbox.inert&&mode==='inbox'&&
   !search.value&&document.activeElement!==search&&menu.hidden&&chatInfo.hidden&&
   by('chatActions').hidden&&by('floatLayer').hidden&&by('gcLayer').hidden;
  if(state.development){
   if(home||safe&&welcomeOffer&&!gateBack&&stage.dataset.waScreen==='welcome')return acknowledge()
  }else if(home&&open())return;
  if(waiting)return;
  waiting=true;
  for(const [el,keys] of [[stage,['class','data-wa-screen','data-peer','data-setup','data-ime','data-dock-ime','data-ringing']],
    [document.body,['data-web-modal']],[by('waGate'),['inert']],
    [glass,['inert','data-page','data-picking']],[inbox,['inert']],[by('exitChat')],[chatInfo],[menu],
    [by('chatActions')],[by('floatLayer')],[by('gcLayer')]])
   if(el)watch.observe(el,{attributes:true,attributeFilter:keys||['hidden']});
  document.addEventListener('visibilitychange',showWhenReady);
  search.addEventListener('blur',showWhenReady);
  search.addEventListener('input',showWhenReady)
 }
 function update(next){
  const refresh=state.current!==next.current||state.installed!==next.installed;
  const development=canDevelop()&&(next.development??window.GenieHost.developmentUpdates())===true;
  const action=refresh||state.available!==next.available||state.phase!==next.phase||state.development!==development;
  if(state.development!==development)window.genieBeta?.updateDevelopment();
  const laneChanged=state.development!==development||(state.check==='disabled')!==(next.check==='disabled');
  state={...next,development};films.observe(state);
  if(success&&(refresh||!development||offered()))clearSuccess();
  if(action){renderAction(banner);showWelcomeOffer();showCallOffer()}
  const sheet=by('releaseSheet');
  if(sheet&&action)renderAction(by('releaseInstall'));
  if(sheet&&(refresh||laneChanged))renderSheet(sheet);
  else if(sheet){renderCheck(sheet);renderDevelopment(sheet);renderDirect(sheet)}
  showWhenReady()
 }
 new MutationObserver(()=>{
  renderAction(banner);showWelcomeOffer();
  const sheet=by('releaseSheet');
  if(sheet){renderSheet(sheet);renderAction(by('releaseInstall'))}
 }).observe(stage,{attributes:true,attributeFilter:['dir']});
 return {update,open,back,mountOffer,get current(){return state.current}}
})();
