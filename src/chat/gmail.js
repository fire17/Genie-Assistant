// Android signs in through its account chooser. Desktop and the static preview
// retain their original adapters. Never forward a phone ID or draft to a peer.
(()=>{
 const bridge=window.GenieGmail;
 if(typeof bridge?.request!=='function')return;
 const providers=window.genieProviders??={},peer=providers.gmail,pending=new Map();
 const text=(he,en)=>stage.dir==='ltr'?en:he;
 const paired=()=>!!peer?.paired?.();
 let serial=0,linked=false,mode=null;
 window.gmailReply=(ticket,json)=>{
  const resolve=pending.get(ticket);
  if(!resolve)return;
  pending.delete(ticket);
  try{resolve(JSON.parse(json))}catch{resolve({error:'connection'})}
 };
 function native(op,data={}){
  return new Promise(resolve=>{
   const ticket=++serial;
   pending.set(ticket,resolve);
   try{bridge.request(ticket,JSON.stringify({...data,op}))}
   catch{pending.delete(ticket);resolve({error:'connection'})}
  })
 }
 window.gmailChanged=enabled=>{
  if(enabled===false){
   linked=false;
   if(mode==='phone')window.chatFeeds.drop('gmail')
  }else if(!paired())window.chatFeeds.changed('gmail')
 };
 async function state(){
  const status=await native('state');
  if(!status.error)linked=!!status.enabled;
  return status
 }
 async function open(){
  if(paired())return peer.open();
  const response=await native('open');
  if(response.error){
   if(response.error==='cancelled')return;
   notice(['auth','permission'].includes(response.error)?
    text('Google לא אישרה גישה ל־Gmail. יש לבדוק את הרשאות החשבון ואת רישום האפליקציה.','Google did not authorize Gmail. Check account access and app registration.'):
    text('לא ניתן להתחבר ל־Gmail כרגע. נסו שוב.','Could not connect to Gmail. Try again.'));
   return
  }
  linked=!!response.enabled;
  if(linked){
   notice(text('Gmail מחובר · טוען שיחות…','Gmail connected · Loading conversations…'));
   window.chatFeeds.changed('gmail')
  }else window.gmailChanged(false)
 }
 async function request(op,data={}){
  const route=paired()?'peer':'phone';
  if(op==='state')mode=route;
  if(mode!==route)return {error:'cancelled'};
  if(!['list','thread','send','state'].includes(op))return {error:'invalid'};
  if(op==='thread'||op==='send'){
   if(typeof data.jid!=='string'||data.jid.startsWith('gm.')!==(route==='phone'))return {error:'cancelled'};
   if(op==='send'&&data.confirmed!==true)return {error:'confirmation'}
  }
  if(route==='peer')return peer.request(op,data);
  if(op==='state')return state();
  return native(op,data)
 }
 window.geniePhoneGmail=providers.gmail={open,paired:()=>paired()||linked,request,
  hasSaved:async()=>!!(await state()).enabled};
})();
