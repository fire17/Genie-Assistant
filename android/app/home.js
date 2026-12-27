function opalRibbon(){
 const sky=by('deviceSky'),silk=by('deviceSilk');
 const shape=(parent,tag,attrs)=>{
   const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
   for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
   parent.append(n)
 };
 for(let i=1;i<89;i++)shape(sky,'circle',{cx:180+166*Math.sin(i*31.92+i*i*.86),cy:150+126*Math.cos(i*53.8+i*i*2.23),r:i%4===0?.96:.55,opacity:.19+.6*(i%11)/11,fill:'#cdefff'});
 for(const side of [1,-1]){
  for(let i=0;i<=48;i++){
   const f=i/48,y=side*(1-.51*f),h=150;
   const d='M 11 150 C 74 150 '+(86-26*f)+' '+(h-74*y)+' '+(127+10*f)+' '+(h-74*y)+' S '+(196+6*f)+' '+(h+76*y)+' '+(232-6*f)+' '+(h+76*y)+' S '+(289+12*f)+' 150 349 150';
   shape(silk,'path',{d,stroke:'url(#silk)',fill:'none',opacity:.2+.56*Math.pow(1-f,3),'stroke-width':1.5});
   if(i===0||i===48||i%6===0)shape(silk,'path',{d,stroke:'url(#pearl)',fill:'none',opacity:i===0?.95:.5,'stroke-width':i===0?1.5:.6});
  }
 }
}
const deviceUI=by('deviceUI'),deviceDone='genie.assistant.onboarded';
const inChatTask=!!GenieHost.chatTask?.();
let pairParent='settings',settingsOrigin=null,savedChatInert=false;
if(!inChatTask&&!inAssistant)opalRibbon();
let devicePage=inAssistant||inChatTask||localStorage.getItem(deviceDone)?'ready':'welcome',askedRole=false;
// Changing Android's assistant can recreate the activity while Settings is on
// top. Restore that step only for a recreated task, never on fresh entry.
const rolePending='genie.setup.roleUntil';
if(devicePage==='welcome'){
 const remaining=Number(localStorage.getItem(rolePending))-Date.now();
 askedRole=remaining>0&&remaining<=600000;
 if(!askedRole)localStorage.removeItem(rolePending)
}
// Observe the same navigation state the UI uses. No text, field values,
// contact IDs or event targets ever leave the renderer.
function deviceStory(name,kind='event'){
 try{GenieHost.story?.(kind,name)}catch{}
 try{window.genieLab?.story(name,kind)}catch{}
}
let inboxQuery=false,mailPickers=0;
function storyRoute(){
 inboxQuery=!!search.value;
 // The two setup flows report their own fine-grained screens.
 if(devicePage==='pair')return;
 if(devicePage!=='ready'){
  if(devicePage==='hub')deviceStory('preferences','screen');
  else if(['welcome','link','settings','line'].includes(devicePage))deviceStory(devicePage,'screen');
  return
 }
 if(by('releaseSheet')){deviceStory('preferences','screen');return}
 if(stage.hasAttribute('data-wa-screen')){
  const screen=stage.dataset.waScreen;
  if(screen==='newGroup'||screen==='conference')deviceStory('actions','screen');
  return
 }
 // Agent panels cover the inbox without changing its thread class. Keep
 // updates off the active panel even after the user dismisses the keyboard.
 if(stage.hasAttribute('data-peer')){deviceStory('assistant','screen');return}
 if(!floatLayer.hidden&&floatPill.hidden){
  const tool=floatLayer.dataset.tool;
  if(['settings','actions','agenda','timer','alarm','event','reminder','message','weather','app','calculator'].includes(tool)){
   deviceStory(tool==='settings'?'preferences':tool,'screen');return
  }
 }
 if(stage.classList.contains('in-chat')){
  const section=glass.dataset.page;
  if(['projects','wishes','calls'].includes(section))deviceStory(section,'screen');
  else if(glass.classList.contains('thread'))deviceStory('thread','screen');
  else if(mailPickers||!chatInfo.hidden||!menu.hidden||!by('chatActions').hidden||glass.dataset.picking||mode!=='inbox'||inboxQuery)
   deviceStory('actions','screen');
  else deviceStory('inbox','screen')
 }else if(!inChatTask)deviceStory(inAssistant?'assistant':'ready','screen')
}
// Keep the native idle check conservative even with a hardware keyboard.
// Only changes of this boolean cross the bridge, never editor content.
if(inChatTask&&typeof GenieHost.holdUpdates==='function'){
 const inbox=by('inbox');
 let held;
 function guard(){
  const focus=document.activeElement;
  const next=stage.matches('[data-ime],[data-dock-ime],[data-setup],[data-peer],[data-wa-screen],[data-ringing]')||
   document.body.hasAttribute('data-web-modal')||!!focus?.matches('input,textarea,select')||!!focus?.isContentEditable||
   glass.inert||inbox.inert||!chatInfo.hidden||!menu.hidden||!by('chatActions').hidden||!by('gcLayer').hidden||!floatLayer.hidden;
  if(next!==held){held=next;GenieHost.holdUpdates(next)}
 }
 const changes=new MutationObserver(guard);
 for(const [el,attributeFilter] of [[stage,['data-ime','data-dock-ime','data-setup','data-peer','data-wa-screen','data-ringing']],
   [document.body,['data-web-modal']],[glass,['inert']],[inbox,['inert']],[chatInfo],[menu],[by('chatActions')],[by('gcLayer')],[floatLayer]])
  if(el)changes.observe(el,{attributes:true,attributeFilter:attributeFilter||['hidden']});
 document.addEventListener('focusin',guard,true);
 document.addEventListener('focusout',()=>queueMicrotask(guard),true);
 guard()
}
if(GenieHost.story){
 const route=new MutationObserver(storyRoute);
 for(const [element,attributeFilter] of [[stage,['class','data-wa-screen','data-peer']],[deviceUI,['data-page']],
   [glass,['class','data-page','data-picking']],[floatLayer,['hidden','data-tool']],[floatPill,['hidden']],
   [chatInfo,['hidden']],[menu,['hidden']],[by('chatActions'),['hidden']],[by('exitChat'),['hidden']]])
  route.observe(element,{attributes:true,attributeFilter});
 search.addEventListener('input',()=>{if(inboxQuery!==!!search.value)storyRoute()});
 // The sources panel closes before the native chooser opens. Protect that
 // handoff synchronously. A missing callback must never block updates forever.
 if(inChatTask)window.holdGmailChooser=()=>{
  if(++mailPickers===1)storyRoute();
  function finish(){
   if(timer===null)return;
   clearTimeout(timer);timer=null;
   if(--mailPickers===0)storyRoute()
  }
  let timer=setTimeout(finish,10*60*1000);
  return finish
 }
}
function askRole(){
 if(devicePage==='welcome'||inChatTask)localStorage.setItem(rolePending,String(Date.now()+600000));
 deviceStory('role_open');askedRole=true;GenieHost.select(true)
}
function deviceReady(){
 if(inChatTask){showDevice('ready');return}
 if(!inAssistant)localStorage.setItem(deviceDone,'1');showDevice('ready')
}
function openChatSettings(){
 if(!inChatTask||call||voiceNote||contact)return;
 if(devicePage==='ready')settingsOrigin=by('waGate')?.hidden===false?by('welcomeSettings'):by('inboxMore');
 showDevice('hub')
}
function routeChatLaunch(){
 if(!inChatTask)return;
 const link=GenieHost.takeLinkSettings?.(),launch=GenieHost.takeChatLaunch?.();
 const token=GenieHost.takeSourceAlert?.();
 if(call||voiceNote||contact)return;
 if(token)return window.genieSourceAlerts?.open(token);
 if(!link&&!launch)return;
 if(link&&GenieHost.paired()){
  if(stage.hasAttribute('data-wa-screen')&&!['loading','welcome'].includes(stage.dataset.waScreen))return;
  if(devicePage!=='pair'){pairParent='hub';showDevice('pair')}
 }else if(launch&&devicePage!=='ready')deviceReady()
}
function showDevice(page){
 if(inChatTask){
  const gate=by('waGate'),fromChat=devicePage==='ready';
  if(page!=='ready'&&fromChat){
   savedChatInert=glass.inert;
   if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
   glass.inert=true;
   if(gate)gate.inert=true
  }else if(page==='ready'&&!fromChat){
   glass.inert=gate?.hidden&&stage.classList.contains('in-chat')?false:savedChatInert;
   if(gate)gate.inert=false;
   if(stage.dataset.waScreen==='welcome')deviceStory('wa_welcome','screen');
   if(settingsOrigin?.isConnected)settingsOrigin.focus({preventScroll:true});
   settingsOrigin=null
  }
  if(page==='pair'&&devicePage!=='ready')pairParent=devicePage;
  if(page==='settings'||page==='hub'){
   const art=by('opalArt');
   if(!by('deviceSilk').childElementCount){
    art.querySelector('svg').setAttribute('viewBox','0 50 360 200');
    art.querySelector('svg').setAttribute('preserveAspectRatio','none');
    opalRibbon()
   }
   by(page==='hub'?'assistantEntry':'assistantTalk').prepend(art)
  }
  by('chatSettings').hidden=page!=='hub';
  by('assistantLaunch').hidden=page!=='settings';
  // Only remember the two pages above unlinked onboarding. Never reopen
  // a picker, a role request, a paired account or an editor.
  GenieHost.rememberSetupPage?.(stage.dataset.waScreen!=='welcome'?0:page==='hub'?1:page==='settings'?2:0)
 }
 if(page!=='welcome'&&devicePage==='welcome')localStorage.removeItem(rolePending);
 if(contact&&page!=='pair')closePhoneLink();
 if(page!=='ready'&&call)stop();
 by('deviceSecondary').hidden=false;by('devicePrimary').disabled=false;
 devicePage=page;
 deviceUI.dataset.page=page;
 deviceUI.scrollTop=0;
 const ready=page==='ready',detail=page==='settings'||page==='pair'||page==='line'||page==='hub',selected=GenieHost.selected();
 stage.toggleAttribute('data-setup',!ready);
 by('wordmark').hidden=detail;
 by('deviceReturn').hidden=!detail;
 by('roles').hidden=detail;
 by('deviceRows').hidden=page!=='settings';
 by('lineForm').hidden=page!=='line';
 by('lineSetup').hidden=true;
 by('pairForm').hidden=page!=='pair';
 by('opalArt').hidden=inChatTask?!['hub','settings'].includes(page):detail;
 by('quickTalk').hidden=by('deviceShortcuts').hidden=!ready||inChatTask;
 by('deviceBottom').hidden=ready||page==='settings'||page==='hub';
 const content={
  welcome:['Welcome to Genie','Choose Genie under Digital assistant app in Android settings. Your home screen stays the same.',selected?'Continue':'Set as assistant','Maybe later'],
  link:['Genie Link','Share a private code with Genie to enable Realtime voice. You can also do this later in Settings.','Show my code','Skip for now'],
  hub:['Settings',''],
  settings:[inChatTask?'Genie Assistant':'Settings',''],
  line:['Magic line','Tap to talk. Drag the light up or down to place it above your dock.'],
  pair:['Genie Link',''],
  ready:['What’s on your mind?',selected?'Your default digital assistant':'Genie is ready']
 }[page];
 for(const [i,id] of ['deviceHeadline','deviceCopy','devicePrimary','deviceSecondary'].entries())by(id).textContent=content[i]||'';
 by('roleValue').textContent=selected?'Genie is the default':'Set as assistant';
 by('chooseRole').setAttribute('aria-label',selected?'Digital assistant':'Set as assistant');
 if(page==='hub'){
  by('recordingBackEntry').replaceChildren(geniePrefs.recordingBackControls(true));
  renderUpdatePreference();renderShotPreference();
  by('assistantSummary').textContent=selected?'Your digital assistant':'Set up voice and the Magic line';
  by('linkEntry').querySelector('small').textContent=GenieHost.paired()?'Manage your paired computer':'Connect to your computer';
  const account=by('chatAccount').querySelector('span:not(.deviceSymbol)');
  account.replaceChildren(stage.dataset.waScreen==='welcome'?'WhatsApp':'Message sources',
   node('small','',stage.dataset.waScreen==='welcome'?'Linking options':'Manage connected accounts'))
 }
 by('pairValue').textContent=GenieHost.paired()?'Realtime 2.1 · paired':'Copy or share a pairing code';
 if(page==='welcome'&&askedRole&&!selected)by('deviceCopy').textContent='Select Genie as the default digital assistant, confirm and return here.';
 by('chooseRole').onclick=askRole;
 by('devicePrimary').onclick=()=>{
  if(page==='welcome'&&!selected)askRole();
  else if(page==='welcome')showDevice('link');
  else if(page==='link')showDevice('pair')
 };
 by('deviceSecondary').onclick=()=>{
  if(page==='welcome'){deviceStory('role_skip');showDevice('link')}
  else{deviceStory('link_skip');deviceReady()}
 };
 if(page==='settings'||page==='line')lineOptions();
 if(page==='pair')phonePair();
 if(page==='settings'){renderPresence();if(inChatTask)deviceStatus()}
 if(ready)deviceStatus()
}
function roleState(){
 if(inChatTask&&devicePage==='hub'){
  renderUpdatePreference();renderShotPreference();
  // Genie preferences can change in the assistant window while the hub is open.
  const mode=window.recordingBackMode();
  for(const radio of by('recordingBackEntry').querySelectorAll('input'))radio.checked=radio.value===mode
 }
 if(askedRole&&GenieHost.selected()){
  askedRole=false;localStorage.removeItem(rolePending);deviceStory('role_ok');
  if(devicePage==='welcome'){showDevice('link');return}
 }
 if(inChatTask){
  if(askedRole){askedRole=false;localStorage.removeItem(rolePending)}
  if(devicePage==='settings'){
   by('roleValue').textContent=GenieHost.selected()?'Genie is the default':'Set as assistant';
   by('chooseRole').setAttribute('aria-label',GenieHost.selected()?'Digital assistant':'Set as assistant')
  }
  if(['settings','line'].includes(devicePage))lineOptions();
  if(['settings','pair'].includes(devicePage))renderPresence();
  return
 }
 if(devicePage!=='pair')showDevice(devicePage)
}
function deviceStatus(){
 reportLinkHealth();
 const errors={mic:'Allow microphone access in Android settings.',pair:'Pair again in Settings → Genie Link.',auth:'Voice access expired. Pair again in Settings → Genie Link.',unavailable:'Speech recognition is unavailable. Pair in Settings → Genie Link.'};
 const fault=deviceFault?(errors[deviceFault]||'Voice connection failed. Tap the light to retry.'):'';
 if(inChatTask){
  if(devicePage==='settings'){
   deviceUI.toggleAttribute('data-live',!!call);
   by('deviceCopy').textContent=fault;
   by('talkLabel').textContent=call?(call.ready?(call.generating?'Speaking…':'Listening…'):'Connecting…'):'Tap the light to talk'
  }
  return
 }
 if(devicePage!=='ready')return;
 if(inAssistant){syncOverlay();return}
 deviceUI.toggleAttribute('data-live',!!call);
 by('lineSetup').hidden=!!call||!linePermissionNeeded();
 by('quickTalk').textContent=call?'Tap the light to end':'Tap the light to talk';
 by('deviceHeadline').textContent=call?(call.ready?(call.generating?'Speaking…':'Listening…'):'Connecting…'):'What’s on your mind?';
 by('deviceCopy').textContent=fault||(GenieHost.sharingHealth()?'Sharing diagnostics · Settings to stop':GenieHost.paired()?'Realtime 2.1 · APIPlan':deviceLinked?'Connected to Android Lab':'Android voice · Settings for Realtime');
}
function linePermissionNeeded(){
 const mode=GenieHost.lineMode();
 if(mode==='off')return '';
 if(!GenieHost.selected())return 'assistant';
 if(!GenieHost.overlayAllowed())return 'overlay';
 return mode==='home'&&!GenieHost.homeAccess()?'usage':''
}
function tapChoice(){
 const direct=GenieHost.directTap?.();
 for(const b of by('tapRoutes').children){
  b.setAttribute('aria-pressed',String((b.dataset.tap==='direct')===direct));
  b.onclick=()=>{deviceStory('line_route');GenieHost.setDirectTap(b.dataset.tap==='direct');tapChoice()}
 }
 by('tapHint').textContent=direct?'Talk directly from the line. Your Android assistant gesture still works.':'Use the same floating session as your Android assistant gesture.'
}
function lineOptions(){
 const mode=GenieHost.lineMode(),need=linePermissionNeeded();
 by('tapChoice').hidden=mode==='off';tapChoice();
 by('lineValue').textContent=({off:'Off',home:'Home only',all:'All apps'})[mode]+(need?' · Finish setup':'');
 for(const b of by('lineModes').children){
  b.setAttribute('aria-pressed',b.dataset.line===mode);
  b.onclick=()=>{deviceStory('line_mode');GenieHost.setLineMode(b.dataset.line)}
 }
 by('lineInfo').textContent=mode==='off'?'Use the assistant gesture to talk to Genie.':mode==='home'?'Usage access helps Genie recognize your launcher. No app history is saved or shared.':'The line floats over apps while your phone is unlocked. No usage access is needed.';
 const [label,hint]=({
  assistant:['Set as assistant','Choose Genie under Digital assistant app.'],
  overlay:['Allow display over apps','Choose Genie in Android settings and allow it to appear on top.'],
  usage:['Allow usage access','Select Genie in Usage access and turn on the switch.']
 })[need]||['Done',mode==='off'?'':'Ready. Go to your Home screen to try it.'];
 by('lineNext').textContent=hint;
 by('devicePrimary').textContent=label;
 by('deviceSecondary').textContent='Back';
 by('deviceSecondary').hidden=!need;
 by('deviceSecondary').onclick=()=>window.deviceBack();
 by('devicePrimary').onclick=()=>{
  if(!need)return inChatTask?showDevice('settings'):deviceReady();
  if(need==='assistant')return askRole();
  deviceStory(need==='overlay'?'overlay_open':'usage_open');
  GenieHost.linePermission(need==='overlay')
 }
}
by('chooseLine').onclick=by('lineSetup').onclick=()=>showDevice('line');
function renderShotPreference(){
 const shots=window.waUpload?.screenshotSuggestions;
 if(!inChatTask||!GenieHost.watchScreenshots||!shots)return;
 const row=by('shotEntry'),permission=by('shotAccess'),he=stage.dir==='rtl';
 const allowed=GenieHost.screenshotAccess(),generic=!!GenieHost.screenshotDetection?.();
 const enabled=shots.enabled()&&(allowed||generic);
 row.hidden=false;row.setAttribute('aria-checked',String(enabled));
 row.querySelector('b').textContent=he?'צילום מסך אחרון':'Recent screenshots';
 row.querySelector('small').textContent=enabled?
   (allowed?(he?'תצוגה מקדימה בצ׳אט למשך 90 שניות':'Show a preview in chat for 90 seconds'):
            (he?'הצעה לבחור תמונה אחרי צילום בצ׳אט':'Suggest choosing a photo after a screenshot in chat')):
   (generic||allowed?(he?'כבוי':'Off'):(he?'נדרשת גישה לתמונות לתצוגה מקדימה':'Allow photo access for previews'));
 row.onclick=e=>{
  if(!e.isTrusted)return;
  shots.set(!enabled);
  if(!enabled&&!generic&&!allowed)GenieHost.requestScreenshotAccess();
  renderShotPreference()
 };
 permission.hidden=!enabled||allowed;
 permission.querySelector('b').textContent=he?'הצגת תמונה ממוזערת':'Show a thumbnail';
 permission.querySelector('small').textContent=he?'מתן גישה לתמונות כדי לזהות את צילום המסך האחרון במכשיר':'Allow photo access to find the latest screenshot on this device';
 permission.onclick=e=>{if(e.isTrusted&&!permission.hidden)GenieHost.requestScreenshotAccess()}
}
window.addEventListener('genieScreenshotAccess',renderShotPreference);
function renderUpdatePreference(){
 const row=by('updateEntry');
 if(!inChatTask||!GenieHost.autoUpdates||!GenieHost.setAutoUpdates)return;
 const enabled=GenieHost.autoUpdates(),he=stage.dir==='rtl';
 const app=GenieHost.appRevision(),ui=GenieHost.uiRevision();
 const version=ui>app?'Genie '+app+' · UI '+ui:'Genie '+app;
 row.hidden=false;
 row.setAttribute('aria-checked',String(enabled));
 by('updateHeading').textContent=he?'בדיקה אוטומטית של עדכונים':'Check for updates automatically';
 const automatic=enabled&&GenieHost.developmentUpdates?.();
 by('updateDetail').textContent=!enabled?(he?'כבוי':'Off'):automatic?
  (he?'ב־Wi-Fi ובגלישה סלולרית · התקנה כשג׳יני פנויה':'Wi-Fi and mobile data · Install when idle'):
  (he?'ב־Wi-Fi ובגלישה סלולרית · התקנה בלחיצה':'Wi-Fi and mobile data · Tap to install');
 row.onclick=e=>{if(e.isTrusted)GenieHost.setAutoUpdates(!enabled)};
 const history=by('releaseEntry');
 history.hidden=false;
 history.querySelector('b').textContent=he?'גרסאות ועדכונים':'Releases';
 history.querySelector('small').textContent=version;
 history.querySelector('small').dir='ltr';
 history.onclick=()=>{
  showDevice('ready');
  const restore=()=>{openChatSettings();history.focus({preventScroll:true});storyRoute()};
  if(!window.genieReleases.open(restore))return restore();
  storyRoute()
 }
}
window.installGenieRelease=revision=>GenieHost.installRelease?.(revision);
window.readGenieRelease=revision=>GenieHost.readRelease?.(revision);
window.addEventListener('genieUpdatePreference',renderUpdatePreference);
by('roles').onclick=()=>showDevice('settings');
by('chooseLink').onclick=()=>showDevice('pair');
by('chooseMore').onclick=()=>{if(!inChatTask)deviceReady();by('appPreferences').click()};
by('openDefaults').onclick=()=>GenieHost.select(false);
by('deviceReturn').onclick=()=>window.deviceBack();
by('quickTalk').onclick=()=>toggle('live');
by('deviceChat').onclick=()=>GenieHost.openChat?GenieHost.openChat():by('appChat').click();
by('deviceActions').onclick=()=>by('dailyStudio').click();
window.deviceBack=()=>{
 if(window.genieVideoSettingsBack?.())return true;
 if(window.genieConsent.back())return true;
 if(window.genieReleases.back())return true;
 if(inChatTask&&devicePage!=='ready'){
  if(call)stop();
  else if(devicePage==='line')showDevice('settings');
  else if(devicePage==='pair')showDevice(pairParent);
  else if(devicePage==='settings')showDevice('hub');
  else deviceReady();
  return true
 }
 if(inChatTask&&window.waChat.back())return true;
 if(inAssistant)return overlayBack();
 if(call)stop();
 else if(devicePage==='line')showDevice('settings');
 else if(devicePage==='pair')showDevice(localStorage.getItem(deviceDone)?'settings':'link');
 else if(devicePage==='settings')showDevice(localStorage.getItem(deviceDone)?'ready':'welcome');
 else if(devicePage==='link')showDevice('welcome');
 else if(!by('utilities').hidden)exitUtilities();
 else if(inChatTask)goBack();
 else if(stage.classList.contains('in-chat'))closeMessages();
 else return false;
 return true
};
new MutationObserver(deviceStatus).observe(stage,{attributes:true,attributeFilter:['data-open']});
if(askedRole&&GenieHost.selected())roleState();else showDevice(devicePage);
if(inChatTask){
 stage.append(deviceUI);
 const gear=btn('','waMore',openChatSettings);
 gear.id='welcomeSettings';gear.setAttribute('aria-label','Settings');
 gear.append(by('roles').querySelector('svg').cloneNode(true));
 by('waGate')?.querySelector('.waShell')?.prepend(gear);
 lineArt.wave='M2 12c5 0 4-8 9-8s5 16 9 16l2-1M2 13c4 0 4 5 8 5s5-11 9-11l3 3';
 lineArt.updates='M12 3v12m-5-5 5 5 5-5M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3';
 window.genieReleases.mountOffer(by('waGate')?.querySelector('.waShell'),storyRoute);
 for(const row of deviceUI.querySelectorAll('[data-symbol]')){
  row.prepend(iconEl(row.dataset.symbol,'deviceSymbol'));
  if(row.getAttribute('role')!=='switch')row.append(iconEl('next','deviceChevron'))
 }
 by('assistantEntry').append(iconEl('next','deviceChevron'));
 by('assistantEntry').onclick=()=>showDevice('settings');
 by('linkEntry').onclick=()=>showDevice('pair');
 by('appearanceEntry').onclick=by('chooseMore').onclick;
 by('assistantTools').prepend(iconEl('agents'));
 by('assistantTools').onclick=()=>runQuick({kind:'actions'});
 by('assistantTalk').onclick=()=>toggle('live');
 by('chatAccount').onclick=()=>{
  const welcome=stage.dataset.waScreen==='welcome';
  deviceReady();
  if(welcome)by('waGate').querySelector('button[aria-label="More linking options"]')?.click();
  else window.chatFeeds?.sources()
 };
 // Keep Chat mounted behind settings. An incoming call takes precedence.
 const watchGate=new MutationObserver(()=>{
  if(stage.dataset.waScreen==='calling'&&devicePage!=='ready')deviceReady()
 });
 watchGate.observe(stage,{attributes:true,attributeFilter:['data-wa-screen']});
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&devicePage!=='ready'){
   e.preventDefault();e.stopImmediatePropagation();window.deviceBack()
  }
 },true);
 if(GenieHost.chatAnchor){
  let ticket=0;
  const align=()=>{
   if(ticket||!document.documentElement.hasAttribute('data-chat-cover'))return;
   ticket=requestAnimationFrame(()=>{
    ticket=0;
    const r=line.getBoundingClientRect();
    if(r.height&&innerHeight)GenieHost.chatAnchor((r.top+r.bottom)/2/innerHeight);
    if(line.getAnimations().length)align()
   })
  };
  new MutationObserver(align).observe(document.documentElement,{attributes:true,attributeFilter:['data-chat-cover']});
  new MutationObserver(align).observe(by('glass'),{attributes:true,attributeFilter:['class','data-page']});
  stage.addEventListener('deviceviewport',align);
  line.addEventListener('transitionrun',align)
 }
 // Release the native launch cover after the real destination has layout.
 // Avoid a frame of assistant setup or the demo list before restoring an inbox.
 const opened=new MutationObserver(firstPage);
 function firstPage(){
  if(stage.dataset.waScreen==='loading'||(!stage.hasAttribute('data-wa-screen')&&!stage.classList.contains('in-chat')))return;
  opened.disconnect();
  const until=Number(localStorage.getItem(rolePending));
  const setup=GenieHost.takeSetupPage?.();
  if(until)localStorage.removeItem(rolePending);
  if(devicePage==='ready'&&GenieHost.restoringChat?.()){
   if(until>Date.now()){
    askedRole=true;showDevice('settings');roleState()
   }else if(stage.dataset.waScreen==='welcome'&&(setup===1||setup===2)){
    settingsOrigin=by('welcomeSettings');
    showDevice(setup===1?'hub':'settings')
   }
  }
  requestAnimationFrame(()=>document.fonts.ready.then(()=>requestAnimationFrame(()=>GenieHost.chatReady?.())))
 }
 opened.observe(stage,{attributes:true,attributeFilter:['class','data-wa-screen']});
 if(window.GenieWhatsApp)window.waChat.start();else openMessages();
 firstPage()
}
