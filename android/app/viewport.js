// In portrait preserve the phone's 390-unit design. In landscape add columns
// of usable space at normal density instead of magnifying the portrait page.
// Android reports physical pixels. Subtract the keyboard once, including
// WebViews which already shortened their visual or layout viewport.
let deviceFrame=null,deviceAnchor=Y/H,lastDeviceLayout;
// The room adopts new window bounds immediately. Keep the line and its
// touch target on that same frame so they never sweep across chat controls.
let lineFrame=0;
function alignLineNow(){
 if(lineFrame)cancelAnimationFrame(lineFrame);
 for(const el of [by('stripe'),by('voiceStrip')])el.style.transition='none';
 lineFrame=requestAnimationFrame(()=>{
  lineFrame=requestAnimationFrame(()=>{
   lineFrame=0;
   if(!stage.imeSliding)for(const el of [by('stripe'),by('voiceStrip')])el.style.removeProperty('transition')
  })
 })
}
// During a native IME animation keep the stage geometry unchanged. Only
// move the shared composer art and Magic Line. A media thread rendered by
// Chromium changes one local box instead of reflowing the entire stage.
function followKeyboard(f){
 const previous=stage.deviceLayout;
 const history=by('history'),room=by('room'),tray=by('composeArea');
 if(!previous||!deviceFrame||!history||!room||!tray||
    !by('glass').matches('.thread[data-page=chat]')||!by('chatInfo').hidden||
    f.width!==deviceFrame.width||f.height!==deviceFrame.height||
    f.left!==deviceFrame.left||f.right!==deviceFrame.right)return false;
 if(!stage.imeSliding){
  const native=history.getAttribute('data-platform-paint')==='all';
  stage.imeSliding={native,pinned:history.scrollHeight-history.clientHeight-history.scrollTop<4,
   initial:threadBottom(previous.foot),
   shift:parseFloat(by('stripe').style.getPropertyValue('--threadShift'))||0,
   ratio:parseFloat(stage.style.getPropertyValue('--ratio'))||1};
  for(const el of [by('stripe'),by('voiceStrip')])el.style.transition='none'
 }
 const travel=stage.imeSliding;
 const unit=innerWidth/f.width/previous.ratio;
 const end=threadBottom(Math.max(f.ime,f.bottom)*unit);
 const delta=travel.initial-end;
 if(travel.native){
  tray.style.translate='0 '+delta+'px';
 }
 else{
  room.style.height=(previous.height-previous.foot+delta)+'px';
  if(travel.pinned)history.scrollTop=history.scrollHeight
 }
 const shift=(travel.shift+delta*travel.ratio)+'px';
 for(const el of [by('stripe'),by('voiceStrip')])el.style.setProperty('--threadShift',shift);
 return true
}
window.deviceInsets=(width,height,top,bottom,ime,left=0,right=0,anchor=-1,tracking=false)=>{
 const next={width,height,top,bottom,ime,left,right,anchor};
 if(tracking&&followKeyboard(next))return;
 const travel=stage.imeSliding;
 const changing=!!travel||!!stage.deviceLayout?.typing!==(ime>bottom);
 if(changing)alignLineNow();
 if(travel){
  stage.imeSliding=null;lastDeviceLayout=null;
  by('composeArea').style.removeProperty('translate');
  by('room').style.removeProperty('height');
 }
 deviceFrame=next;
 sizeDevice(!!travel);
 if(travel){
  const history=by('history');
  if(travel.pinned)history.scrollTop=history.scrollHeight;
  stage.dispatchEvent(new Event('imeend'))
 }
};
// A rotation changes wrap points throughout a long thread. Find the first
// visible row in logarithmic time, then restore its relative reading position.
// Keep this off the resize path of ordinary keyboard animation frames.
function reflowAnchor(previous){
 if(!stage.classList.contains('in-chat'))return;
 const list=stage.hasAttribute('data-peer')?stage.querySelector('#agentPanel :is(.gcStream,.prStream)'):
  glass.dataset.page==='chat'?by(glass.classList.contains('thread')?'history':'contacts'):null;
 if(!list||!list.clientHeight)return;
 if(list.id!=='contacts'&&list.scrollHeight-list.scrollTop-list.clientHeight<4)
  return ()=>{list.scrollTop=list.scrollHeight};
 if(list.scrollTop<1)return;
 const rows=(list.id==='contacts'?by('chatRows'):list).children;
 const top=list.getBoundingClientRect().top;
 let start=0,end=rows.length;
 while(start<end){
  const mid=(start+end)>>>1;
  if(rows[mid].getBoundingClientRect().bottom<=top)start=mid+1;else end=mid
 }
 const row=rows[start];
 if(!row)return;
 const r=row.getBoundingClientRect();
 if(!r.height)return;
 const fraction=Math.max(0,(top-r.top)/r.height),gap=Math.max(0,r.top-top)/previous.ratio;
 return ()=>{
  if(!row.isConnected)return;
  const now=row.getBoundingClientRect(),ratio=stage.deviceLayout.ratio;
  if(now.height)list.scrollTop+=(now.top-list.getBoundingClientRect().top+fraction*now.height)/ratio-gap
 }
}
function sizeDevice(settling=false){
 if(stage.imeSliding)return;
 const f=deviceFrame,v=window.visualViewport;
 if(!innerWidth||!innerHeight)return;
 const unit=f?innerWidth/f.width:1;
 const full=f?f.height*unit:innerHeight;
 const top=(f?.top||0)*unit,bottom=(f?.bottom||0)*unit,ime=(f?.ime||0)*unit;
 const left=(f?.left||0)*unit,right=(f?.right||0)*unit;
 const width=innerWidth-left-right,landscape=innerWidth>full;
 const ratio=landscape?Math.min(1,width/W):width/W;
 if(ratio<=0)return;
 const visible=Math.min(innerHeight,v&&v.scale===1?v.height:innerHeight,full-ime);
 const typing=ime>bottom||full-visible>bottom+1;
 const edge=Math.max(top,Math.min(visible,full-bottom));
 // The Lab modal is in the browser top layer, outside the scaled stage.
 if(window.genieLab){
  for(const [side,px] of Object.entries({top,bottom:Math.max(0,innerHeight-edge),left,right})){
   const prop='--lab-'+side;
   if(document.body.style.getPropertyValue(prop)!==px+'px')document.body.style.setProperty(prop,px+'px')
  }
 }
 const height=innerHeight/ratio,head=top/ratio,foot=(innerHeight-edge)/ratio;
 const free=(edge-top)/ratio;
 const physical=f&&Math.abs(f.width/devicePixelRatio-innerWidth)<1?1/devicePixelRatio:unit;
 const idle=(f?.anchor>=0?f.anchor*physical:top+deviceAnchor*(full-top-bottom))/ratio;
 // The keyboard replaces the dock. Its top edge is already in the visible
 // viewport, including when Android resized the WebView instead of overlaying it.
 const dock=landscape?edge/ratio-(typing?10:60):typing?keyboardDock(edge/ratio):height-Math.max(31,foot+7)-46-threadGap;
 const home=typing?edge/ratio:height-foot-Math.max(118,H-Y-foot);
 const card=Math.min(Math.max(head+free*.46,idle),height-foot-Math.max(134,H-Y-foot));
 const lineY=inAssistant?card:Math.min(home,height-foot-134);
 // Resize, visualViewport and the IME callback may all describe the
 // same frame. Publish each distinct geometry exactly once.
 const signature=[width,landscape,ratio,left,right,height,head,foot,free,dock,idle,lineY,typing].join('/');
 if(signature===lastDeviceLayout)return;
 lastDeviceLayout=signature;
 const previous=stage.deviceLayout;
 if(previous&&glass.classList.contains('thread')&&
    (previous.height!==height||previous.ratio!==ratio||previous.dock!==dock))alignLineNow();
 // Capture the anchor before changing inherited geometry. Animated insets
 // already captured the initial anchor and restore it in deviceInsets.
 const history=by('history');
 const pinHistory=settling!==true&&!!history&&glass.classList.contains('thread')&&
  history.scrollHeight-history.scrollTop-history.clientHeight<4;
 const restore=previous&&(previous.landscape!==landscape||Math.abs(previous.width-width/ratio)>1)
  ?reflowAnchor(previous):null;
 const values={
  '--view-width':width/ratio+'px',
  '--ratio':ratio,'--device-left':left+'px','--device-right':right+'px','--device-width':width+'px',
  '--view-height':height+'px','--content-top':(landscape?head+3:Math.max(44,head+7))+'px',
  '--safe-end':foot+'px','--usable':free+'px','--dock-space':(height-dock)+'px',
  '--anchor':idle*ratio+'px','--home-y':home*ratio+'px',
  '--dock-y':dock*ratio+'px','--widget-y':lineY*ratio+'px',
  '--center-y':(head+free/2)+'px',
  '--safe-head':head+'px','--inbox-height':Math.max(0,dock-(landscape?9:threadGap))+'px'
 };
 for(const [key,value] of Object.entries(values))if(stage.style.getPropertyValue(key)!==String(value))stage.style.setProperty(key,value);
 stage.deviceLayout={height,head,foot,typing,dock,ratio,landscape,width:width/ratio};
 stage.classList.toggle('landscape',landscape);
 stage.toggleAttribute('data-ime',typing);
 restore?.();
 stage.dispatchEvent(new CustomEvent('deviceviewport',{detail:{pinHistory}}));
 if(inAssistant)syncOverlay()
}
sizeDevice();
window.addEventListener('resize',sizeDevice);
window.visualViewport?.addEventListener('resize',sizeDevice);
