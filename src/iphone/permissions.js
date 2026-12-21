// Keep the native prompts in the originating tap, especially Web Push on iOS.
// Opening the panel only reads permission states. No positions or recordings
// are saved, and a late media response is stopped even if the sheet has closed.
;(()=>{
 const iconPaths={
  shield:'M12 2 3.5 5v6c0 5 3.6 8.8 8.5 11 4.9-2.2 8.5-6 8.5-11V5z M8 12l2.6 2.6L16 9',
  push:'M5.5 10a6.5 6.5 0 0 1 13 0c0 3 1 5 2 6.5H3.5c1-1.5 2-3.5 2-6.5ZM9 20a4.2 4.2 0 0 0 6 0',
  wa:'M4 17a9.5 9.5 0 1 1 3.5 3.3L2 22l2-5ZM8.5 7c-2 1.5-.5 5 2 7s5 3 6.5.6l-3-2-1.4 1.1a7.8 7.8 0 0 1-2.8-3L11 9.5 9.5 7Z',
  microphone:'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4',
  camera:'M2 9a2 2 0 0 1 2-2h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z',
  geolocation:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  check:'M4 12l5 5L20 6'
 };
 function add(parent,tag,cls,text){
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  parent.append(el);
  return el
 }
 function icon(parent,name){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',iconPaths[name]);svg.append(path);parent.append(svg)
 }
 function supported(name){
  if(name==='inbox')return !!window.geniePush?.inbox;
  if(name==='wa')return !!window.geniePush?.wa;
  if(name==='waClosed')return !!window.genieWaPush;
  if(name==='push')return !!window.geniePush;
  return name==='geolocation'?!!navigator.geolocation?.getCurrentPosition:!!navigator.mediaDevices?.getUserMedia
 }
 function notificationChannel(name){
  if(name==='push')return window.geniePush;
  if(name==='inbox')return window.geniePush?.inbox;
  if(name==='wa')return window.geniePush?.wa;
  if(name==='waClosed')return window.genieWaPush
 }
 async function probe(name){
  if(!supported(name))return 'unavailable';
  const channel=notificationChannel(name);
  if(channel){
   const state=await channel.status();
   if(name==='waClosed'&&['unconfirmed','paused'].includes(state))return state;
   return ['enabled','denied','off','pair','offline','unavailable'].includes(state)?state:'unavailable'
  }
  // Safari versions differ on which permission descriptors can be queried.
  try{
   const {state}=await navigator.permissions.query({name});
   return state==='granted'?'enabled':state==='denied'?'denied':'off'
  }catch{return 'off'}
 }
 async function request(name){
  if(name==='geolocation'){
   await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(
    ()=>resolve(),reject,{enableHighAccuracy:false,maximumAge:0,timeout:12000}));
  }else{
   const stream=await navigator.mediaDevices.getUserMedia(name==='camera'?{video:true}:{audio:true});
   for(const track of stream.getTracks())track.stop()
  }
 }
 function open(){
  const existing=document.getElementById('geniePermissions');
  if(existing?.open)return existing;
  existing?.remove();
  const he=/^he\b/i.test(document.documentElement.lang);
  const l=(en,iw)=>he?iw:en;
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const options={
   ...(window.geniePush?.wa?{wa:[l('WhatsApp alerts','התראות WhatsApp'),
    l('Allow notifications once. Genie also sets up alerts when closed unless you turn them off.',
     'אישור אחד מספיק. ג׳יני תגדיר גם התראות כשהאפליקציה סגורה, אלא אם כיבית אותן.')]}:{}),
   ...(window.genieWaPush?{waClosed:[l('WhatsApp when closed','WhatsApp כשהאפליקציה סגורה'),
    l('Genie registers this device for alerts directly with WhatsApp. No computer needed.',
     'ג׳יני רושמת את המכשיר להתראות ישירות מול WhatsApp. אין צורך במחשב.')]}:{}),
   ...(window.geniePush?.inbox?{inbox:[l('Telegram and Genie Direct','טלגרם ושיחות ג׳יני'),
    l('Private alerts while Genie runs. iPhone may pause them in the background.',
     'התראות ללא תוכן כל עוד ג׳יני פועלת. האייפון עשוי להשהות אותן ברקע.')]}:{}),
   push:[l('Agent alerts','התראות מסוכנים'),l('Get alerts from your connected agent.','קבלת התראות מהסוכן המחובר.')],
   microphone:[l('Microphone','מיקרופון'),l('For voice notes. No audio is recorded here.','להודעות קוליות. הבדיקה לא מקליטה קול.')],
   camera:[l('Camera','מצלמה'),l('For photos and videos. No images are saved here.','לתמונות ולסרטונים. הבדיקה לא שומרת תמונות.')],
   geolocation:[l('Location','מיקום'),l('This check won’t share your location.','לשיתוף מקום. הבדיקה לא משתפת את המיקום שלך.')]
  };
  const panel=add(document.body,'dialog');
  panel.id='geniePermissions';panel.dir=he?'rtl':'ltr';
  panel.setAttribute('aria-labelledby','gpTitle');panel.setAttribute('aria-describedby','gpIntro');
  const content=add(panel,'div','gpBody');
  const heading=add(content,'div','gpHeading');
  icon(add(heading,'span','gpBadge'),'shield');
  add(heading,'h2','',l('App permissions','הרשאות האפליקציה')).id='gpTitle';
  add(content,'p','gpIntro',l('Choose what Genie can use. You can decide later.','אפשר לבחור למה לג׳יני תהיה גישה, גם בהמשך.')).id='gpIntro';
  const list=add(content,'div','gpList');
  const checks=new Map();
  let pending=false;
  const done=add(panel,'button','gpDone',l('Done','סיום'));
  done.type='button';done.autofocus=true;
  done.addEventListener('click',()=>panel.close());
  panel.addEventListener('keydown',e=>e.stopPropagation());
  for(const [name,[label,description]] of Object.entries(options)){
   const row=add(list,'div','gpRow');
   row.dataset.permission=name;row.setAttribute('role','group');row.setAttribute('aria-label',label);
   icon(add(row,'span','gpIcon'),name==='waClosed'||name==='inbox'?'push':name);
   const info=add(row,'div','gpInfo');
   add(info,'strong','',label);
   const hint=add(info,'p','gpHint',description);
   hint.setAttribute('role','status');
   const controls=add(row,'div','gpActions');
   const status=add(controls,'span','gpState');
   status.setAttribute('role','status');
   const primary=add(controls,'button','gpAllow');
   primary.type='button';
   const test=add(controls,'button','gpTest',l('Test','בדיקה'));
   test.type='button';test.setAttribute('aria-label',l('Send test notification','שליחת התראת בדיקה')+' · '+label);
   function render(state,message){
    const enabled=state==='enabled',push=!!notificationChannel(name),closed=name==='waClosed';
    row.dataset.state=state;
    const denied=state==='denied',unavailable=state==='unavailable';
    const retry=closed&&state==='unconfirmed';
    const subscribed=push&&(enabled||state==='offline'&&!closed||retry||state==='paused');
    const prompts=state==='off'||subscribed;
    const action=state==='error'?l('Retry','שוב'):push?(subscribed?l('Turn off','כיבוי'):l('Turn on','הפעלה')):l('Allow','אישור');
    primary.textContent=action;
    primary.setAttribute('aria-label',action+' · '+label);
    primary.hidden=!prompts&&state!=='error';test.hidden=!(enabled&&push&&!closed||retry);
    if(closed&&retry){
     test.textContent=l('Retry','ניסיון חוזר');
     test.setAttribute('aria-label',test.textContent+' · '+label)
    }
    status.hidden=prompts||state==='pair'||state==='error'||closed&&state==='offline';
    status.replaceChildren();
    if(!status.hidden){
     if(enabled)icon(status,'check');
     status.append(enabled?l('Allowed','מאושר'):denied?l('Blocked','חסום'):unavailable?l('Unavailable','לא זמין'):l('Checking…','בבדיקה…'))
    }
    let detail=description;
    if(denied&&ios&&push)detail=l('On iPhone, open Settings → Notifications → Genie and turn on Allow Notifications.',
     'באייפון, פתחו הגדרות ← עדכונים ← Genie והפעילו את ״אפשר עדכונים״.');
    else if(denied)detail=ios?
     l('Access is off. Check your device settings.','הגישה חסומה. אפשר לבדוק בהגדרות המכשיר.'):
     l('Check permissions in your browser or device settings.','בדקו את ההרשאות בדפדפן או בהגדרות המכשיר.');
    else if(unavailable)detail=push&&ios?
     l('Open Genie from the Home Screen on a supported device.','יש לפתוח את ג׳יני ממסך הבית במכשיר נתמך.'):
     l('This browser can’t request access.','הדפדפן הזה לא מאפשר לבקש גישה.');
    else if(state==='pair')detail=l('Connect a Genie Chat agent for background alerts.','לקבלת התראות ברקע יש לחבר סוכן של Genie Chat.');
    else if(state==='offline')detail=closed?
     l('Open connected WhatsApp and try again.','פתחו את חיבור WhatsApp ונסו שוב.'):
     l('Alerts are on. The agent is offline.','ההתראות פעילות. הסוכן לא מחובר כרגע.');
    else if(retry)detail=l('Setup is incomplete. Genie retries automatically. You can also retry now.',
     'ההגדרה לא הושלמה. ג׳יני תנסה שוב אוטומטית. אפשר לנסות גם עכשיו.');
    else if(state==='paused')detail=l('Registration paused. Check device permissions and the WhatsApp connection.',
     'הרישום מושהה. בדקו את ההרשאות במכשיר ואת החיבור ל־WhatsApp.');
    else if(enabled&&closed){
     detail=l('Registered. To check delivery, lock the phone and wait for a new WhatsApp message.',
      'המכשיר נרשם. לבדיקת הקבלה, נעלו את המסך וחכו להודעת WhatsApp חדשה.');
     const rev=++generation;
     Promise.all([window.genieWaPush?.received?.(),window.genieWaPush?.lastAlert?.(),window.genieWaPush?.wake?.()]).then(([seen,last,wake])=>{
      if(seen&&rev===generation&&panel.open&&row.dataset.state==='enabled'&&!row.dataset.pending&&!message){
       // Keep only a local outcome, never a sender, address or message.
       const result={
        synced:l('This device synced the last preview while Genie was in the background.',
         'המכשיר סנכרן את התצוגה המקדימה האחרונה כשג׳יני הייתה ברקע.'),
        offline:l('The last alert arrived, but this device couldn’t reach WhatsApp in time.',
         'ההתראה האחרונה התקבלה, אבל המכשיר לא הצליח להתחבר ל־WhatsApp בזמן.'),
        timeout:l('The last sync took too long. The alert stayed private.',
         'הסנכרון האחרון ארך יותר מדי זמן. ההתראה נשארה פרטית.'),
        busy:l('Another Genie window was using WhatsApp when the last alert arrived.',
         'חלון אחר של ג׳יני השתמש ב־WhatsApp כשההתראה האחרונה הגיעה.'),
        empty:l('No new message was available to preview during the last sync.',
         'בסנכרון האחרון לא נמצאה הודעה חדשה שאפשר להציג.'),
        unlinked:l('Open WhatsApp in Genie to refresh the connection for previews.',
         'פתחו את WhatsApp בג׳יני כדי לרענן את החיבור לתצוגות מקדימות.'),
        storage:l('This device couldn’t open the local chat database in the background.',
         'המכשיר לא הצליח לפתוח את מסד ההודעות המקומי ברקע.'),
        assets:l('Open Genie with internet access to finish loading WhatsApp.',
         'פתחו את ג׳יני עם חיבור לאינטרנט כדי לסיים את טעינת WhatsApp.'),
        unsupported:l('This browser needs an open Genie window for local previews.',
         'בדפדפן זה נדרש חלון פתוח של ג׳יני לתצוגה מקדימה מקומית.')
       }[wake];
       hint.textContent=result||(last==='preview'?l('The last background alert included a preview.',
        'ההתראה האחרונה ברקע כללה תצוגה מקדימה.'):
        last==='unavailable'?l('The last alert arrived without a usable preview. Open Genie to sync the message.',
         'להתראה האחרונה לא הייתה תצוגה מקדימה זמינה. פתחו את ג׳יני לסנכרון ההודעה.'):
        l('This device has received WhatsApp push while Genie was in the background.',
        'המכשיר קיבל התראת WhatsApp כשג׳יני הייתה ברקע.'))
      }
     }).catch(()=>{})
    }
    else if(enabled&&name==='push')detail=l('Alerts are on.','ההתראות פעילות.');
    hint.textContent=message||detail;
    if(name==='push'&&prompts){
     const sender=window.geniePush?.senderName?.();
     if(typeof sender==='string'&&sender.trim()){
      hint.append(document.createElement('br'),l('From ','מאת '));
      add(hint,'bdi','gpSender',sender).dir='auto'
     }
    }
   }
   async function action(e){
    if(!e.isTrusted||pending||!panel.open||e.currentTarget.hidden||e.currentTarget.disabled)return;
    const state=row.dataset.state,isTest=e.currentTarget===test;
    if(state==='error'){render('checking');refresh();return}
    const fn=isTest?(state==='unconfirmed'?'enable':'test'):state==='off'?'enable':'disable';
    pending=true;generation++;
    panel.setAttribute('aria-busy','true');
    for(const button of list.querySelectorAll('button'))button.disabled=true;
    row.dataset.pending='true';
    hint.textContent=l('Waiting for a response…','בהמתנה לתשובה…');
    let next=state,message;
    try{
     const channel=notificationChannel(name);
     if(channel){
      const result=await channel[fn]();
      if(result===false)throw Error();
      if(fn==='test')message=l('Test requested. Check your notifications.','נשלחה בקשת בדיקה. כדאי לבדוק את ההתראות.');
      else next=await probe(name)
     }else{
      await request(name);next='enabled'
     }
    }catch(error){
     const denied=error?.name==='NotAllowedError'||error?.code===1;
     if(notificationChannel(name)){
      try{next=await probe(name)}catch{next=state}
     }else if(denied)next='denied';
     if(next!=='denied'&&next!=='unavailable'&&next!=='pair')message=
      name==='waClosed'&&fn==='enable'?
       l('WhatsApp didn’t confirm registration. Keep Genie running for local alerts.',
        'WhatsApp לא אישרה את הרישום. להשארת ההתראות המקומיות פעילות, השאירו את ג׳יני פתוחה.'):
      name==='geolocation'&&error?.code===3?l('Location timed out. Try again.','בדיקת המיקום ארכה זמן רב. נסו שוב.'):
      l('Couldn’t complete the request. Try again.','הבקשה לא הושלמה. נסו שוב.')
    }finally{
     pending=false;delete row.dataset.pending;
     panel.removeAttribute('aria-busy');
     if(notificationChannel(name))window.geniePush?.wa?.refresh?.();
     if(panel.open){
      render(next,message);
      for(const button of list.querySelectorAll('button'))button.disabled=false
      if(notificationChannel(name))for(const [other,check] of checks)if(name!==other&&notificationChannel(other))check()
     }
    }
   }
   primary.addEventListener('click',action);test.addEventListener('click',action);
   let generation=0;
   checks.set(name,()=>{
    const version=++generation;
    const update=(state,message)=>{
     if(panel.open&&version===generation)render(state,message)
    };
    probe(name).then(state=>update(state),()=>update('error',l('Couldn’t check. Try again.','הבדיקה נכשלה. נסו שוב.')))
   });
   render('checking')
  }
  if(window.genieWaPreview){
   const row=list.querySelector('[data-permission=wa]');
   if(row)window.genieWaPreview.control(row)
  }
  function refresh(){
   if(pending||document.hidden||!panel.open)return;
   for(const check of checks.values())check()
  }
  const controller=new AbortController(),opts={signal:controller.signal};
  window.addEventListener('focus',refresh,opts);
  window.addEventListener('geniepushchange',refresh,opts);
  document.addEventListener('visibilitychange',refresh,opts);
  panel.addEventListener('close',()=>{controller.abort();panel.remove()},{once:true});
  panel.showModal();refresh();
  return panel
 }
 window.geniePermissions={open}
})();
