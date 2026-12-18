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
opalRibbon();
const deviceUI=by('deviceUI'),deviceDone='genie.assistant.onboarded';
const inChatTask=!!GenieHost.chatTask?.();
let devicePage=inAssistant||inChatTask||localStorage.getItem(deviceDone)?'ready':'welcome',askedRole=false;
// Changing Android's assistant can recreate the activity while Settings is on
// top. Keep just the pending step. A chat or overlay must never consume it.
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
}
function storyRoute(){
 // The two setup flows report their own fine-grained screens.
 if(devicePage==='pair'||stage.hasAttribute('data-wa-screen'))return;
 if(devicePage!=='ready'){
  if(['welcome','link','settings','line'].includes(devicePage))deviceStory(devicePage,'screen');
  return
 }
 if(!floatLayer.hidden&&floatPill.hidden){
  const tool=floatLayer.dataset.tool;
  if(['settings','actions','agenda','timer','alarm','event','reminder','message','weather','app','calculator'].includes(tool)){
   deviceStory(tool==='settings'?'preferences':tool,'screen');return
  }
 }
 if(stage.classList.contains('in-chat')){
  const section=glass.dataset.page;
  if(['projects','wishes','calls'].includes(section))deviceStory(section,'screen');
  else deviceStory(glass.classList.contains('thread')?'thread':'inbox','screen')
 }else if(!inChatTask)deviceStory(inAssistant?'assistant':'ready','screen')
}
if(GenieHost.story){
 const route=new MutationObserver(storyRoute);
 for(const [element,attributeFilter] of [[stage,['class','data-wa-screen']],[deviceUI,['data-page']],
   [glass,['class','data-page']],[floatLayer,['hidden','data-tool']],[floatPill,['hidden']]])
  route.observe(element,{attributes:true,attributeFilter})
}
function askRole(){
 if(devicePage==='welcome')localStorage.setItem(rolePending,String(Date.now()+600000));
 deviceStory('role_open');askedRole=true;GenieHost.select(true)
}
function deviceReady(){
 if(!inAssistant)localStorage.setItem(deviceDone,'1');showDevice('ready')
}
function showDevice(page){
 if(page!=='welcome'&&devicePage==='welcome')localStorage.removeItem(rolePending);
 if(contact&&page!=='pair')closePhoneLink();
 if(page!=='ready'&&call)stop();
 by('deviceSecondary').hidden=false;by('devicePrimary').disabled=false;
 devicePage=page;
 deviceUI.dataset.page=page;
 deviceUI.scrollTop=0;
 const ready=page==='ready',detail=page==='settings'||page==='pair'||page==='line',selected=GenieHost.selected();
 stage.toggleAttribute('data-setup',!ready);
 by('wordmark').hidden=detail;
 by('deviceReturn').hidden=!detail;
 by('roles').hidden=detail;
 by('deviceRows').hidden=page!=='settings';
 by('lineForm').hidden=page!=='line';
 by('lineSetup').hidden=true;
 by('pairForm').hidden=page!=='pair';
 by('opalArt').hidden=detail;
 by('quickTalk').hidden=by('deviceShortcuts').hidden=!ready;
 by('deviceBottom').hidden=ready||page==='settings';
 const content={
  welcome:['Welcome to Genie','Choose Genie under Digital assistant app in Android settings. Your home screen stays the same.',selected?'Continue':'Set as assistant','Maybe later'],
  link:['Genie Link','Share a private code with Genie to enable Realtime voice. You can also do this later in Settings.','Show my code','Skip for now'],
  settings:['Settings',''],
  line:['Magic line','Tap to talk. Drag the light up or down to place it above your dock.'],
  pair:['Genie Link',''],
  ready:['What’s on your mind?',selected?'Your default digital assistant':'Genie is ready']
 }[page];
 for(const [i,id] of ['deviceHeadline','deviceCopy','devicePrimary','deviceSecondary'].entries())by(id).textContent=content[i]||'';
 by('roleValue').textContent=selected?'Genie is the default':'Choose Genie as the default';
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
 if(page==='settings')renderPresence();
 if(ready){
  deviceStatus();
  if(!inAssistant)requestAnimationFrame(()=>{if(devicePage==='ready'&&!call)GenieHost.pinChat?.(false)})
 }
}
function roleState(){
 if(askedRole&&GenieHost.selected()){
  askedRole=false;localStorage.removeItem(rolePending);deviceStory('role_ok');
  if(devicePage==='welcome'){showDevice('link');return}
 }
 if(devicePage!=='pair')showDevice(devicePage)
}
function deviceStatus(){
 reportLinkHealth();
 if(devicePage!=='ready')return;
 if(inAssistant){syncOverlay();return}
 deviceUI.toggleAttribute('data-live',!!call);
 by('lineSetup').hidden=!!call||!linePermissionNeeded();
 by('quickTalk').textContent=call?'Tap the light to end':'Tap the light to talk';
 by('deviceHeadline').textContent=call?(call.ready?(call.generating?'Speaking…':'Listening…'):'Connecting…'):'What’s on your mind?';
 const errors={mic:'Allow microphone access in Android settings.',pair:'Pair again in Settings → Genie Link.',auth:'Voice access expired. Pair again in Settings → Genie Link.',unavailable:'Speech recognition is unavailable. Pair in Settings → Genie Link.'};
 by('deviceCopy').textContent=deviceFault?(errors[deviceFault]||'Voice connection failed. Tap the light to retry.'):GenieHost.sharingHealth()?'Sharing diagnostics · Settings to stop':GenieHost.paired()?'Realtime 2.1 · APIPlan':deviceLinked?'Connected to Android Lab':'Android voice · Settings for Realtime';
}
function linePermissionNeeded(){
 const mode=GenieHost.lineMode();
 if(mode==='off')return '';
 if(!GenieHost.selected())return 'assistant';
 if(!GenieHost.overlayAllowed())return 'overlay';
 return mode==='home'&&!GenieHost.homeAccess()?'usage':''
}
function tapChoice(){
 const direct=GenieHost.directTap();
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
  if(!need)return deviceReady();
  if(need==='assistant')return askRole();
  deviceStory(need==='overlay'?'overlay_open':'usage_open');
  GenieHost.linePermission(need==='overlay')
 }
}
by('chooseLine').onclick=by('lineSetup').onclick=()=>showDevice('line');
by('roles').onclick=()=>showDevice('settings');
by('chooseLink').onclick=()=>showDevice('pair');
by('chooseMore').onclick=()=>{deviceReady();by('appPreferences').click()};
by('openDefaults').onclick=()=>GenieHost.select(false);
by('deviceReturn').onclick=()=>window.deviceBack();
by('quickTalk').onclick=()=>toggle('live');
by('deviceChat').onclick=()=>GenieHost.openChat?GenieHost.openChat():by('appChat').click();
by('pinChat').onclick=()=>GenieHost.pinChat?.(true);
by('deviceActions').onclick=()=>by('dailyStudio').click();
window.deviceBack=()=>{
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
 document.documentElement.setAttribute('data-chat-task','');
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
 if(window.GenieWhatsApp)window.waChat.start();else openMessages()
}
