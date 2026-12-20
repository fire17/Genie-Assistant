// The renderer uses 390 design units. Only width sets the uniform scale.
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
 const unit=390/(f.width-f.left-f.right);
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
function sizeDevice(settling=false){
 if(stage.imeSliding)return;
 const f=deviceFrame,v=window.visualViewport;
 if(!innerWidth||!innerHeight)return;
 const unit=f?innerWidth/f.width:1;
 const full=f?f.height*unit:innerHeight;
 const top=(f?.top||0)*unit,bottom=(f?.bottom||0)*unit,ime=(f?.ime||0)*unit;
 const left=(f?.left||0)*unit,right=(f?.right||0)*unit;
 const width=innerWidth-left-right,ratio=width/W;
 if(ratio<=0)return;
 const visible=Math.min(innerHeight,v&&v.scale===1?v.height:innerHeight,full-ime);
 const typing=ime>bottom||full-visible>bottom+1;
 const edge=Math.max(top,Math.min(visible,full-bottom));
 const height=innerHeight/ratio,head=top/ratio,foot=(innerHeight-edge)/ratio;
 const free=(edge-top)/ratio;
 const physical=f&&Math.abs(f.width/devicePixelRatio-innerWidth)<1?1/devicePixelRatio:unit;
 const idle=(f?.anchor>=0?f.anchor*physical:top+deviceAnchor*(full-top-bottom))/ratio;
 // The keyboard replaces the dock. Its top edge is already in the visible
 // viewport, including when Android resized the WebView instead of overlaying it.
 const dock=typing?keyboardDock(edge/ratio):emptyThreadLine(height,foot);
 const home=typing?edge/ratio:height-foot-Math.max(118,H-Y-foot);
 const card=Math.min(Math.max(head+free*.46,idle),height-foot-Math.max(134,H-Y-foot));
 const lineY=inAssistant?card:Math.min(home,height-foot-134);
 // Resize, visualViewport and the IME callback may all describe the
 // same frame. Publish each distinct geometry exactly once.
 const signature=[ratio,left,height,head,foot,free,dock,idle,lineY,typing].join('/');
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
 const values={
  '--ratio':ratio,'--device-left':left+'px','--device-right':right+'px','--device-width':width+'px',
  '--view-height':height+'px','--content-top':Math.max(44,head+7)+'px',
  '--safe-end':foot+'px','--usable':free+'px','--dock-space':(height-dock)+'px',
  '--anchor':idle*ratio+'px','--home-y':home*ratio+'px',
  '--dock-y':dock*ratio+'px','--widget-y':lineY*ratio+'px',
  '--center-y':(head+free/2)+'px',
  '--safe-head':head+'px','--inbox-height':(dock-threadGap)+'px'
 };
 for(const [key,value] of Object.entries(values))if(stage.style.getPropertyValue(key)!==String(value))stage.style.setProperty(key,value);
 stage.deviceLayout={height,head,foot,typing,dock,ratio};
 stage.toggleAttribute('data-ime',typing);
 stage.dispatchEvent(new CustomEvent('deviceviewport',{detail:{pinHistory}}));
 if(inAssistant)syncOverlay()
}
sizeDevice();
window.addEventListener('resize',sizeDevice);
window.visualViewport?.addEventListener('resize',sizeDevice);
