// One control for message history, standalone feeds and paired agents.
// Keep the whole badge and the extra touch padding inside the native layer.
lineArt.jumpLatest='M6.5 5.5 12 11l5.5-5.5M6.5 12.5 12 18l5.5-5.5';
const latestUnreadLabel=n=>stage.dir==='ltr'?
 (n===1?'1 unread message':n+' unread messages'):(n===1?'הודעה אחת שלא נקראה':n+' הודעות שלא נקראו');
function latestButton(history,field,returnToTail){
 function go(){
  if(jump.hidden||!history.isConnected)return;
  if(returnToTail?.())return;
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
 function update(gap,n=0){
  const hidden=gap<36||(!n&&gap<Math.min(history.clientHeight*.6,210));
  if(jump.hidden!==hidden)jump.hidden=hidden;
  const text=n?String(n):'';
  if(count.textContent!==text)count.textContent=text;
  if(count.hidden===!!n)count.hidden=!n;
  if(hidden)return;
  const label=stage.dir==='ltr'?'Jump to latest':'להודעות האחרונות';
  const name=n?label+' · '+latestUnreadLabel(n):label;
  if(jump.getAttribute('aria-label')!==name)jump.setAttribute('aria-label',name)
 }
 return {jump,update}
}

// Agent windows can discard old rows as replies arrive. Preserve the visible
// message and its offset, rather than a scrollTop relative to the old window.
// Only the room's bounded render window is referenced, never message contents.
function latestTracker(history,field,seen,inspectVisible,pagesMode,exposed){
 const {jump,update}=latestButton(history,field,pagesMode?.latest),pending=new Map();
 const gap=()=>history.scrollHeight-history.clientHeight-history.scrollTop;
 const key=row=>row?.dataset.id?(row.classList.contains('mine')?'m':'r')+row.dataset.id:'';
 let frame=0,closed=false,atEnd=true,lastTop=0,findAnchor=null;
 const visible=()=>!closed&&!findAnchor&&!document.hidden&&history.isConnected&&!history.inert&&(!exposed||exposed())&&history.clientHeight>0;
 function queueTail(until,limit=Infinity){
  const added=[];
  for(let el=history.lastElementChild;el&&key(el)!==until&&added.length<limit;el=el.previousElementSibling)
   if(el.classList.contains('received')&&el.dataset.id)added.push(el);
  for(let i=added.length-1;i>=0;i--)pending.set(key(added[i]),added[i])
 }
 function openAt(target,unread){
  // Seed only already-unread incoming replies. Set this before the first
  // resize callback, which would otherwise follow the end of a new room.
  atEnd=false;
  if(unread>0)queueTail(null,unread);
  target.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});
  refresh()
 }
 function before(paging=false){
  const tail=key(history.lastElementChild);
  if(!history.clientHeight||!findAnchor&&!paging&&(!tail||gap()<36))return {tail,follow:true};
  const rows=history.children,rect=history.getBoundingClientRect();
  let lo=0,hi=rows.length;
  while(lo<hi){
   const mid=(lo+hi)>>>1;
   if(rows[mid].getBoundingClientRect().bottom<=rect.top)lo=mid+1;else hi=mid
  }
  while(lo<rows.length&&!key(rows[lo]))lo++;
  const anchor=rows[lo];
  const offset=anchor?(anchor.getBoundingClientRect().top-rect.top)*history.offsetHeight/rect.height:0;
  return {tail,anchor,offset,paging}
 }
 function after(view,follow=false){
  const tail=history.lastElementChild;
  if(!findAnchor&&(follow||view.follow||!view.paging&&key(tail)!==view.tail&&tail?.classList.contains('mine'))){
   history.scrollTop=history.scrollHeight
  }else{
   const {anchor,offset}=view;
   // Existing nodes usually survive. Resolve by id only after replacement.
   let replaced=anchor&&!anchor.isConnected;
   if(!replaced)for(const row of pending.values())if(!row.isConnected){replaced=true;break}
   const rows=replaced?new Map(Array.from(history.children,row=>[key(row),row])):null;
   if(rows)for(const id of pending.keys()){
    if(rows.has(id))pending.set(id,rows.get(id));else pending.delete(id)
   }
   const target=anchor?.isConnected?anchor:rows?.get(key(anchor));
   if(target){
    const rect=history.getBoundingClientRect();
    const delta=(target.getBoundingClientRect().top-rect.top)*history.offsetHeight/rect.height-offset;
    if(Math.abs(delta)>.5)history.scrollTop+=delta
   }else if(anchor)history.scrollTop=0;
   if(!view.paging)queueTail(view.tail)
  }
  refresh()
 }
 function paint(){
  frame=0;
  if(!visible())return;
  const remaining=gap(),previous=pending.size;
  lastTop=history.scrollTop;atEnd=remaining<36;
  if(atEnd)pending.clear();
  else if(previous){
   const rect=history.getBoundingClientRect(),edge=rect.bottom-10*rect.height/history.offsetHeight;
   // Once the lower edge of a new reply is visible, it stays read even
   // if the user scrolls back up. Skip day labels, edits and receipts.
   for(const [id,row] of pending){
    if(row.isConnected&&row.getBoundingClientRect().bottom>edge)break;
    pending.delete(id)
   }
  }
  const unloaded=pagesMode?.unloaded();
  update(unloaded==null?remaining:Infinity,pending.size+(unloaded||0));
  if(atEnd||previous>pending.size)seen?.(pending.size);
  inspectVisible?.()
 }
 function refresh(){
  if(!frame&&!closed)frame=requestAnimationFrame(paint)
 }
 // Search can visit the newest and oldest rows without acknowledging them.
 // Closing returns to the original position unless the user chose a target.
 function beginFind(recenter){findAnchor={...before(true),top:history.scrollTop,recenter}}
 function endFind(target,block){
  if(!findAnchor||closed)return;
  if(target&&history.contains(target)){
   // Center the real match, even inside a very long answer. The keyboard
   // may be closing. Keep the target in view during that resize.
   atEnd=false;
   target.scrollIntoView({block,inline:'nearest',behavior:'instant'});
   refresh()
  }else{
   // Restore in CSS pixels first. A scale derived from rounded offsetHeight
   // can otherwise accumulate drift across thousands of pixels of history.
   history.scrollTop=findAnchor.top;
   after(findAnchor)
  }
  findAnchor=null;
  pagesMode?.restored(history.scrollTop)
 }
 const size=new ResizeObserver(()=>{
  // The keyboard can shorten the viewport without a scroll event.
  if(findAnchor)findAnchor.recenter();
  else if(atEnd&&history.scrollTop>=lastTop-1)history.scrollTop=history.scrollHeight;
  refresh()
 });
 size.observe(history);
 // A prepended history page can change scrollHeight without a resize or scroll.
 const pages=new MutationObserver(refresh);
 pages.observe(history,{childList:true,attributeFilter:['inert']});
 history.addEventListener('scroll',refresh,{passive:true});
 history.addEventListener('toggle',refresh,true);
 document.addEventListener('visibilitychange',refresh);
 if(inspectVisible)window.addEventListener('focus',refresh);
 function dispose(){
  closed=true;findAnchor=null;size.disconnect();pages.disconnect();cancelAnimationFrame(frame);pending.clear();
  history.removeEventListener('scroll',refresh);history.removeEventListener('toggle',refresh,true);
  document.removeEventListener('visibilitychange',refresh);
  if(inspectVisible)window.removeEventListener('focus',refresh)
 }
 return {jump,before,after,openAt,refresh,dispose,beginFind,endFind,finding:()=>!!findAnchor,following:()=>visible()&&gap()<36}
}
