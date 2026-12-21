// Use the Android linker's gate, artwork and navigation stack. No second
// session is created when the user returns from number entry or a QR scan.
window.genieWelcome=(()=>{
 const key='genie.iphone.welcome.v1',l=inboxLabel;
 function open(){
  if(window.genieInstall?.shouldShow()||window.waChat.live||!by('waGate').hidden)return false;
  if(window.GenieWhatsApp?.hasSession())window.waChat.start();
  else window.waChat.welcome();
  return true
 }
 function start(){
  try{if(localStorage.getItem(key)==='1')return false}catch{}
  return open()
 }
 function choices(){
  const intro=by('waGate').querySelector('.webWelcome');
  if(!intro)return;
  const wide=window.genieWide.enabled();
  if(intro.dataset.method===(wide?'qr':'phone'))return;
  intro.dataset.method=wide?'qr':'phone';
  intro.querySelector('.waCopy').textContent=wide?
   l('כדי לחבר את WhatsApp, סרקו את קוד ה־QR בטלפון דרך ״מכשירים מקושרים״.',
     'Open Linked devices in WhatsApp on your phone to scan a QR code.'):
   l('כדי לחבר את WhatsApp, הזינו את מספר הטלפון שלכם ואשרו את קוד הקישור בוואטסאפ.',
     'Enter your WhatsApp number, then approve a linking code in WhatsApp on your phone.');
  intro.querySelector('.waText').textContent=wide?l('קישור עם מספר טלפון','Link with phone number'):l('שימוש בקוד QR','Use QR instead')
 }
 stage.addEventListener('deviceviewport',choices);
 function render({page,art,host,beginPhone,beginQR,dismiss}){
  const he=stage.dir==='rtl';
  const intro=node('section','webWelcome'),hero=node('div','waHero');
  intro.dir=stage.dir;intro.lang=he?'he':'en';
  hero.innerHTML=art;
  const title=node('h1','',l('השיחות שלך בג׳יני','Your chats, in Genie.'));
  title.tabIndex=-1;
  const copy=node('p','waCopy');
  const controls=node('div','webWelcomeActions');
  function skip(){
   try{localStorage.setItem(key,'1')}catch{}
   dismiss();by('inboxMore').focus({preventScroll:true})
  }
  async function link(method){
   if(linkButton.disabled)return;
   linkButton.disabled=alternative.disabled=true;
   controls.querySelector('.waWarning')?.remove();
   try{
    if(host?.request){
     await (method==='qr'?beginQR():beginPhone());
     return
    }
   }catch{}
   if(!intro.isConnected)return;
   linkButton.disabled=alternative.disabled=false;
   const message=node('p','waWarning',l(
    'לא ניתן לפתוח את החיבור ל־WhatsApp כרגע. אפשר לנסות שוב או להמשיך בלי חיבור.',
    'WhatsApp linking is unavailable right now. Try again or continue without linking.'));
   message.setAttribute('role','alert');
   controls.insertBefore(message,alternative)
  }
  const linkButton=btn(l('המשך עם WhatsApp','Continue with WhatsApp'),'waAction',()=>link(window.genieWide.enabled()?'qr':'phone'));
  linkButton.prepend(iconEl('waPhone'));
  const alternative=btn(null,'waText',()=>link(window.genieWide.enabled()?'phone':'qr'));
  const links=node('div','webWelcomeLinks');
  const demo=node('a','',l('סיור בהדגמה','Explore demo'));
  demo.href='/demo/';
  links.append(btn(l('דילוג לעת עתה','Skip for now'),'waText webWelcomeSkip',skip),demo);
  const privacy=node('aside','labPrivacy');
  privacy.append(node('strong','',l('פרטיות בלי פשרות','Privacy & Capability — No Compromises')),
   node('small','',l('השיחות שסונכרנו ופרטי החיבור נשמרים בדפדפן הזה. כדי להתנתק, הסירו את ג׳יני מרשימת המכשירים המקושרים בוואטסאפ.',
   'This browser stores synced chats and linking data. To disconnect, remove Genie from Linked devices in WhatsApp.')));
  const foot=node('small','waFoot',l('חיבור לא רשמי · נדרש אישור בוואטסאפ','Unofficial linked device · Approve in WhatsApp'));
  controls.append(linkButton,alternative,links,privacy,foot);
  intro.append(hero,title,copy,controls);
  page.append(intro);choices();
  title.focus({preventScroll:true})
 }
 // A failed session read is safe to retry. Never retry a number submission,
 // a QR request or any other operation that needs a fresh user gesture.
 function waitForRestore(page,heading,error,retry){
  const controller=new AbortController(),{signal}=controller;
  const busy=error==='busy';
  let timer;
  function close(){
   clearTimeout(timer);observer.disconnect();controller.abort()
  }
  const observer=new MutationObserver(()=>{if(!heading.isConnected)close()});
  observer.observe(page,{childList:true});
  const active=()=>!signal.aborted&&heading.isConnected&&stage.dataset.waScreen==='webRecovery'&&
   !document.hidden&&!by('releaseGate')&&!window.waChat.live&&window.GenieWhatsApp?.hasSession();
  function resume(){
   // Online, pageshow and visibility can all arrive on the same return.
   clearTimeout(timer);
   if(active())timer=setTimeout(()=>{if(active()){close();retry()}},120)
  }
  document.addEventListener('visibilitychange',resume,{signal});
  window.addEventListener('pageshow',e=>{if(e.persisted)resume()},{signal});
  window.addEventListener(busy?'focus':'online',resume,{signal});
  if(busy&&active()&&navigator.locks?.query){
   // If an older tab is still closing, wake when its database lease ends.
   // Only wait for an observed owner and release immediately before retry.
   const name='genie-wa-v1';
   navigator.locks.query().then(({held})=>{
    if(active()&&held.some(lock=>lock.name===name&&lock.mode==='exclusive')){
     const wait=new AbortController(),cancel=()=>wait.abort();
     signal.addEventListener('abort',cancel,{once:true});
     document.addEventListener('visibilitychange',cancel,{once:true,signal});
     window.addEventListener('pagehide',cancel,{once:true,signal});
     return navigator.locks.request(name,{mode:'shared',signal:wait.signal},()=>{}).then(resume)
    }
   }).catch(()=>{})
  }
 }
 function recover(page,error,{resume,retry,back}){
  let title,copy;
  switch(error){
   case 'busy':
    title=l('וואטסאפ פתוחה בחלון אחר','WhatsApp is open in another window');
    copy=resume?l('סגרו את החלון או את הלשונית האחרת של ג׳יני במכשיר הזה. ג׳יני תנסה להתחבר שוב כשתחזרו.',
     'Close the other Genie window or tab on this device. Genie will try again when you return.'):
     l('סגרו את החלון או את הלשונית האחרת של ג׳יני במכשיר הזה ונסו שוב.',
     'Close the other Genie window or tab on this device, then try again.');
    break;
   case 'unsupported':
    title=l('נדרש דפדפן מעודכן','A newer browser is needed');
    copy=l('עדכנו את מערכת ההפעלה או הדפדפן ופתחו את ג׳יני בחיבור HTTPS. באייפון פתחו את ג׳יני ממסך הבית.',
     'Update your browser or operating system and open Genie over HTTPS. On iPhone, launch Genie from the Home Screen.');
    break;
   case 'storage':
    title=l('האחסון בדפדפן אינו זמין','Browser storage unavailable');
    copy=l('פתחו את ג׳יני מחוץ לגלישה פרטית, אפשרו לאתר לשמור נתונים ובדקו שיש מקום פנוי במכשיר. שמרו על נתוני האתר הקיימים.',
     'Open Genie outside private browsing, allow site storage and check free space on this device. Keep the existing site data.');
    break;
   case 'timeout': case 'connection': case 'network':
    title=l('החיבור נקטע','Connection interrupted');
    copy=resume?l('בדקו את החיבור לאינטרנט. ג׳יני תנסה שוב כשהחיבור יחזור או כשתחזרו לאפליקציה.',
     'Check your internet connection. Genie will try again when you reconnect or return to the app.'):
     l('בדקו את החיבור לאינטרנט ונסו שוב. אם התקלה נמשכת, סגרו את ג׳יני ופתחו מחדש.',
     'Check your internet connection and try again. If the problem continues, close and reopen Genie.');
    break;
   default:
    title=resume?l('לא ניתן לחדש את החיבור','Couldn’t restore WhatsApp'):
     l('לא ניתן להפעיל את החיבור לוואטסאפ','Couldn’t start WhatsApp linking');
    copy=resume?l('לא ניתן לפתוח את השירות המקומי. פתחו שוב את ג׳יני כדי לנסות מחדש.',
     'Can’t open the local chat service. Reopen Genie Chat to retry.'):
     l('בדקו את החיבור לאינטרנט. אם ג׳יני עודכנה, סגרו את כל החלונות שלה ופתחו אותה שוב. אין צורך למחוק נתונים.',
     'Check your connection. If Genie was updated, close all Genie windows and reopen the app. Keep your site data.')
  }
  const heading=node('h1','',title);
  heading.tabIndex=-1;
  const again=btn(l('ניסיון נוסף','Try again'),'waAction',retry);
  const exit=btn(resume?l('דילוג לעת עתה','Skip for now'):l('חזרה','Back'),'waText webRecoveryBack',back);
  const updates=btn(l('גרסאות ועדכונים','Releases and updates'),'waText webRecoveryUpdates',()=>window.genieReleases.open());
  page.append(heading,node('p','waCopy',copy),again,updates,exit);
  heading.focus({preventScroll:true});
  if(resume&&['busy','connection','network','timeout'].includes(error))waitForRestore(page,heading,error,retry)
 }
 // A clipboard write on iOS must stay in the tap gesture. Read only the
 // current linker's visible field, never the clipboard or a saved code.
 function copyCode(page,field,status){
  const copy=btn(l('העתקת הקוד','Copy code'),'waAction',async()=>{
   if(copy.disabled||!field.isConnected)return;
   copy.disabled=true;
   let copied=false;
   try{
    await navigator.clipboard.writeText(field.textContent);
    copied=true
   }catch{}
   if(!field.isConnected)return;
   copy.disabled=false;
   status.classList.toggle('waCopied',copied);
   status.textContent=copied?l('הקוד הועתק. הדביקו אותו בוואטסאפ.','Code copied. Paste it in WhatsApp.'):
    l('לא ניתן להעתיק. הקלידו את הקוד בוואטסאפ.','Couldn’t copy. Enter the code in WhatsApp.')
  });
  const retry=page.querySelector('.webOpenWA + .waText');
  if(!retry){page.append(copy);return}
  const actions=node('div','waRetryActions');
  copy.className='waText';
  retry.before(actions);actions.append(copy,retry)
 }
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||
     !['welcome','options','number','pairing','code','qrRetry','webRecovery'].includes(stage.dataset.waScreen))return;
  if(by('releaseGate'))return;
  const skip=by('waGate').querySelector('.webWelcomeSkip,.webRecoveryBack');
  if(skip)skip.click();
  else if(!window.waChat.back())return;
  event.preventDefault();event.stopImmediatePropagation()
 },true);
 return {open,start,render,copyCode,recover}
})();
