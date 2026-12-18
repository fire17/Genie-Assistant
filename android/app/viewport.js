// The renderer uses 390 design units. Only width sets the uniform scale.
// Android reports physical pixels. Subtract the keyboard once, including
// WebViews which already shortened their visual or layout viewport.
let deviceFrame=null,deviceAnchor=Y/H,lastDeviceLayout;
window.deviceInsets=(width,height,top,bottom,ime,left=0,right=0,anchor=-1)=>{
 deviceFrame={width,height,top,bottom,ime,left,right,anchor};
 sizeDevice()
};
function sizeDevice(){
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
 // Keep the web dock spacing, including the gesture area. On short displays
 // move the line up only far enough to clear the dock or compact card.
 const dock=height-foot-(typing?121:Math.max(118, H-Y-foot));
 const card=Math.min(Math.max(head+free*.46,idle),height-foot-Math.max(134,H-Y-foot));
 const lineY=inAssistant?card:Math.min(dock,height-foot-134);
 // Resize, visualViewport and the IME callback may all describe the
 // same frame. Publish each distinct geometry exactly once.
 const signature=[ratio,left,height,head,foot,free,dock,idle,lineY,typing].join('/');
 if(signature===lastDeviceLayout)return;
 lastDeviceLayout=signature;
 const values={
  '--ratio':ratio,'--device-left':left+'px','--device-width':width+'px',
  '--view-height':height+'px','--content-top':Math.max(44,head+7)+'px',
  '--safe-end':foot+'px','--usable':free+'px','--dock-space':(height-dock)+'px',
  '--anchor':idle*ratio+'px','--dock-y':dock*ratio+'px','--widget-y':lineY*ratio+'px',
  '--center-y':(head+free/2)+'px',
  '--safe-head':head+'px','--inbox-height':(dock-13)+'px'
 };
 for(const [key,value] of Object.entries(values))if(stage.style.getPropertyValue(key)!==String(value))stage.style.setProperty(key,value);
 stage.deviceLayout={height,head,foot,typing,dock};
 stage.toggleAttribute('data-ime',typing);
 stage.dispatchEvent(new Event('deviceviewport'));
 if(inAssistant)syncOverlay()
}
sizeDevice();
window.addEventListener('resize',sizeDevice);
window.visualViewport?.addEventListener('resize',sizeDevice);
