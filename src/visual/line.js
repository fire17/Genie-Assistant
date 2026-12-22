// The host owns one canvas. The content below it owns its own geometry.
// Keep measurement independent of the list that consumes the available space.
function mountLineSurface(stage,content,onLeave,keepOpen=()=>false,anchor=null){
 const lifetime=new AbortController(),{signal}=lifetime;
 let height=-1;
 function sync(){
  if(signal.aborted||!content.isConnected)return;
  let next=content.offsetHeight;
  if(anchor){
   const rect=stage.getBoundingClientRect(),line=anchor.getBoundingClientRect();
   if(!rect.height||!line.height)return;
   next=Math.round((rect.bottom-line.top-line.height/2)*stage.offsetHeight/rect.height)
  }
  if(next===height)return;
  height=next;
  stage.style.setProperty('--line-height-px',height+'px')
 }
 const resize=new ResizeObserver(sync);
 stage.setAttribute('data-line-surface','');
 sync();
 resize.observe(content,{box:'border-box'});
 if(anchor){
  resize.observe(stage);
  for(const child of anchor.parentElement.children)resize.observe(child,{box:'border-box'})
 }
 // The surface can permit interaction with a displayed host control.
 // Only the host chooses the exceptions. The model cannot expand them.
 function outside(e){
  if(!content.contains(e.target)&&!keepOpen(e))onLeave()
 }
 stage.addEventListener('pointerdown',outside,{capture:true,signal});
 stage.addEventListener('click',outside,{capture:true,signal});
 return ()=>{
  if(signal.aborted)return;
  lifetime.abort();
  resize.disconnect();
  stage.removeAttribute('data-line-surface');
  stage.style.removeProperty('--line-height-px')
 }
}
