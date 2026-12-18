 // The WhatsApp state poll is the only transport. No subscription,
 // presence announcement or extra polling loop is needed.
 const chatActivity=(()=>{
  let focus=null,timer;
  function reset(){
   clearTimeout(timer);
   if(focus?.node.dataset.activity){
    delete focus.node.dataset.activity;focus.node.textContent=focus.base
   }
  }
  function bind(t){
   reset();
   const node=who.querySelector('small');
   focus=t?.wa&&node?{t,node,base:t.group||'WhatsApp'}:null;
   if(focus&&!document.hidden)schedule(25)
  }
  function visible(){return !!focus&&active===focus.t&&live&&!document.hidden&&focus.node.isConnected&&glass.classList.contains('thread')&&glass.dataset.page==='chat'&&stage.classList.contains('in-chat')}
  function watch(){
   const scope=visible()?focus:null;
   return {scope,at:performance.now(),params:live?{phase:'chat',jid:scope?.t.jid||''}:{}}
  }
  function update(watch,state){
   if(watch.scope!==focus||!focus)return;
   const remote=state?.phase==='online'&&state.linked&&!state.error?state.activity:null;
   const end=ms=>watch.at+(Number.isFinite(ms)?Math.min(ms,6000):0);
   const typing=end(remote?.typing),voice=end(remote?.recording);
   function paint(){
    clearTimeout(timer);
    const now=performance.now(),t=typing>now,v=voice>now;
    if(!visible()||!t&&!v){reset();return}
    const kind=t&&v?'both':t?'typing':'recording';
    const text=stage.dir==='ltr'?{typing:'Typing…',recording:'Recording audio…',both:'Typing and recording…'}:
     {typing:'בהקלדה…',recording:'בהקלטת הודעה קולית…',both:'בהקלדה ובהקלטה…'};
    if(focus.node.textContent!==text[kind]){
     focus.node.dataset.activity=kind;focus.node.textContent=text[kind]
    }
    timer=setTimeout(paint,Math.ceil((t&&v?Math.min(typing,voice):Math.max(typing,voice))-now))
   }
   paint()
  }
  document.addEventListener('visibilitychange',()=>bind(document.hidden?null:active));
  window.addEventListener('pagehide',()=>bind(null));
  return {bind,watch,update}
 })();
