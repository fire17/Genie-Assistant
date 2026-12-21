// Keep the native prompts in the originating tap, especially Web Push on iOS.
// Opening the panel only reads permission states. No positions or recordings
// are saved, and a late media response is stopped even if the sheet has closed.
;(()=>{
 const iconPaths={
  shield:'M12 2 3.5 5v6c0 5 3.6 8.8 8.5 11 4.9-2.2 8.5-6 8.5-11V5z M8 12l2.6 2.6L16 9',
  push:'M5.5 10a6.5 6.5 0 0 1 13 0c0 3 1 5 2 6.5H3.5c1-1.5 2-3.5 2-6.5ZM9 20a4.2 4.2 0 0 0 6 0',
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
  if(name==='push')return !!window.geniePush;
  return name==='geolocation'?!!navigator.geolocation?.getCurrentPosition:!!navigator.mediaDevices?.getUserMedia
 }
 async function probe(name){
  if(!supported(name))return 'unavailable';
  if(name==='push'){
   const state=await window.geniePush.status();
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
   push:[l('Notifications','התראות'),l('Get alerts on this device.','קבלת התראות במכשיר הזה.')],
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
  const checks=[];
  let pending=false;
  const done=add(panel,'button','gpDone',l('Done','סיום'));
  done.type='button';done.autofocus=true;
  done.addEventListener('click',()=>panel.close());
  panel.addEventListener('keydown',e=>e.stopPropagation());
  for(const [name,[label,description]] of Object.entries(options)){
   const row=add(list,'div','gpRow');
   row.dataset.permission=name;row.setAttribute('role','group');row.setAttribute('aria-label',label);
   icon(add(row,'span','gpIcon'),name);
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
   test.type='button';test.setAttribute('aria-label',l('Send test notification','שליחת התראת בדיקה'));
   function render(state,message){
    const enabled=state==='enabled',push=name==='push';
    row.dataset.state=state;
    const denied=state==='denied',unavailable=state==='unavailable';
    const subscribed=push&&(enabled||state==='offline');
    const prompts=state==='off'||subscribed;
    const action=state==='error'?l('Retry','שוב'):push?(subscribed?l('Turn off','כיבוי'):l('Turn on','הפעלה')):l('Allow','אישור');
    primary.textContent=action;
    primary.setAttribute('aria-label',action+' · '+label);
    primary.hidden=!prompts&&state!=='error';test.hidden=!(enabled&&push);
    status.hidden=prompts||state==='pair'||state==='error';
    status.replaceChildren();
    if(!status.hidden){
     if(enabled)icon(status,'check');
     status.append(enabled?l('Allowed','מאושר'):denied?l('Blocked','חסום'):unavailable?l('Unavailable','לא זמין'):l('Checking…','בבדיקה…'))
    }
    let detail=description;
    if(denied)detail=ios?
     l('Access is off. Check your device settings.','הגישה חסומה. אפשר לבדוק בהגדרות המכשיר.'):
     l('Check permissions in your browser or device settings.','בדקו את ההרשאות בדפדפן או בהגדרות המכשיר.');
    else if(unavailable)detail=push&&ios?
     l('Open Genie from the Home Screen on a supported device.','יש לפתוח את ג׳יני ממסך הבית במכשיר נתמך.'):
     l('This browser can’t request access.','הדפדפן הזה לא מאפשר לבקש גישה.');
    else if(state==='pair')detail=l('Connect a Genie Chat agent for background alerts.','לקבלת התראות ברקע יש לחבר סוכן של Genie Chat.');
    else if(state==='offline')detail=l('Alerts are on. The agent is offline.','ההתראות פעילות. הסוכן לא מחובר כרגע.');
    else if(enabled&&push)detail=l('Alerts are on.','ההתראות פעילות.');
    hint.textContent=message||detail;
    if(push&&prompts){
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
    const fn=isTest?'test':state==='off'?'enable':'disable';
    pending=true;generation++;
    panel.setAttribute('aria-busy','true');
    for(const button of list.querySelectorAll('button'))button.disabled=true;
    row.dataset.pending='true';
    hint.textContent=l('Waiting for a response…','בהמתנה לתשובה…');
    let next=state,message;
    try{
     if(name==='push'){
      const result=await window.geniePush[fn]();
      if(result===false)throw Error();
      if(isTest)message=l('Test requested. Check your notifications.','נשלחה בקשת בדיקה. כדאי לבדוק את ההתראות.');
      else next=await probe(name)
     }else{
      await request(name);next='enabled'
     }
    }catch(error){
     const denied=error?.name==='NotAllowedError'||error?.code===1;
     if(name==='push'){
      try{next=await probe(name)}catch{next=state}
     }else if(denied)next='denied';
     if(next!=='denied'&&next!=='unavailable'&&next!=='pair')message=
      name==='geolocation'&&error?.code===3?l('Location timed out. Try again.','בדיקת המיקום ארכה זמן רב. נסו שוב.'):
      l('Couldn’t complete the request. Try again.','הבקשה לא הושלמה. נסו שוב.')
    }finally{
     pending=false;delete row.dataset.pending;
     panel.removeAttribute('aria-busy');
     if(panel.open){
      render(next,message);
      for(const button of list.querySelectorAll('button'))button.disabled=false
     }
    }
   }
   primary.addEventListener('click',action);test.addEventListener('click',action);
   let generation=0;
   checks.push(()=>{
    const version=++generation;
    const update=(state,message)=>{
     if(panel.open&&version===generation)render(state,message)
    };
    probe(name).then(state=>update(state),()=>update('error',l('Couldn’t check. Try again.','הבדיקה נכשלה. נסו שוב.')))
   });
   render('checking')
  }
  function refresh(){
   if(pending||document.hidden||!panel.open)return;
   for(const check of checks)check()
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
