// One control for message history, standalone feeds and paired agents.
// Keep the whole badge and the extra touch padding inside the native layer.
lineArt.jumpLatest='M6.5 5.5 12 11l5.5-5.5M6.5 12.5 12 18l5.5-5.5';
function latestButton(history,field){
 const jump=btn('','waCatchUp',()=>{
  if(jump.hidden||!history.isConnected)return;
  history.scrollTo({top:history.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 });
 jump.hidden=true;
 const count=node('bdi','waPending');
 count.hidden=true;
 jump.append(iconEl('jumpLatest','waDown'),count);
 jump.addEventListener('pointerdown',e=>{
  if(e.isPrimary&&e.button===0&&document.activeElement===field)e.preventDefault()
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
