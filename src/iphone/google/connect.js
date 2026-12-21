// The PWA shares the phone's Gmail search and room UI. Keep the Google
// adapter and any paired-computer adapter private and strictly separate.
const browserGoogle=(()=>{
 const text=inboxLabel,scope='https://www.googleapis.com/auth/gmail.readonly';
 const authorize=createBrowserGoogleAccess(),workspace=createWebWorkspace({authorize});
 const providers=window.genieProviders??={},peer=providers.gmail;
 let local=null,opening=false,device=false;
 const searchable=()=>!!local;
 const paired=()=>!!local||(!device&&!!peer?.paired?.());
 const detail=()=>local?text('במכשיר הזה · קריאה בלבד','On this device · Read only'):
  paired()?text('חיבור דרך מחשב','Connected via computer'):
  text('חיבור במכשיר הזה או דרך מחשב','Connect here or via computer');
 function explain(code){
  if(code==='cancelled')return;
  if(code==='auth'||code==='permission')notice(text('יש לאשר גישה לקריאת Gmail בחשבון Google.','Allow Gmail read access in your Google account.'));
  else if(code==='unsupported')notice(text('כדי להתחבר ל־Google, אפשרו חלונות קופצים בדפדפן.','Allow pop-ups in this browser to connect to Google.'));
  else if(code==='limited')notice(text('נסו שוב בעוד רגע.','Please try again shortly.'));
  else notice(text('לא ניתן להתחבר ל־Gmail כרגע. בדקו את החיבור.','Couldn’t reach Gmail. Check your connection.'))
 }
 async function request(op,data={}){
  const session=local;
  if(!session){
   if(device||!peer)return op==='state'?{enabled:false}:{error:'cancelled'};
   if(op==='search'||data.jid?.startsWith('gm.'))return {error:'cancelled'};
   const result=await peer.request(op,data);
   return device?{error:'cancelled'}:result
  }
  if(op==='send')return {error:'readonly'};
  const result=await session.request(op,data);
  if(session!==local)return {error:'cancelled'};
  if(['auth','permission'].includes(result.error)){
   authorize.disconnect(scope);
   explain(result.error);
   return {error:'cancelled'}
  }
  return result
 }
 async function connect(body,button){
  if(local||opening||document.hidden)return;
  opening=true;
  let grant;
  const current=()=>!chatInfo.hidden&&body.parentNode===chatInfo;
  try{
   grant=await authorize(scope);
   if(!current()||grant.signal.aborted)return;
   button.disabled=true;button.setAttribute('aria-busy','true');
   const session=await openBrowserGmail(grant.accessToken,grant.signal);
   if(!current()||grant.signal.aborted)return;
   // Drop all older rows, selections and drafts before any new feed read.
   device=true;
   window.chatFeeds.drop('gmail');
   local=session;
   grant.signal.addEventListener('abort',()=>{
    if(session!==local)return;
    local=null;window.chatFeeds.drop('gmail');
    if(!chatInfo.hidden&&chatInfo.querySelector('[data-gmail-options],[data-source-list]'))window.chatFeeds.sources('gmail')
   },{once:true});
   closeChatInfo();
   notice(text('Gmail מחובר · טוען שיחות…','Gmail connected · Loading conversations…'));
   window.chatFeeds.changed('gmail')
  }catch(error){if(current())explain(error.message)}
  finally{
   if(grant&&!local)authorize.disconnect(scope);
   opening=false;button.disabled=false;button.removeAttribute('aria-busy')
  }
 }
 function manage(panel,option,back,search){
  const body=panel('Gmail',back);
  body.dataset.gmailOptions='';
  function choice(action,title,subtitle,fn){
   const button=option(body,null,title,subtitle,fn);
   button.dataset.gmailAction=action;
   return button
  }
  if(local){
   const session=local;
   choice('refresh',text('רענון הדואר הנכנס','Refresh Inbox'),session.email,()=>{
    if(local!==session)return;
    closeChatInfo();window.chatFeeds.changed('gmail')
   });
   search(body);
   choice('disconnect',text('ניתוק Gmail מהמכשיר','Disconnect Gmail on this device'),
    text('הסרת השיחות מהתצוגה וסיום ההפעלה המקומית','Clear this view and end the local session'),()=>{
     if(local===session)authorize.disconnect(scope)
    });
   return
  }
  choice('connect',text('חיבור במכשיר הזה','Connect on this device'),
   text('קריאה וחיפוש בדואר הנכנס דרך Google','Read and search your Inbox with Google'),button=>connect(body,button));
  if(peer?.open)choice('computer',text('חיבור דרך מחשב','Connect via computer'),
   peer.paired?.()?text('ניהול החיבור הקיים','Manage existing connection'):text('קישור למחשב באמצעות הזמנה','Pair using an invitation'),()=>{
    if(local||opening)return;
    closeChatInfo();
    if(device){device=false;window.chatFeeds.changed('gmail')}
    peer.open()
   })
 }
 GOOGLE_FIND
 // No public API for reading a connected mailbox or invoking its search.
 providers.gmail={paired,open:()=>window.chatFeeds.sources('gmail'),
  request:async op=>op==='state'?{enabled:paired()}:{error:'scope'}};
 return {request,detail,manage,searchable,find,openWorkspace:workspace.open}
})();
