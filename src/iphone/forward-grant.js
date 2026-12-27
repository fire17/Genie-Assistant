// Keep the normal waChat.action path for review, privacy and cache updates.
// Only the one-shot private binder can capture a reviewed, ordered batch.
let forwardStep;
bindIntent.forward=(event,commands,valid)=>{
 const control=event.currentTarget,start=epoch,owner=worker;
 if(!event.isTrusted||event.type!=='click'||!event.eventPhase||control?.dataset.act!=='submit'||
    control.disabled||!control.isConnected||control.closest('[inert],[hidden]')||
    document.hidden||!document.hasFocus()||!owner||!valid()||!commands.length||commands.length>10)return;
 const until=Date.now()+120000,queue=JSON.parse(JSON.stringify(commands));
 const current=()=>control.isConnected&&control.disabled&&!control.closest('[inert],[hidden]')&&
  worker===owner&&start===epoch&&!document.hidden&&document.hasFocus()&&Date.now()<until&&valid();
 let busy=false;
 return async dispatch=>{
  if(!queue.length||forwardStep||busy||!current())return {error:'cancelled'};
  const expected=queue.shift();
  if(!['forwardMedia','send'].includes(expected.op)||!expected.jid)return {error:'invalid'};
  let used=false;
  forwardStep={current,take(r){
   if(used||!current()||!Object.entries(expected).every(([k,v])=>JSON.stringify(v)===JSON.stringify(r[k]))||
    Object.keys(r).some(k=>k!=='name'&&!Object.hasOwn(expected,k)))return;
   used=true;return control
  }};
  busy=true;
  try{
   let result;
   // Only the exact synchronous dispatch may claim this step.
   try{result=dispatch()}finally{forwardStep=null}
   const outcome=await result;
   if(!used||outcome?.error)queue.length=0;
   return used?outcome:{error:'cancelled'}
  }finally{busy=false}
 }
};
