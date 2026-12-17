// Only a trusted Android voice-interaction window enters this path.
function nativePreset(){
 if(GenieHost.preset&&typeof genieCore!=='undefined'&&genieCore)
  GenieHost.preset(JSON.stringify(genieCore.keys.map(k=>style[k])),geniePrefs.volume()/100)
}
nativePreset();
const inAssistant=document.documentElement.hasAttribute('data-assistant');
// Decode only bundled inbox art and both scripts during native preflight.
// A slow or corrupt asset must not hold up an otherwise usable panel.
if(inAssistant){
 const artwork=Object.entries(photos).filter(([k])=>k!=='sun').map(([,src])=>{
  const image=new Image();image.src=src;return image.decode()
 });
 Promise.allSettled([...artwork,document.fonts.load('600 18px Heebo','Genie הודעות')])
}
const separateLine=inAssistant&&!!GenieHost.separateLine?.();
let nativePainting=false;
let overlayRunning=false,overlayTimeout,overlayFrame,overlayRect='';
// Save only unsent drafts across short-lived overlay windows. This stays
// inside the current Android process and never enters the voice transport.
if(inAssistant&&GenieHost.drafts){
 try{
  const pending=new Map(JSON.parse(GenieHost.drafts()));
  for(const chat of chats){
   const text=pending.get(chat.id);
   if(typeof text==='string')chat.draft=text
  }
 }catch{}
}
function retainOverlayDrafts(){
 if(!inAssistant||!GenieHost.keepDrafts)return;
 if(active)active.draft=draft.value;
 GenieHost.keepDrafts(JSON.stringify(chats.filter(t=>t.draft).map(t=>[t.id,t.draft])))
}
window.prepareOverlayHome=()=>{
 if(!inAssistant)return;
 overlayRunning=false;clearTimeout(overlayTimeout);cancelAnimationFrame(overlayFrame);
 // The native window clips the panel. Return its raised voice strip to
 // the same anchor as the resting window during that clip.
 stage.setAttribute('data-home-fold','');
 prepareHome();retainOverlayDrafts()
};
function overlayPanel(){
 return !by('phoneToast').hidden||!floatLayer.hidden||!by('clockAlert').hidden||stage.classList.contains('in-chat')||stage.hasAttribute('data-setup')
}
let previousCover='';
function syncLineCover(){
 if(!nativePainting||!GenieHost.lineCover)return;
 let bounds=[0,0,0,0,0];
 if(!floatLayer.hidden&&floatLayer.hasAttribute('data-expanded')&&!quickSheet.hidden){
  const sheet=quickSheet.getBoundingClientRect(),band=line.getBoundingClientRect();
  const mid=(band.top+band.bottom)/2,scale=stage.getBoundingClientRect().width/390;
  const style=getComputedStyle(quickSheet),mask=style.clipPath;
  let top=0,bottom=0,radius=parseFloat(style.borderTopLeftRadius)||0;
  if(mask.startsWith('inset(')){
   const [edges,round]=mask.slice(6,-1).split(' round ');
   const px=edges.trim().split(/\s+/).map(parseFloat);
   top=px[0];bottom=px[2]??top;radius=parseFloat(round)||radius
  }
  bounds=[sheet.left,sheet.top+top*scale-mid,sheet.right,sheet.bottom-bottom*scale-mid,radius*scale]
   .map(n=>n/innerWidth)
 }
 const key=bounds.join('/');
 if(key!==previousCover){GenieHost.lineCover(...bounds);previousCover=key}
}
function syncOverlay(){
 if(!inAssistant||!overlayRunning)return;
 clearTimeout(overlayTimeout);
 cancelAnimationFrame(overlayFrame);
 overlayFrame=requestAnimationFrame(()=>{
  if(!overlayRunning)return;
  const panel=overlayPanel(),box=line.getBoundingClientRect();
  const top=box.top/innerHeight,end=box.bottom/innerHeight;
  const next=[top,end,panel].join('/');
  if(separateLine){
   const paint=!!call&&!stage.hasAttribute('data-setup')&&!stage.hasAttribute('data-home-fold');
   if(nativePainting!==paint){
    nativePainting=paint;stage.toggleAttribute('data-native-strip',paint);GenieHost.displayLine(paint)
   }
  }
  syncLineCover();
  if(overlayRect!==next&&end>top){
   overlayRect=next;GenieHost.overlayBounds(top,end,panel)
  }
  if(!call&&!panel&&by('phoneToast').hidden){
   overlayTimeout=setTimeout(()=>{
    if(overlayRunning&&!call&&!overlayPanel()&&by('phoneToast').hidden)GenieHost.dismissOverlay()
   },460)
  }
 })
}
function beginOverlay(anchor){
 if(!inAssistant||overlayRunning)return;
 deviceAnchor=Math.max(.09,Math.min(.94,Number(anchor)||.83));
 sizeDevice();
 overlayRunning=true;overlayRect='';
 showDevice('ready');
 stage.setAttribute('data-anchored','');
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(overlayRunning)GenieHost.overlayPainted?.()
 }));
 const warm=GenieHost.warm?.();
 toggle('live').catch(()=>failDevice('connection'));
 if(warm){amount=1;opened=clock()-1}
 syncOverlay()
}
function endOverlay(){
 stage.removeAttribute('data-home-fold');
 retainOverlayDrafts();
 stage.removeAttribute('data-anchored');
 overlayRunning=false;clearTimeout(overlayTimeout);cancelAnimationFrame(overlayFrame);
 if(call)stop();
 if(visibleTool)hideUtilities();
 if(stage.classList.contains('in-chat'))closeMessages();
 if(devicePage!=='ready')showDevice('ready');
 by('phoneToast').hidden=true;amount=0;deviceFault='';reportLinkHealth()
}
function overlayBack(){
 if(devicePage!=='ready'){showDevice('ready');return true}
 if(floatLayer.hasAttribute('data-expanded')){collapseSheet();return true}
 if(widgetOpen()){foldWidget();return true}
 if(visibleTool){exitUtilities();return true}
 if(stage.classList.contains('in-chat')){closeMessages();return true}
 if(call){stop();return true}
 return false
}
if(inAssistant){
 const changed=new MutationObserver(syncOverlay);
 for(const el of [stage,floatLayer,by('clockAlert'),by('phoneToast')])
  changed.observe(el,{attributes:true,attributeFilter:['hidden','data-open','data-setup','class','data-compact','data-expanded','data-motion','data-leaving']});
 window.addEventListener('resize',syncOverlay);
 line.addEventListener('transitionend',syncOverlay);
 if(separateLine){
  // Keyboard, expanding composer and manually relocated line can all
  // change the anchor without changing the viewport dimensions.
  new ResizeObserver(syncOverlay).observe(line);
  const observe=new MutationObserver(syncOverlay);
  observe.observe(stage,{attributes:true,attributeFilter:['style','data-ime','data-home-fold','data-gc']});
  observe.observe(by('glass'),{attributes:true,attributeFilter:['class','data-page']});
  line.addEventListener('transitionrun',()=>{
   function follow(){
    if(!overlayRunning)return;
    syncOverlay();
    if(line.getAnimations().length)requestAnimationFrame(follow)
   }
   requestAnimationFrame(follow)
  })
 }
}

// Chat never hosts a utility view. Deliver the normalized request to a
// temporary assistant window and carry the actual result back to this call.
const chatToolRequests=new Map();
let nextChatTool=0;
function sendChatTool(args){
 const id=++nextChatTool;
 const unavailable={status:'cancelled',summary:'החלון נסגר או אינו זמין.'};
 return new Promise(resolve=>{
  const finish=result=>{
   clearTimeout(timer);chatToolRequests.delete(id);resolve(result||unavailable)
  };
  const timer=setTimeout(()=>finish(null),14500);
  chatToolRequests.set(id,finish);
  try{
   if(!GenieHost.showTool)return finish(null);
   if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
   GenieHost.showTool(id,JSON.stringify({id,args}))
  }catch{finish(null)}
 })
}
function resolveChatTool(data){
 if(!inChatTask)return;
 const i=data.indexOf('\n'),id=Number(data.slice(0,i));
 const finish=chatToolRequests.get(id);
 if(finish)try{finish(JSON.parse(data.slice(i+1)))}catch{finish(null)}
}
async function receiveChatTool(data){
 if(!inAssistant||call)return;
 const {id,args}=JSON.parse(data);
 if(!Number.isSafeInteger(id)||!Object.hasOwn(dailyLabels,args?.kind)||args.kind==='message')return;
 overlayRunning=true;overlayRect='';
 showDevice('ready');
 let result;
 try{result=await runQuick(args)}catch{result={status:'error',summary:'לא ניתן לפתוח את הפעולה.'}}
 GenieHost.toolResult(id,JSON.stringify(result||null));
 syncOverlay()
}
