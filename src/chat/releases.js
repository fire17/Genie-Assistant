// The host owns verification and installation. This view only requests the
// revision shown on a control, synchronously with a person's tap.
window.genieReleases=(()=>{
 const l=inboxLabel,inbox=by('inbox');
 const banner=btn(null,'releaseAction',install);
 banner.id='releaseBanner';banner.hidden=true;
 const top=node('div','releaseTop'),lookup=inbox.querySelector('.lookup');
 lookup.before(top);top.append(banner,lookup);
 let state=window.GenieHost?{}:{current:releaseNotes[0]?.version,preview:true};
 let read=0,waiting=false,welcomeOffer;
 const language=()=>stage.dir==='ltr'?'en':'he';
 const version=n=>'Genie '+n;
 const offered=()=>state.available>state.current&&['available','ready','error','installing'].includes(state.phase);
 const pending=()=>state.whatsNew>0&&state.whatsNew===state.current&&read!==state.current;

 function install(e){
  const button=e.currentTarget;
  if(!e.isTrusted||!button.isConnected||button.disabled||button.closest('[inert],[hidden]')||
     !offered()||Number(button.dataset.version)!==state.available)return;
  window.installGenieRelease(state.available)
 }
 function renderAction(button){
  button.hidden=!offered();
  if(button.hidden)return;
  const {available,phase}=state;
  const busy=phase==='installing',retry=phase==='error',resume=phase==='ready';
  const title=retry?l('העדכון לא הושלם','Update incomplete'):
   busy?l('העדכון בהתקנה…','Installing…'):l('עדכון מוכן','Update ready');
  const action=retry?l('ניסיון חוזר','Retry'):resume?l('המשך','Continue'):l('התקנה','Install');
  button.lang=language();button.dataset.version=available;button.dataset.phase=phase;
  button.disabled=busy;button.setAttribute('aria-busy',String(busy));
  button.setAttribute('aria-label',busy?title+' '+version(available):l('התקנת ג׳יני ','Install Genie ')+available);
  const name=node('bdi','',version(available));name.dir='ltr';
  button.replaceChildren(iconEl('agents','releaseSpark'),node('strong','',title),name);
  if(!busy)button.append(node('span','releaseCTA',action))
 }
 // A phone can stay on the welcome screen without ever opening a linked
 // inbox. Offer the same release there without changing the onboarding flow.
 function showWelcomeOffer(){
  if(!welcomeOffer)return;
  welcomeOffer.hidden=!offered();
  if(welcomeOffer.hidden)return;
  welcomeOffer.dir=stage.dir;
  const number=node('bdi','',version(state.available));number.dir='ltr';
  const label=state.phase==='installing'?l('בהתקנה…','Installing…'):l('עדכון מוכן','Update ready');
  welcomeOffer.replaceChildren(iconEl('updates'),node('span','',label),number)
 }
 function mountOffer(shell,route){
  if(!shell||welcomeOffer)return;
  welcomeOffer=btn('','',e=>{
   if(!e.isTrusted||!offered()||stage.dataset.waScreen!=='welcome')return;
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
 function changes(note){
  const list=node('ul','releaseChanges');
  for(const text of note.changes[language()])list.append(node('li','',text));
  return list
 }
 function current(note){
  const hero=node('div','releaseHero'),top=node('div','releaseCurrent');
  const status=node('span','releaseStatus',state.preview?l('תצוגה מקדימה','Preview'):l('מותקנת','Installed'));
  if(!state.preview)status.prepend(iconEl('local'));
  const name=node('strong','',version(state.current));name.dir='ltr';
  top.append(iconEl('agents','releaseSpark'),name,status);hero.append(top);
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
   label.append(name,node('span','',note.title[language()]));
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
  parts.push(current(releaseNotes.find(note=>note.version===state.current)));
  if(older.length)parts.push(node('h3','releaseEarlier',l('גרסאות קודמות','Earlier versions')),history(older,expanded));
  body.replaceChildren(...parts);renderCheck(sheet);body.scrollTop=y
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
  const fresh=pending();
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
   window.readGenieRelease(read)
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
 function showWhenReady(){
  if(!pending())return stopWaiting();
  if(!document.hidden&&stage.matches('.in-chat:not([data-wa-screen],[data-peer],[data-setup],[data-ime],[data-ringing])')&&
     !glass.inert&&glass.dataset.page==='chat'&&!glass.dataset.picking&&!inbox.inert&&mode==='inbox'&&
     !search.value&&document.activeElement!==search&&menu.hidden&&chatInfo.hidden&&
     by('chatActions').hidden&&by('floatLayer').hidden&&by('gcLayer').hidden&&open())return;
  if(waiting)return;
  waiting=true;
  for(const [el,keys] of [[stage,['class','data-wa-screen','data-peer','data-setup','data-ime','data-ringing']],
    [glass,['inert','data-page','data-picking']],[inbox,['inert']],[by('exitChat')],[chatInfo],[menu],
    [by('chatActions')],[by('floatLayer')],[by('gcLayer')]])
   watch.observe(el,{attributes:true,attributeFilter:keys||['hidden']});
  document.addEventListener('visibilitychange',showWhenReady);
  search.addEventListener('blur',showWhenReady);
  search.addEventListener('input',showWhenReady)
 }
 function update(next){
  const refresh=state.current!==next.current||state.installed!==next.installed;
  const action=refresh||state.available!==next.available||state.phase!==next.phase;
  state={...next};
  if(action){renderAction(banner);showWelcomeOffer()}
  const sheet=by('releaseSheet');
  if(sheet&&action)renderAction(by('releaseInstall'));
  if(sheet&&refresh)renderSheet(sheet);
  else if(sheet)renderCheck(sheet);
  showWhenReady()
 }
 new MutationObserver(()=>{
  renderAction(banner);showWelcomeOffer();
  const sheet=by('releaseSheet');
  if(sheet){renderSheet(sheet);renderAction(by('releaseInstall'))}
 }).observe(stage,{attributes:true,attributeFilter:['dir']});
 return {update,open,back,mountOffer,get current(){return state.current}}
})();
