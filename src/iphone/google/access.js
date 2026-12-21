// One consent flow per service. The caller receives a short-lived token and
// must release its adapter when the signal aborts. Only the client ID is saved.
function createBrowserGoogleAccess(){
 const saved='genie.iphone.google.webClient.v1',grants=new Map();
 const publicID=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,160}\.apps\.googleusercontent\.com$/.test(value);
 const scopes=new Map([
  ['https://www.googleapis.com/auth/gmail.readonly',['Gmail',
   'הרשאת קריאה לתיבת הדואר. ג׳יני יציג שיחות מתיבת הדואר הנכנס ויאפשר לחפש בה.',
   'Google grants read access to your mailbox. Genie displays and searches your Inbox.']],
  ['https://www.googleapis.com/auth/calendar.events.readonly',['Google Calendar',
   'הרשאת קריאה לאירועים ביומני Google שלך.',
   'Read events on your Google calendars.']],
  ['https://www.googleapis.com/auth/drive.metadata.readonly',['Google Drive',
   'הרשאת קריאה לשמות ולפרטים של קובצי Google Drive. תוכן הקבצים נשאר פרטי.',
   'Read file names and details in Google Drive. File contents stay private.']]
 ]);
 let pending;
 function end(scope){
  const active=grants.get(scope);
  if(!active)return;
  grants.delete(scope);
  clearTimeout(active.timer);
  document.removeEventListener('visibilitychange',active.check);
  window.removeEventListener('pagehide',active.release);
  active.controller.abort()
 }
 function session(scope,seconds){
  end(scope);
  const controller=new AbortController();
  const lifetime=Math.min(3600,seconds)*1000;
  const delay=lifetime-Math.min(30000,lifetime/10),until=Date.now()+delay;
  function release(){if(grants.get(scope)?.controller===controller)end(scope)}
  function check(){if(Date.now()>=until)release()}
  grants.set(scope,{controller,release,check,timer:setTimeout(release,delay)});
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pagehide',release);
  return controller.signal
 }
 function add(parent,tag,id,text){
  const element=document.createElement(tag);
  if(id)element.id=id;
  if(text)element.textContent=text;
  parent.append(element);
  return element
 }
 function authorize(scope){
  if(!scopes.has(scope)||window.top!==window||!window.isSecureContext||
    !window.HTMLDialogElement?.prototype.showModal)return Promise.reject(new Error('unsupported'));
  if(pending)return Promise.reject(new Error('cancelled'));
  return new Promise((resolve,reject)=>{
   const [service,he,en]=scopes.get(scope),l=inboxLabel;
   const dialog=add(document.body,'dialog','browserGoogleAccess');
   dialog.dir=l('rtl','ltr');dialog.lang=l('he','en');
   dialog.setAttribute('aria-labelledby','browserGoogleTitle');
   dialog.setAttribute('aria-describedby','browserGoogleExplain');
   const main=add(dialog,'section');
   add(main,'span','browserGoogleMode',l('קריאה בלבד','Read only'));
   const title=add(main,'h2','browserGoogleTitle',l('חיבור ל־','Connect ')+service);
   title.tabIndex=-1;title.autofocus=true;
   add(main,'p','browserGoogleExplain',l(he,en));
   add(main,'p','browserGooglePrivacy',l(
    'הגישה זמנית. רק מזהה הלקוח הציבורי יישמר במכשיר לאחר החיבור.',
    'Access is temporary. Only the public client ID is saved on this device after connection.'));
   const setup=add(main,'details');
   add(setup,'summary','',l('הגדרת החיבור','Web app setup'));
   add(setup,'p','',l('ב־Google Cloud יש להפעיל את '+service+' API ולהוסיף את הכתובת הזו ל־Authorized JavaScript origins של לקוח מסוג Web application.',
    'Enable '+service+' API in Google Cloud. Add this address to Authorized JavaScript origins for your Web application client.'));
   add(setup,'code','browserGoogleOrigin',location.origin).dir='ltr';
   add(setup,'label','',l('מזהה לקוח ציבורי','Public Client ID')).htmlFor='browserGoogleClient';
   const input=add(setup,'input','browserGoogleClient');
   input.dir='ltr';input.autocomplete='off';input.autocapitalize='none';input.spellcheck=false;
   input.setAttribute('autocorrect','off');input.maxLength=200;
   input.placeholder='…apps.googleusercontent.com';
   add(setup,'small','browserGoogleHint',l('יש להזין רק את ה־Client ID של האפליקציה שלך. לעולם אין להזין סיסמה או סוד לקוח.',
    'Use your own app’s client ID. Never enter a password or client secret.'));
   input.setAttribute('aria-describedby','browserGoogleHint browserGoogleStatus');
   try{
    const value=localStorage.getItem(saved);
    if(publicID(value))input.value=value
   }catch{}
   setup.open=!input.value;
   const status=add(dialog,'p','browserGoogleStatus');
   status.setAttribute('role','status');
   const actions=add(dialog,'footer');
   const cancel=add(actions,'button','browserGoogleCancel',l('ביטול','Cancel'));
   const connect=add(actions,'button','browserGoogleConnect',l('המשך עם Google','Continue with Google'));
   let frame,ready=false,timer,clientID;
   const viewport=window.visualViewport;
   function fit(){
    if(!viewport||viewport.scale!==1)return;
    const top=Math.max(0,viewport.offsetTop);
    const bottom=Math.max(0,window.innerHeight-viewport.height-top);
    dialog.style.setProperty('--gaTop',top+'px');
    dialog.style.setProperty('--gaBottom',bottom+'px');
    if(document.activeElement===input)input.scrollIntoView({block:'nearest'})
   }
   function finish(error,accessToken,seconds){
    if(pending?.dialog!==dialog)return;
    pending=null;
    clearTimeout(timer);
    window.removeEventListener('pagehide',dismiss);
    viewport?.removeEventListener('resize',fit);
    viewport?.removeEventListener('scroll',fit);
    frame?.remove();
    dialog.close();dialog.remove();
    if(error)return reject(new Error(error));
    if(typeof accessToken!=='string'||!accessToken||accessToken.length>8192||/[\x00-\x20\x7f]/.test(accessToken)||
      !Number.isFinite(seconds)||seconds<=0)return reject(new Error('auth'));
    try{localStorage.setItem(saved,clientID)}catch{}
    resolve({accessToken,signal:session(scope,seconds)})
   }
   function dismiss(){finish('cancelled')}
   function update(){
    const id=input.value.trim(),valid=publicID(id);
    input.setAttribute('aria-invalid',String(!!id&&!valid));
    connect.disabled=!ready||!valid;
    status.textContent=!valid?(id?l('בדקו את מזהה הלקוח.','Check your client ID.'):''):
     ready?'':l('מתחבר ל־Google…','Connecting to Google…');
    if(!valid||frame)return;
    frame=document.createElement('iframe');
    frame.id='browserGoogleFrame';frame.hidden=true;frame.tabIndex=-1;
    frame.title=l('הרשאת Google','Google authorization');
    frame.referrerPolicy='no-referrer';
    frame.onload=()=>{
     if(pending?.dialog!==dialog)return;
     clearTimeout(timer);
     try{ready=typeof frame.contentWindow.beginGoogleGrant==='function'}catch{}
     if(!ready)return finish('connection');
     update()
    };
    frame.onerror=()=>finish('connection');
    timer=setTimeout(()=>finish('connection'),20000);
    frame.src='/iphone/google-auth.html';
    dialog.append(frame)
   }
   pending={dialog,scope,dismiss};
   cancel.onclick=dismiss;
   dialog.oncancel=e=>{e.preventDefault();dismiss()};
   dialog.onclose=dismiss;
   input.oninput=update;
   connect.onclick=event=>{
    const id=input.value.trim();
    if(!event.isTrusted||!ready||connect.disabled||!publicID(id))return;
    clientID=id;
    connect.disabled=true;input.disabled=true;
    status.textContent=l('להשלמת החיבור יש לבחור חשבון בחלון של Google.','Choose your account in the Google window.');
    timer=setTimeout(()=>finish('connection'),180000);
    // The synchronous call is required for Safari's popup activation.
    try{frame.contentWindow.beginGoogleGrant(event,id,scope,finish)}
    catch{finish('connection')}
   };
   window.addEventListener('pagehide',dismiss);
   viewport?.addEventListener('resize',fit);
   viewport?.addEventListener('scroll',fit);
   try{dialog.showModal();fit();update()}catch{finish('unsupported')}
  })
 }
 authorize.disconnect=scope=>{
  if(pending?.scope===scope)pending.dismiss();
  end(scope)
 };
 return authorize
}
