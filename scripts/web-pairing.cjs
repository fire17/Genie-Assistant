// Only the web build gets these labels and local storage diagnostics. Keep
// every transition in the same linker used by the Android and desktop apps.
module.exports=function webPairing(html){
 const begin=html.indexOf('window.waChat=(()=>{');
 const end=html.indexOf(' async function refresh(append=false,restore=false){',begin);
 if(begin<0||end<0)throw Error('Check the shared WhatsApp pairing boundaries');
 let source=html.slice(begin,end);
 const patch=(before,after)=>{
  if(source.split(before).length!==2)throw Error('Expected one web pairing hook for '+before);
  source=source.replace(before,()=>after)
 };
 patch("page.removeAttribute('aria-label');screen=next;",`page.removeAttribute('aria-label');
  const rtl=stage.dir==='rtl'&&['welcome','options','loading','number','pairing','code','qrRetry','webRecovery'].includes(next);
  page.lang=rtl?'he':'en';page.dir=rtl?'rtl':'ltr';screen=next;`);
 patch("page.setAttribute('aria-label','Opening Genie Chat');",`const loading=node('p','webLoading',inboxLabel('פותחים את ג׳יני…','Opening Genie Chat…'));
  loading.setAttribute('role','status');page.append(loading);`);
 patch("field.type='tel';field.autocomplete='tel';","field.type='tel';field.dir='ltr';field.autocomplete='tel';");
 patch("field.setAttribute('aria-label','Linking code');","field.dir='ltr';field.setAttribute('aria-label','Linking code');");
 // The UI language is set after the engine loads. Resolve this copy on each
 // visit rather than locking in the document's initial language.
 patch("const phoneGuide='Go to Linked devices → Link a device → Link with phone number instead → '+(host?.desktop?'Enter code.':'Paste.');",
  `const phoneGuide=()=>inboxLabel('בוואטסאפ פתחו את ההגדרות, בחרו ״מכשירים מקושרים״, ״קישור מכשיר״ ואז ״קישור באמצעות מספר טלפון״ והזינו את הקוד.','In WhatsApp, go to Settings → Linked Devices → Link a Device → Link with phone number and enter the code.');`);
 patch("title('Approve in WhatsApp',phoneGuide);","title('Approve in WhatsApp',phoneGuide());");
 // Handle direction marks from a contact card and international 00
 // prefixes. Keep local numbers invalid instead of guessing a country.
 patch("const digits=String(raw).replace(/[\\s().-]/g,'');",
  String.raw`const digits=String(raw).replace(/[\s().\u200e\u200f\u061c\u2066-\u2069\u2010-\u2015-]/g,'').replace(/^00/,'+');`);
 patch("if(!host.desktop&&(issue==='finish'||(qrWithCode&&phoneCode==='ready')||hadCode)){",
  "if(issue==='finish'||hadCode){");
 patch(" function codeIssue(issue){",` function codeHeading(issue){
  return issue==='limited'?'Too many code requests':issue==='rejected'?'WhatsApp declined the request':
   issue==='timeout'?'Code request timed out':'No code received'
 }
 function codeIssue(issue){`);
 patch("title('Code unavailable',codeIssue(issue))","title(codeHeading(issue),codeIssue(issue))");
 patch("heading.textContent='Code unavailable';","heading.textContent=codeHeading(state.phoneIssue);");
 const labels={
  'After cancelling a link':'לאן לחזור אחרי ביטול הקישור',
  'Phone number':'מספר הטלפון',
  'Welcome':'מסך הפתיחה',
  'Link with phone number':'קישור עם מספר טלפון',
  'Link by phone':'קישור באמצעות מספר טלפון',
  'Use your WhatsApp number to request a code. You’ll approve the link in WhatsApp.':'הזינו את המספר שלכם כדי לקבל קוד ולאשר את החיבור בוואטסאפ.',
  'Use QR instead':'שימוש בקוד QR',
  'Back':'חזרה',
  'Check your number':'בדיקת מספר הטלפון',
  'WhatsApp number':'מספר הטלפון בוואטסאפ',
  'Use the number in your WhatsApp profile, including the country code. It may differ from your SIM. You’ll get a fresh code without the QR step.':'הזינו את המספר שמופיע בפרופיל הוואטסאפ שלכם עם קידומת המדינה. המספר עשוי להיות שונה מזה של כרטיס ה־SIM. תקבלו קוד חדש בלי לסרוק קוד QR.',
  'Enter the number registered in WhatsApp, including the country code.':'הזינו את המספר הרשום בוואטסאפ, כולל קידומת המדינה.',
  'Get a fresh code':'קבלת קוד חדש',
  'Continue':'המשך',
  'Include your country code, starting with +.':'הוסיפו בתחילת המספר את הסימן + ואת קידומת המדינה.',
  'Copy code':'העתקת הקוד',
  'Couldn’t link?':'הקישור לא הצליח?',
  'Looking for your number…':'מכינים את הקישור…',
  'Requesting a code for ••• ':'מבקשים קוד עבור ••• ',
  'Approve in WhatsApp':'אישור בוואטסאפ',
  'Linking code':'קוד קישור',
  'Waiting for approval…':'ממתינים לאישור…',
  'Waiting for approval':'ממתינים לאישור',
  'Cancel':'ביטול',
  'Link WhatsApp':'חיבור לוואטסאפ',
  'Preparing a secure link…':'מכינים את החיבור…',
  'Connecting to WhatsApp':'מתחברים לוואטסאפ',
  'WhatsApp has limited code requests. Wait before trying again.':'וואטסאפ הגבילה את מספר הבקשות לקוד. המתינו לפני ניסיון נוסף.',
  'WhatsApp declined the code request. Check your number.':'וואטסאפ דחתה את בקשת הקוד. בדקו את המספר שהזנתם.',
  'The phone code request timed out. You can still use QR.':'לא התקבל קוד בזמן. אפשר עדיין לסרוק קוד QR.',
  'A phone code is unavailable. You can still use QR.':'קוד לטלפון אינו זמין כרגע. אפשר עדיין לסרוק קוד QR.',
  'WhatsApp didn’t issue a code. Check your number or use QR.':'לא התקבל קוד מוואטסאפ. בדקו את המספר או סרקו קוד QR.',
  'Link expired':'תוקף הקישור פג',
  'Create a fresh link to continue.':'צרו קישור חדש כדי להמשיך.',
  'Couldn’t finish linking':'לא ניתן להשלים את הקישור',
  'Check that the number matches your WhatsApp account. Use a new code for your next attempt.':'ודאו שהמספר תואם לחשבון הוואטסאפ שלכם. בניסיון הבא השתמשו בקוד חדש.',
  'Connection interrupted':'החיבור נקטע',
  'Couldn’t reach WhatsApp. Try again when your connection is stable.':'לא הצלחנו להתחבר לוואטסאפ. נסו שוב כשהחיבור לאינטרנט יהיה יציב.',
  'The connection dropped while waiting for a code. Try again to request a fresh one.':'החיבור נקטע בזמן ההמתנה לקוד. נסו שוב כדי לקבל קוד חדש.',
  'Too many code requests':'יותר מדי בקשות לקוד',
  'WhatsApp declined the request':'וואטסאפ דחתה את הבקשה',
  'Code request timed out':'זמן ההמתנה לקוד הסתיים',
  'No code received':'לא התקבל קוד',
  'QR link unavailable':'קוד ה־QR אינו זמין',
  'Try a new QR link or use a phone code.':'נסו לסרוק קוד QR חדש או להתחבר עם מספר טלפון.',
  'Try again':'ניסיון נוסף',
  'WhatsApp device pairing QR':'קוד QR לקישור מכשיר בוואטסאפ',
  'Scan in WhatsApp':'סריקה בוואטסאפ',
  'On your phone, open Linked devices → Link a device and scan this QR.':'בוואטסאפ בטלפון פתחו את ההגדרות, בחרו ״מכשירים מקושרים״ ואז ״קישור מכשיר״ וסרקו את קוד ה־QR.',
  'Connected':'החיבור הצליח',
  'Couldn’t confirm cancellation. Check Linked devices in WhatsApp.':'לא התקבל אישור לביטול. בדקו את רשימת המכשירים המקושרים בוואטסאפ.'
 };
 const from=source.indexOf(' function phoneChoice('),to=source.indexOf(' function demo()',from);
 if(from<0||to<0)throw Error('Check the shared WhatsApp pairing copy');
 let copy=source.slice(from,to);
 for(const [en,he] of Object.entries(labels)){
  const literal="'"+en+"'";
  if(!copy.includes(literal))throw Error('Check the web pairing label '+en);
  copy=copy.replaceAll(literal,()=>`inboxLabel(${JSON.stringify(he)},${JSON.stringify(en)})`)
 }
 source=source.slice(0,from)+copy+source.slice(to);

 // A failed restore must not be treated as a new link. Retry the state
 // read in place, never resend a number or cancel stored credentials.
 patch(' async function startTransport(id){',` function webRecovery(error,resume=false){
  const retry=()=>{
   if(resume){++attempt;start()}
   else if(phoneMode)numberScreen();
   else beginQR()
  };
  pairWatch='';autoOpen=false;
  show('webRecovery');
  window.genieWelcome.recover(page,error,{resume,retry,back:resume?dismiss:intro})
 }
 async function startTransport(id){`);
 patch("if(result.error){linkFailure();return}\n  pairWatch='pairing';schedule(0)",
  "if(result.error){webRecovery(result.error);return}\n  pairWatch='pairing';schedule(0)");
 patch("if(screen==='loading'&&state.error!=='cancelled'){intro();warn('Can’t open the local chat service. Reopen Genie Chat to retry.')}",
  "if(screen==='loading'&&state.error!=='cancelled')webRecovery(state.error,true);");
 patch("if(state.error==='cancelled'){retry=500;return}\n     linkFailure();return",
  "if(state.error==='cancelled'){retry=500;return}\n     webRecovery(state.error);return");
 // A suspended WebKit timer may fire before the worker's reply. Re-read
 // local state once after a lost watch. Never re-submit a pairing request.
 patch("const state=pairWatch?await ask('watchPair',watch):await ask('state',activity.params);",
  `let state=pairWatch?await ask('watchPair',watch):await ask('state',activity.params);
   if(id===attempt&&pairWatch&&!document.hidden&&state.error==='timeout')state=await ask('state');`);
 patch("document.addEventListener('visibilitychange',()=>{if(enabled)schedule(document.hidden?0:100)});",
  `document.addEventListener('visibilitychange',()=>{if(enabled)schedule(document.hidden?0:100)});
 window.addEventListener('pageshow',e=>{if(e.persisted&&enabled)schedule(0)});`);
 return html.slice(0,begin)+source+html.slice(end)
};
