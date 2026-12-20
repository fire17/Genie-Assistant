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
  const release=window.holdGmailChooser?.();
  let response;
  try{response=await native('open')}finally{release?.()}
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
  if(op==='search'){
   if(route!=='phone'||!linked)return {error:'cancelled'};
   if(typeof data.query!=='string'||!data.query.trim()||data.query.length>512||/[\x00-\x1f\x7f-\x9f]/.test(data.query))return {error:'invalid'};
   return native(op,{query:data.query.trim(),before:data.before||''})
  }
  if(!['list','thread','send','state'].includes(op))return {error:'invalid'};
  if(op==='thread'||op==='send'){
   if(typeof data.jid!=='string'||data.jid.startsWith('gm.')!==(route==='phone'))return {error:'cancelled'};
   if(op==='send'&&data.confirmed!==true)return {error:'confirmation'}
  }
  if(route==='peer')return peer.request(op,data);
  if(op==='state')return state();
  return native(op,data)
 }
 const searchable=()=>linked&&!paired()&&mode==='phone';
 function find(body,option,select){
  body.dataset.gmailSearch='';
  const box=node('div','ngSearch'),input=node('input'),results=node('div'),status=node('p');
  const title=text('חיפוש בדואר הנכנס של Gmail','Search Gmail Inbox');
  input.type='search';input.dir='auto';input.maxLength=512;input.autocomplete='off';input.spellcheck=false;
  input.placeholder=title;input.setAttribute('aria-label',title);
  const submit=btn(text('חיפוש','Search'),'waLoad',e=>{if(e.isTrusted)run()});
  box.append(iconEl('search'),input,submit);
  const hint=node('p','',text('החיפוש נשלח ל־Google רק בלחיצה על חיפוש. אפשר לנסות is:unread או has:attachment.',
   'Only submitted searches go to Google. Try is:unread or has:attachment.'));
  status.setAttribute('role','status');
  body.append(box,hint,results,status);
  let current=0;
  const seen=new Set();
  input.oninput=()=>{current++;results.replaceChildren();seen.clear();status.textContent='';submit.disabled=!input.value.trim()};
  input.oninput();input.focus();
  async function run(before=''){
   if(!searchable()||!body.isConnected||!input.value.trim())return;
   const ticket=++current;
   if(!before){results.replaceChildren();seen.clear()}
   submit.disabled=true;input.blur();
   status.textContent=text('מחפש…','Searching…');
   const data=await request('search',{query:input.value,before});
   if(current!==ticket||!body.isConnected)return;
   submit.disabled=false;
   if(!searchable()){closeChatInfo();return}
   if(!Array.isArray(data.chats)){
    status.textContent=text('החיפוש לא הושלם. נסו שוב.','Search did not finish. Try again.');
    return
   }
   for(const c of data.chats){
    if(seen.has(c.jid))continue;
    seen.add(c.jid);
    option(results,null,c.name,[c.address,c.text].filter(Boolean).join(' · '),()=>select(c))
   }
   const more=data.before&&data.before!==before;
   status.textContent=seen.size||more?'':text('אין תוצאות בדואר הנכנס','No matching Inbox threads');
   if(more)option(results,null,text('תוצאות נוספות','More results'),'Gmail',button=>{button.remove();run(data.before)})
  }
 }
 window.geniePhoneGmail=providers.gmail={open,paired:()=>paired()||linked,request,
  searchable,find,
  hasSaved:async()=>!!(await state()).enabled};
})();
