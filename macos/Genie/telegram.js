// Private WebKit content world. No native messaging object or page access.
// The UI and Keychain stay native. Only these typed inputs reach the SDK.
function genieTelegram(sdk) {
 let client,controller,read,session,identity,state='idle',qr='',epoch=0,change=0;
 let addresses=new Map(),cursor,expires=0,deadline=0;
 const active=token=>token===epoch;
 const fail=()=>{epoch++;controller?.abort();state='error';qr='';addresses.clear();session=config=read=null};
 function attach(user,token){
  if(!active(token)||!user?.id||user.isBot)throw Error();
  identity=String(user.id);
  read=sdk.feed(client,identity,()=>active(token),'Attachment');
  const updated=()=>{if(active(token))change++};
  for(const event of [client.onNewMessage,client.onEditMessage,client.onDeleteMessage,client.onHistoryRead])event?.add(updated);
  client.onError?.add(e=>{if(active(token)&&['AUTH_KEY_UNREGISTERED','SESSION_REVOKED','USER_DEACTIVATED'].includes(e.text))fail()});
  state='ready';qr='';change++;
 }
 async function complete(c,config,user,token){
  if(!active(token)||!user?.id||user.isBot)throw Error();
  const data=await c.exportSession();
  if(!active(token))return;
  session={apiId:config.apiId,apiHash:config.apiHash,account:user.id,session:data};
  attach(user,token)
 }
 let config;
 async function login(q,token){
  try{
   const c=await sdk.create(q);
   if(!active(token)){await c.destroy();return}
   client=c;
   if(q.session){
    await c.importSession(q.session);
    const me=await c.getMe();
    if(me?.isBot||me?.id!==q.account)throw Error();
    if(!active(token))return;
    await c.notifyLoggedIn(me.raw);
    if(!active(token))return;
    // A successful restore can migrate only this Mac's app registration.
    session={apiId:q.apiId,apiHash:q.apiHash,account:me.id,session:q.session};
    attach(me,token);
    return
   }
   const me=await c.signInQr({abortSignal:controller.signal,onQrScanned:()=>{
    if(active(token)){qr='';state='connecting';deadline=Date.now()+30000}
   },onUrlUpdated:(url,expiry)=>{
    if(!active(token))return;
    if(typeof url!=='string'||!/^tg:\/\/login\?token=[a-zA-Z0-9_-]{8,512}={0,2}$/.test(url))throw Error();
    expires=Number(expiry)||Date.now()+30000;deadline=expires+30000;
    const canvas=document.createElement('canvas');sdk.draw(canvas,url);
    qr=canvas.toDataURL('image/png').split(',')[1];state='qr'
   }});
   await complete(c,q,me,token)
  }catch(e){
   if(!active(token))return;
   qr='';
   if(e?.text==='SESSION_PASSWORD_NEEDED')state='password';
   else fail()
  }
 }
 const text=(value,limit=4096)=>typeof value==='string'?value.slice(0,limit):'';
 async function perform(op,q={}){
  if(op==='close'||op==='logout'){
   epoch++;controller?.abort();const c=client;
   controller=client=read=session=config=identity=cursor=null;qr='';addresses.clear();state='idle';
   if(c){
    try{if(op==='logout')await c.logOut()}finally{await c.destroy()}
   }
   return {state}
  }
  if(op==='open'){
   if(state!=='idle'||!Number.isSafeInteger(q.apiId)||q.apiId<=0||q.apiId>2147483647||
      typeof q.apiHash!=='string'||!/^[0-9a-f]{32}$/i.test(q.apiHash))throw Error();
   if(('session'in q||'account'in q)&&(!Number.isSafeInteger(q.account)||q.account<=0||
      typeof q.session!=='string'||!q.session||q.session.length>1048576))throw Error();
   controller=new AbortController();state='connecting';deadline=Date.now()+30000;config=q;
   login(q,++epoch);
   return {state}
  }
  const token=epoch;
  if(op==='password'&&state==='password'){
   state='connecting';deadline=Date.now()+30000;
   try{
    const user=await client.checkPassword({password:q.password,abortSignal:controller.signal});
    await complete(client,config,user,token)
   }catch(e){
    if(active(token)){
     if(e?.text==='PASSWORD_HASH_INVALID')state='password';
     else fail()
    }
   }
   return {state}
  }
  if(op==='stored'){session=null;config=null;return {state}}
  if(op==='status'){
   if(state==='qr'&&Date.now()>=expires){state='connecting';qr=''}
   if(state==='connecting'&&Date.now()>=deadline)fail();
   return {state,qr:qr||null,change,session:session?JSON.stringify(session):null}
  }
  if(state!=='ready'||!read)throw Error();
  if(op==='list'){
   if(q.more&&!cursor)throw Error();
   const v=await read('list',{before:q.more?cursor:undefined,keepJid:q.keep});
   if(!active(token)||!Array.isArray(v.chats))throw Error();
   if(!q.more)addresses.clear();
   const chats=v.chats.map(r=>{
    addresses.set(r.jid,r.address);
    return {jid:r.jid,name:text(r.name,256),text:text(r.text),kind:r.kind==='audio'?'audio':'text',at:r.at,
     unread:r.unread||0,fav:false,archived:false,pinned:!!r.pinned,provider:'telegram',writable:!!r.canSend,group:!!r.group,identityPhone:r.identityPhone}
   });
   cursor=v.before;
   return {chats,more:!!cursor}
  }
  if(!addresses.has(q.jid))throw Error();
  if(op==='thread'){
   const v=await read('thread',{jid:q.jid,before:q.before||undefined});
   if(!active(token)||!Array.isArray(v.messages))throw Error();
   return {messages:v.messages.map(m=>({id:m.id,at:m.at,mine:!!m.mine,sender:text(m.sender,256)||null,kind:'text',
    text:m.entities?.some(e=>e.type==='spoiler')?'••••':text(m.text)||'Attachment'})),more:!!v.before}
  }
  if(op==='send'&&q.confirmed===true&&typeof q.text==='string'&&q.text.trim()&&q.text.length<=4096){
   const v=await read('send',{jid:q.jid,address:addresses.get(q.jid),text:q.text,confirmed:true});
   if(!active(token)||!v?.sent||!v.id)throw Error();
   change++;return {id:v.id}
  }
  throw Error()
 }
 return async (op,q)=>{
  try{return JSON.stringify(await perform(op,q))}
  catch{return JSON.stringify({error:'unavailable'})}
 }
}
