// Only a trusted Android voice-interaction window enters this path.
const inAssistant=document.documentElement.hasAttribute('data-assistant');
let overlayRunning=false,overlayTimeout,overlayFrame,overlayRect='';
function overlayPanel(){
 return !by('phoneToast').hidden||!floatLayer.hidden||!by('clockAlert').hidden||stage.classList.contains('in-chat')||stage.hasAttribute('data-setup')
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
 const ratio=Math.max(.09,Math.min(.94,Number(anchor)||.83));
 stage.style.setProperty('--anchor',100*ratio+'%');
 stage.style.setProperty('--center-offset',((.5-Math.min(.8305085,Math.max(.46,ratio)))*H)+'px');
 overlayRunning=true;overlayRect='';
 showDevice('ready');
 toggle('live').catch(()=>failDevice('connection'));
 syncOverlay()
}
function endOverlay(){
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
  changed.observe(el,{attributes:true,attributeFilter:['hidden','data-open','data-setup','class','data-compact','data-expanded']});
 window.addEventListener('resize',syncOverlay);
 line.addEventListener('transitionend',syncOverlay)
}
