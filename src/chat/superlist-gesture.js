// Pinch inward on Main. Leave the first pointer to normal scrolling and
// hold/swipe. The second pointerdown cancels those row gestures as usual.
(()=>{
 let pinch=null;
 const span=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
 const available=()=>mode==='inbox'&&!active&&inboxMain.active==='main'&&
  !glass.dataset.picking&&!glass.dataset.reordering&&superLists.canOpen();
 box.addEventListener('touchstart',e=>{
  if(pinch||e.touches.length!==2||!available()||!Array.from(e.touches).every(t=>box.contains(t.target)))return;
  const start=span(e.touches),threshold=Math.max(28,Math.min(64,start*.22));
  let armed=true;
  pinch=new AbortController();
  const options={capture:true,passive:false,signal:pinch.signal};
  function finish(){pinch.abort();pinch=null}
  function consume(event){
   if(event.cancelable)event.preventDefault();
   event.stopImmediatePropagation()
  }
  consume(e);
  // Watch the original fingers through a list repaint or overview opening.
  // A third finger or an early release cancels recognition until all lift.
  window.addEventListener('touchstart',event=>{armed=false;consume(event)},options);
  window.addEventListener('touchmove',event=>{
   consume(event);
   if(!armed||event.touches.length!==2||start-span(event.touches)<threshold)return;
   armed=false;
   if(available())superLists.open()
  },options);
  for(const type of ['touchend','touchcancel'])window.addEventListener(type,event=>{
   consume(event);armed=false;
   if(!event.touches.length)finish()
  },options);
  for(const type of ['contextmenu','click'])window.addEventListener(type,consume,options);
  // A detached row can lose its touchend. Never swallow the next tap.
  window.addEventListener('pointerdown',event=>{if(event.isPrimary)finish()},options);
  window.addEventListener('blur',finish,{signal:pinch.signal});
  document.addEventListener('visibilitychange',finish,options)
 },{capture:true,passive:false})
})();
