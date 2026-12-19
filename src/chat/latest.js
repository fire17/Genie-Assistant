// One control for message history, standalone feeds and paired agents.
// Keep the whole badge and the extra touch padding inside the native layer.
lineArt.jumpLatest='M6.5 5.5 12 11l5.5-5.5M6.5 12.5 12 18l5.5-5.5';
function latestButton(history,field){
 function go(){
  if(jump.hidden||!history.isConnected)return;
  history.scrollTo({top:history.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 }
 let touch=null,handled=false;
 const jump=btn('','waCatchUp',e=>{
  // Keep keyboard, accessibility, mouse and native click activation.
  if(!handled||!e.detail)go()
 });
 jump.hidden=true;
 const count=node('bdi','waPending');
 count.hidden=true;
 jump.append(iconEl('jumpLatest','waDown'),count);
 jump.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  handled=false;
  touch=e.pointerType==='touch'?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
  if(document.activeElement===field)e.preventDefault()
 });
 // Chromium can consume the click to stop a fling even when it delivers
 // both pointer events. Treat a stationary release as one tap in that case.
 function moved(e){
  return Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>10
 }
 jump.addEventListener('pointermove',e=>{
  if(touch?.id===e.pointerId&&moved(e)){touch=null;handled=true}
 });
 jump.addEventListener('pointercancel',e=>{
  if(touch?.id===e.pointerId){touch=null;handled=true}
 });
 jump.addEventListener('pointerup',e=>{
  if(touch?.id!==e.pointerId)return;
  const tap=!moved(e);
  touch=null;handled=true;
  if(tap)requestAnimationFrame(go)
 });
 function update(gap,n=0,description=''){
  const hidden=gap<36||(!n&&gap<Math.min(history.clientHeight*.6,210));
  if(jump.hidden!==hidden)jump.hidden=hidden;
  if(hidden)return;
  const text=n>99?'99+':n?String(n):'';
  if(count.textContent!==text)count.textContent=text;
  if(count.hidden===!!n)count.hidden=!n;
  const label=stage.dir==='ltr'?'Jump to latest':'להודעות האחרונות';
  const name=description?label+' · '+description:label;
  if(jump.getAttribute('aria-label')!==name)jump.setAttribute('aria-label',name)
 }
 return {jump,update}
}
