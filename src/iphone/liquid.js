// The handset keeps its own appearance. Neither a paired desktop nor
// changes to account preferences should change another device's chrome.
const iphoneAppearance=(()=>{
 const phone=/iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='iPhone'||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1&&Math.min(screen.width,screen.height)<500);
 if(!phone)return {options:()=>[]};
 const key='genie.iphone.appearance.v1',tabs=by('appDock').querySelector('.dockTabs');
 const inbox=by('inbox'),title=by('boxTitle'),shelf=inbox.querySelector('.sourceShelf');
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 let look='liquid',frame=0,drag=null,ignoreClick=false;
 try{
  const saved=localStorage.getItem(key);
  if(saved==='classic'||saved==='frosted')look=saved
 }catch{}
 let enabled=look!=='classic';
 const optics=makeDockOptics(schedule);
 function select(id){
  look=id;enabled=id!=='classic';
  try{localStorage.setItem(key,id)}
  catch{notice(inboxLabel('המראה הוחל לפתיחה זו בלבד','Appearance changed for this session only'))}
  hideMenu();apply();by('inboxMore').focus({preventScroll:true})
 }
 function options(){
  const group=node('div','iphoneLook');
  group.setAttribute('role','group');
  group.setAttribute('aria-label',inboxLabel('מראה','Appearance'));
  for(const [id,name] of [['liquid','Liquid Glass'],['frosted',inboxLabel('זכוכית מט','Frosted')],['classic',inboxLabel('קלאסי','Classic')]]){
   const button=btn(name,'',()=>select(id));
   button.dataset.look=id;
   button.setAttribute('aria-pressed',look===id);
   group.append(button)
  }
  if(look==='liquid'&&optics.solid){
   const hint=node('div','iphoneLookHint');
   hint.textContent=inboxLabel('הגדרות הנגישות באייפון מגבילות את השקיפות.','Your iPhone accessibility settings limit transparency.');
   return [group,hint]
  }
  return [group]
 }
 // The tab under the lens changes visually during a drag. Commit only on
 // release through the original button so the existing navigation owns state.
 const items=()=>[...tabs.querySelectorAll('button[data-dock]')].filter(b=>b.offsetWidth);
 function highlight(button,x=button.offsetLeft){
  tabs.style.setProperty('--lens-x',x+'px');
  tabs.style.setProperty('--lens-width',button.offsetWidth+'px')
 }
 function snap(){
  if(!enabled||drag)return;
  const current=tabs.querySelector('button[aria-current=page]');
  if(current?.offsetWidth)highlight(current)
 }
 // Update the moving map once per frame. The light moves across the
 // curved rim with the finger, in physical coordinates in both directions.
 let paint=0;
 function track(d){
  paint=0;
  if(drag!==d||look!=='liquid'||reduce.matches)return;
  optics.move(d.center);
  tabs.style.setProperty('--glint-x',d.light+'%')
 }
 function lift(d,x){
  if(look!=='liquid'||reduce.matches)return;
  d.center=x;
  d.light=Math.round(18+64*(1-x/d.rect.width*d.scale));
  if(!paint)paint=requestAnimationFrame(()=>track(d))
 }
 function clear(restore=true){
  const d=drag;if(!d)return;
  drag=null;
  if(paint){cancelAnimationFrame(paint);paint=0}
  optics.move(null);tabs.style.removeProperty('--glint-x');
  delete tabs.dataset.sliding;delete tabs.dataset.pressed;
  for(const el of d.keys)el.removeAttribute('data-hovered');
  if(d.key.hasPointerCapture(d.id))d.key.releasePointerCapture(d.id);
  if(restore)snap()
 }
 tabs.addEventListener('pointerdown',e=>{
  if(!enabled||!e.isPrimary||e.button!==0||drag||!menu.hidden)return;
  const key=e.target.closest('button[data-dock]');if(!key)return;
  ignoreClick=false;
  const keys=items(),rect=tabs.getBoundingClientRect(),scale=rect.width/tabs.offsetWidth;
  const slots=keys.map(b=>b.offsetLeft+b.offsetWidth/2);
  drag={keys,key,slots,rect,scale,x:e.clientX,y:e.clientY,id:e.pointerId,over:key,sliding:false};
  key.setPointerCapture(e.pointerId);
  // Give a stationary press the same lens as a drag, without navigating
  // or consuming the native click. Keep the movement threshold for intent.
  if(look==='liquid'){
   tabs.dataset.pressed='';
   key.toggleAttribute('data-hovered',true);
   highlight(key);
   lift(drag,slots[keys.indexOf(key)])
  }
 });
 tabs.addEventListener('pointermove',e=>{
  const d=drag;if(!d||d.id!==e.pointerId)return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  if(!d.sliding&&Math.abs(dx)<7&&Math.abs(dy)<9)return;
  ignoreClick=true;
  if(Math.abs(dy)>d.rect.height||!d.sliding&&Math.abs(dy)>Math.abs(dx))return clear();
  d.sliding=true;tabs.dataset.sliding='';
  const x=Math.max(Math.min(...d.slots),Math.min(Math.max(...d.slots),(e.clientX-d.rect.left)/d.scale));
  const closest=d.slots.reduce((best,v,i)=>Math.abs(v-x)<Math.abs(d.slots[best]-x)?i:best,0);
  d.over=d.keys[closest];
  d.keys.forEach(el=>el.toggleAttribute('data-hovered',el===d.over));
  highlight(d.over,reduce.matches?d.over.offsetLeft:x-d.over.offsetWidth/2);
  lift(d,x)
 });
 tabs.addEventListener('pointerup',e=>{
  const d=drag;if(!d||d.id!==e.pointerId)return;
  const target=d.sliding&&d.over!==tabs.querySelector('[aria-current=page]')?d.over:null;
  const inside=e.clientY>=d.rect.top-14&&e.clientY<=d.rect.bottom+14;
  const commit=target&&inside&&menu.hidden;
  // Never animate the lens back to the old page for a frame on release.
  clear(!commit);
  if(commit){target.click();snap()}
 });
 for(const event of ['pointercancel','lostpointercapture'])tabs.addEventListener(event,e=>{
  if(drag?.id===e.pointerId)clear()
 });
 tabs.addEventListener('click',e=>{
  if(ignoreClick&&e.detail){ignoreClick=false;e.preventDefault();e.stopImmediatePropagation()}
 },true);
 tabs.addEventListener('click',snap);
 // Read geometry outside the scroll path. Hand off at zero opacity so the
 // heading never travels through the conversation selector while shrinking.
 let depth=0,lastY=-1,rim=-1;
 // The highlight follows content travel even after the title has folded.
 // No timers or layout reads. Limit repaint to the dock, in 1% steps.
 function reflect(list){
  if(look!=='liquid'||reduce.matches||optics.solid||document.hidden)return;
  const next=Math.round(50-37*Math.cos(list.scrollTop/130));
  if(next===rim)return;
  rim=next;by('appDock').style.setProperty('--rim-light',next+'%')
 }
 function scroll(){
  reflect(box);
  if(!enabled||!inbox.hasAttribute('data-flow'))return;
  const y=Math.max(0,Math.min(box.scrollTop,depth));
  if(lastY===y)return;
  lastY=y;
  const compact=y>=21;
  const alpha=compact?Math.min(1,(y-21)/29):1-y/21;
  inbox.style.setProperty('--shelf-shift',-y+'px');
  inbox.style.setProperty('--shelf-alpha',Math.min(1,(depth-y)/38));
  inbox.style.setProperty('--title-alpha',alpha);
  inbox.style.setProperty('--title-y',(compact?-51+5*(1-alpha):-y)+'px');
  inbox.toggleAttribute('data-compact-title',compact);
  inbox.toggleAttribute('data-folded',depth-y<2)
 }
 function sync(){
  frame=0;
  if(!enabled)return;
  snap();
  const flow=mode==='inbox'&&!stage.matches('.landscape,.webWide,[data-ime],[data-dock-ime],[data-line-surface]')&&
   !glass.hasAttribute('data-picking')&&stage.deviceLayout?.height>=640;
  inbox.toggleAttribute('data-flow',flow);
  optics.sync();
  const list=by('dockPage').hidden?box:by('dockPage').querySelector(':scope > .pageList');
  if(list)reflect(list);
  if(!flow||!inbox.offsetWidth)return;
  const top=shelf.offsetTop+shelf.offsetHeight;
  depth=Math.max(1,top-inbox.querySelector('.titlebar').offsetTop-55);
  const travel=(stage.dir==='rtl'?-1:1)*((inbox.clientWidth-title.offsetWidth*.52)/2-15);
  inbox.style.setProperty('--title-x',travel+'px');
  inbox.style.setProperty('--list-top',top+'px');
  lastY=-1;
  scroll()
 }
 function schedule(){if(enabled&&!frame)frame=requestAnimationFrame(sync)}
 function apply(){
  clear();
  if(enabled)stage.dataset.liquid=look;else delete stage.dataset.liquid;
  if(look!=='liquid')optics.reset();
  if(enabled)schedule();
  else{
   inbox.removeAttribute('data-flow');inbox.removeAttribute('data-compact-title');inbox.removeAttribute('data-folded');
   tabs.style.removeProperty('--lens-x');tabs.style.removeProperty('--lens-width')
  }
 }
 const size=new ResizeObserver(schedule);
 for(const el of [tabs,title,shelf,by('sourceStrip'),inbox,by('dockPage')])size.observe(el);
 shelf.addEventListener('focusin',()=>{
  if(enabled&&inbox.hasAttribute('data-folded'))box.scrollTop=0
 });
 // Reconcile interrupted navigation, including a rapid back then reopen.
 // Never remount on an ordinary list scroll or a descendant animation.
 for(const name of ['transitionend','transitioncancel']){
  inbox.addEventListener(name,e=>{
   if(e.target===inbox&&e.propertyName==='transform')schedule()
  })
 }
 const change=new MutationObserver(schedule);
 change.observe(glass,{attributes:true,attributeFilter:['data-page','data-picking','class']});
 change.observe(stage,{attributes:true,attributeFilter:['dir','data-line-surface','data-ime','data-dock-ime','data-wa-screen','data-ringing','class']});
 change.observe(by('exitChat'),{attributes:true,attributeFilter:['hidden']});
 change.observe(by('chatInfo'),{attributes:true,attributeFilter:['hidden']});
 change.observe(by('dockPage'),{childList:true,attributes:true,attributeFilter:['hidden']});
 change.observe(tabs,{subtree:true,attributes:true,attributeFilter:['aria-current','hidden']});
 box.addEventListener('scroll',scroll,{passive:true});
 by('dockPage').addEventListener('scroll',e=>{
  if(e.target.matches('.pageList'))reflect(e.target)
 },{passive:true,capture:true});
 reduce.addEventListener('change',()=>{clear();schedule()});
 stage.addEventListener('deviceviewport',()=>{clear();schedule()});
 document.addEventListener('visibilitychange',()=>{clear();schedule()});
 document.fonts?.ready.then(schedule);
 apply();
 function inspect(){
  const current=tabs.querySelector('button[data-hovered]')||tabs.querySelector('[aria-current=page]');
  const style=getComputedStyle(tabs);
  return {look,optics:optics.status(),motion:+!reduce.matches,
   css:+(style.getPropertyValue('--glass-side').trim()==='18px'),
   focus:items().indexOf(current),lens:Math.round(parseFloat(style.getPropertyValue('--lens-x'))||0),
   rim:Math.round(parseFloat(style.getPropertyValue('--rim-light'))||0)}
 }
 return {options,inspect}
})();
