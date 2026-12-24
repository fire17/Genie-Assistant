// Loaded inside deviceDevSurface. Observe only user gestures and bounded public chrome.
// No history scan, labels, field values, screenshots, persistent storage or periodic poll.
function observeDeviceUI(eligible,report){
 function emit(kind,target){
  report(kind,target);
  try{window.genieLab?.story(kind,'signal')}catch{}
 }
 const controller=new AbortController();
 const listen=(el,name,fn)=>el.addEventListener(name,fn,{capture:true,passive:true,signal:controller.signal});
 const later=(fn,ms)=>setTimeout(()=>{if(!controller.signal.aborted&&eligible())fn()},ms);
 let pending,frame,layout,previous,repeat=0,forget;
 const reset=()=>{
  clearTimeout(pending);clearTimeout(layout);cancelAnimationFrame(frame);
  clearTimeout(forget);previous=null;repeat=0
 };
 function checkAction(button){
  const dock=button.dataset.dock;
  if(['chat','projects','wishes','calls'].includes(dock)&&!button.hasAttribute('aria-current'))
   return [dock,()=>glass.dataset.page===dock&&by(dock==='chat'?'inbox':'dockPage')?.hidden===false];
  if(button.id==='leaveRoom')return ['back',()=>!glass.classList.contains('thread')];
  if(button.id==='inboxMore'||button.id==='roomMore')return ['menu',()=>!menu.hidden];
  if(button.matches('#chatRows .contact[data-markable]:not(.agentRow)')&&mode==='inbox'&&!glass.dataset.picking)
   return ['conversation',()=>glass.classList.contains('thread')];
  if(button.id==='send'){
   const stream=by('history'),before=stream.lastElementChild;
   return ['send',()=>{
    let el=stream.lastElementChild;
    for(let i=0;el&&el!==before&&i<4;i++,el=el.previousElementSibling)if(el.matches('.post.mine'))return true;
    return false
   }]
  }
 }
 function inspectChrome(){
  if(!menu.hidden||expanded||stage.matches('[data-ime],[data-dock-ime]'))return;
  for(const el of document.querySelectorAll('#appDock [data-dock],#inboxMore,#roomMore,#leaveRoom,#send')){
   if(!exposed(el))continue;
   const b=el.getBoundingClientRect();
   if(b.left < -3||b.right>innerWidth+3||b.top < -3||b.bottom>innerHeight+3||
      el.scrollWidth>el.clientWidth+3||el.scrollHeight>el.clientHeight+3)return el
  }
 }
 function schedule(){
  clearTimeout(layout);
  layout=later(()=>{
   const el=inspectChrome();
   if(el)layout=later(()=>{
    if(inspectChrome()===el)emit('clipped',el.dataset.dock?'navigation':el.id==='send'?'composer':'header')
   },300)
  },450)
 }
 function click(e){
  if(!e.isTrusted)return;
  clearTimeout(pending);cancelAnimationFrame(frame);
  const button=e.target.closest?.('button,[role=button],#chatRows .contact');
  if(!button||!glass.contains(button)||button.closest('[disabled],[inert],[hidden],[aria-disabled=true]')){
   previous=null;return
  }
  if(!eligible())return reset();
  const start=performance.now();
  frame=requestAnimationFrame(()=>{
   // A second frame includes work in the first frame's callbacks.
   frame=requestAnimationFrame(()=>{
    if(eligible()&&performance.now()-start>500)emit('slow','interface')
   })
  });
  schedule();
  const action=checkAction(button);
  if(!action){previous=null;return}
  const [target,done]=action;
  repeat=previous===button?repeat+1:1;previous=button;
  clearTimeout(forget);forget=setTimeout(()=>{previous=null;repeat=0},800);
  if(repeat===3)emit('repeated',target);
  // A quick success is silent. Only watch for a late result after a measured delay.
  pending=later(()=>{
   if(done()||glass.dataset.picking||performance.now()-start>4000)return;
   // Sending can legitimately hide its own button while the optimistic row is still missing.
   if(target==='send'?!glass.classList.contains('thread'):!button.isConnected||button.closest('[hidden],[inert]'))return;
   emit('delay',target);
   function follow(){
    if(performance.now()-start>6800)return;
    if(done())emit('recovered',target);
    else pending=later(follow,250)
   }
   pending=later(follow,250)
  },1800)
 }
 listen(document,'click',click);
 listen(window,'resize',schedule);
 listen(window,'blur',reset);
 listen(window,'pagehide',reset);
 listen(document,'visibilitychange',reset);
 listen(window,'error',e=>{if(e.isTrusted&&e.target===window&&eligible())emit('error','interface')});
 listen(window,'unhandledrejection',e=>{if(e.isTrusted&&eligible())emit('error','interface')});
 schedule();
 return ()=>{controller.abort();reset()}
}
