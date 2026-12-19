const geniePrefs=(()=>{
 const streamKey='genie.writer.streaming',languageKey='genie.writer.language';
 const streamLanguage=()=>{
  const code=localRead(languageKey,'auto');
  return code==='he'||code==='en'?code:'auto'
 };
 // This is a recognition hint for the preview alone. Editing always hears
 // the original speech. Choose once per session to avoid interrupting a turn.
 function previewLanguage(text){
  const code=streamLanguage();
  if(code!=='auto')return code;
  const lastLetter=text.match(/\p{L}/gu)?.at(-1);
  if(!lastLetter)return stage.dir==='rtl'?'he':'';
  return /[א-ת]/u.test(lastLetter)?'he':/[a-z]/i.test(lastLetter)?'en':''
 }
 const streaming=()=>localRead(streamKey,true)===true;
 function saveStream(on,source){
  localStorage.setItem(streamKey,JSON.stringify(on));
  if(source)try{
   const entry=[new Date().toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}),source,'הכתבה חיה',on?'פעילה':'כבויה'].join(' · ');
   localStorage.setItem(logKey,JSON.stringify([entry,...localRead(logKey,[])].slice(0,10)))
  }catch{}
 }
 // The Back key alone uses this preference. Closing the app, interruptions
 // and other recording controls must keep their existing behavior.
 const recordingBackKey='genie.chat.recordingBack';
 window.recordingBackMode=()=>localRead(recordingBackKey,'save')==='ask'?'ask':'save';
 function recordingBackControls(phone=false){
  const he=stage.dir==='rtl',current=window.recordingBackMode();
  const title=he?'חזרה בזמן הקלטה':'Back while recording';
  const row=node('div','recordingBack'),choices=node('div','recordingBackChoices'),error=node('div');
  // Keep the section's icon column aligned with adjacent settings. The
  // segmented choices follow the user's reading direction in both hosts.
  row.lang=he?'he':'en';row.dataset.preference='recordingBack';choices.dir=stage.dir;
  choices.setAttribute('role','radiogroup');choices.setAttribute('aria-label',title);
  error.setAttribute('role','status');error.hidden=true;
  for(const [mode,label] of [['save',he?'לשמור טיוטה':'Save draft'],['ask',he?'לשאול אם להמשיך':'Ask to continue']]){
   const option=node('label'),radio=node('input');
   radio.type='radio';radio.name=phone?'recordingBackPhone':'recordingBackWidget';
   radio.value=mode;radio.checked=mode===current;
   radio.onclick=e=>{
    if(!e.isTrusted){e.preventDefault();return}
    try{
     localStorage.setItem(recordingBackKey,JSON.stringify(mode));
     error.hidden=true
    }catch{
     e.preventDefault();
     error.textContent=he?'לא ניתן לשמור את הבחירה במכשיר הזה.':'Couldn’t save this setting on this device.';
     error.hidden=false
    }
   };
   option.append(radio,node('span','',label));choices.append(option)
  }
  row.append(iconEl('mic',phone?'deviceSymbol':''),node('b','',title),choices,error);
  return row
 }
 const directionKey='genie.ui.direction';
 stage.dir=localRead(directionKey,'rtl')==='ltr'?'ltr':'rtl';
 Object.assign(lineArt,{
  gpDirection:'M3 7h18l-4-4m4 4-4 4M21 17H3l4-4m-4 4 4 4',
  settings:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h5m4 0h9M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M8 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  gpSound:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 6q6 6 0 12',
  gpWave:'M2 12h2q2 0 3-5t3 5 4 0 4 0h4',
  gpLight:'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  gpSpark:'M10 4Q10 13 2 13q8 0 8 9 0-9 8-9-8 0-8-9ZM19 2v6m-3-3h6',
  gpLock:'M12 2 3 6q0 12 9 16 9-4 9-16ZM8 12l3 3 5-6',
  gpLayout:'M3 5h18v14H3ZM3 14h18',
  gpLog:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2'
 });
 const defs={
  volume:['עוצמת הקול של ג׳יני','gpSound',0,100,/volume|quieter|louder|ווליום|עוצמת הקול|קול שלך|חלש יותר|חזק יותר/i],
  speed:['מהירות הגלים','gpWave',25,160,/waves?|גלים/i],
  halo:['עוצמת ההילה','gpLight',0,100,/glow|halo|הילה|זוהר/i],
  outer:['גחליליות','gpSpark',0,100,/fireflies|sparkles|גחליליות|ניצוצות/i],
  layout:['סגנון הכרטיסים','gpLayout',0,0,/borderless|widget style|סגנון הכרטיסים|בלי מסגרת|ללא מסגרת/i,{edge:'ללא מסגרת',dock:'צף'}],
  direction:['כיוון הממשק','gpDirection',0,0,/\b(?:rtl|ltr)\b|right.to.left|left.to.right|כיוון הממשק|מימין לשמאל|משמאל לימין/i,{rtl:'RTL',ltr:'LTR'}],
  streaming:['הכתבה חיה','gpWave',0,0,/streaming (?:voice |smart )?dictation|live dictation|experimental (?:feature|mode)|הכתבה (?:ה?חיה|בזמן אמת|ה?זורמת)|(?:תכונות|אפשרויות|פיצ.רים) ה?ני?סיוני|מצב ה?ני?סיוני/i,{on:'פעילה',off:'כבויה'}],
  tools:['פעולות בקול','gpLock',0,0,/voice (tools|actions)|פעולות בקול/i,{on:'פעילות',off:'שיחה בלבד'}]
 };
 // This local selector has no phone_action binding.
 const keys=Object.keys(defs);
 defs.inset=['שוליים של כרטיסים','gpLayout',4,22,null];
 defs.previewLanguage=['שפת התמלול','gpWave',0,0,null,{auto:'אוטומטי',he:'עברית',en:'English'}];
 const volKey='genie.volume',logKey='genie.prefHistory';
 const volume=()=>{const n=localRead(volKey,100);return Number.isInteger(n)&&n>=0&&n<=100?n:100};
 const format=(k,v)=>k==='inset'?v+' px':defs[k][5]?.[v]??v+'%';
 function parse(a,read){
  const text=a.text||'',found=keys.filter(k=>defs[k][4].test(text));
  const k=a.preference||(found.length===1?found[0]:null);
  if(a.spoken&&['streaming','tools'].includes(k)&&!found.includes(k))return;
  if(!keys.includes(k)||found.length>1)return;
  let v=a.value;
  const [,,min,max,,options]=defs[k];
  if(v===undefined){
   const off=/turn (?:off|.+ off)|disable|deactivate|mute|כבה|כב[הי]|השבת|השתק|בטל/i.test(text),on=/turn (?:on|.+ on)|enable|activate|הפעי?ל|הדל[יק]/i.test(text);
   if(k==='layout')v=/borderless|edge|בלי מסגרת|ללא מסגרת/i.test(text)?'edge':/dock|צף/i.test(text)?'dock':null;
   else if(k==='direction')v=/ltr|left.to.right|משמאל לימין/i.test(text)?'ltr':/rtl|right.to.left|מימין לשמאל/i.test(text)?'rtl':null;
   else if(k==='tools'||k==='streaming')v=off?'off':on?'on':null;
   else{
    const delta=/quieter|lower|slower|dim|הנמ|פחות|חלש|לאט|תאט/i.test(text)?-1:/louder|raise|faster|brighten|הגבר|יותר מהר|חזק/i.test(text)?1:0;
    const n=text.match(/-?\d+(?:\.\d+)?/g);
    if(n?.length>1)return;
    v=n?.[0]??(off?min:on?max:delta?Math.max(min,Math.min(max,read(k)+delta*10)):null)
   }
  }
  if(options){if(!Object.hasOwn(options,v))return}
  else{if(!/^\d{1,3}$/.test(String(v))||+v<min||+v>max)return;v=+v}
  return {k,v}
 }
 function open(host,a){
  let policy=null,timeout,controller,dead=false;
  const root=node('div','gp');host.append(root);
  const read=k=>k==='inset'?widgetMargin():k==='previewLanguage'?streamLanguage():k==='streaming'?(streaming()?'on':'off'):k==='volume'?volume():k==='layout'?widgetStyle:k==='direction'?stage.dir:k==='tools'?policy?(policy.enabled?'on':'off'):null:style[k];
  const proposed=parse(a,read);
  function clear(){clearTimeout(timeout);root.replaceChildren();host.scrollTop=0}
  function row(k){
   const el=node('div','gpRow');el.append(iconEl(defs[k][1]),node('b','',defs[k][0]));return el
  }
  function history(){
   clear();root.append(btn('חזרה להגדרות','gpBack',()=>home()),node('h3','','שינויים אחרונים'));
   const log=localRead(logKey,[]);
   if(!log.length)root.append(node('p','','עדיין אין שינויים במכשיר הזה.'));
   for(const e of log)root.append(node('div','gpItem',e))
  }
  function home(message=''){
   clear();
   if(message)root.append(node('div','gpNote',message));
   const group=node('div','gpGroup');root.append(group);
   for(const k of [...keys.slice(0,4),'inset']){
    const el=row(k),range=node('input'),value=node('output','',format(k,read(k)));
    range.type='range';range.min=defs[k][2];range.max=defs[k][3];range.value=read(k);range.dir='ltr';
    range.setAttribute('aria-label',defs[k][0]);range.name=k;
    range.oninput=()=>{value.textContent=format(k,+range.value);range.style.setProperty('--filled',100*(range.value-range.min)/(range.max-range.min)+'%')};
    range.oninput();
    range.onchange=e=>{if(e.isTrusted&&+range.value!==read(k))review(k,+range.value,false)};
    el.append(value,range);group.append(el)
   }
   for(const k of ['layout','direction']){
    const el=row(k),seg=node('div','gpSeg');
    seg.dataset.preference=k;seg.setAttribute('role','group');seg.setAttribute('aria-label',defs[k][0]);
    for(const v of k==='layout'?['dock','edge']:['rtl','ltr']){
     const b=btn(format(k,v),'',()=>{if(read(k)!==v)review(k,v,false)});
     if(k==='direction'){b.dir='ltr';b.title=v==='rtl'?'מימין לשמאל':'משמאל לימין'}
     b.setAttribute('aria-pressed',String(read(k)===v));seg.append(b)
    }
    el.append(seg);group.append(el)
   }
   group.append(recordingBackControls());
   const lab=btn(null,'gpSecurity streamSetting',()=>review('streaming',streaming()?'off':'on',false));
   lab.dataset.preference='streaming';
   const label=node('div','');
   label.append(node('b','','הכתבה חיה'),node('small','','ניסיוני · תמלול מיידי וסימון הנחיות בצבע'));
   lab.append(iconEl('gpWave'),label,node('span','',format('streaming',read('streaming'))),iconEl('next'));
   root.append(lab);
   if(streaming()){
    const el=row('previewLanguage'),seg=node('div','gpSeg');
    el.classList.add('previewLanguage');seg.dataset.preference='previewLanguage';
    seg.setAttribute('role','group');seg.setAttribute('aria-label','שפת התמלול החי');
    for(const [v,label] of Object.entries(defs.previewLanguage[5])){
     const b=btn(label,'',()=>{if(v!==streamLanguage())review('previewLanguage',v,false)});
     b.setAttribute('aria-pressed',String(v===streamLanguage()));seg.append(b)
    }
    el.append(seg);root.append(el)
   }
   const secure=btn(null,'gpSecurity',()=>review('tools',policy.enabled?'off':'on',false));
   secure.disabled=!policy||policy.version<0;
   secure.append(iconEl('gpLock'),node('b','','פעולות בקול'),node('span','',secure.disabled?'לא זמין':format('tools',read('tools'))),iconEl('next'));
   root.append(secure,node('small','','שינוי הרשאה דורש Touch ID. כל הצעה של ג׳יני מחכה לאישור שלך.'));
   const replay=btn('היסטוריית כתיבה · Compose Replay','gpBack',()=>window.open('/compose','_blank','noopener'));
   replay.prepend(iconEl('gpLog'));root.append(replay);
   const log=btn('שינויים אחרונים','gpBack',history);log.prepend(iconEl('gpLog'));root.append(log)
  }
  function review(k,v,source){
   clear();
   pending=false;
   const old=read(k),version=policy?.version;
   if(old===v)return home('ההגדרה כבר מעודכנת');
   if(old===null)return home('לא ניתן לבדוק הרשאה כרגע');
   const expires=Date.now()+45000;
   const readyAt=performance.now()+(source?450:0);
   const panel=node('div','gpReview'),comparison=node('div','gpCompare');
   for(const [label,n] of [['עכשיו',old],['אחרי אישור',v]]){
    const cell=node('div');cell.append(node('small','',label),node('strong','',format(k,n)));comparison.append(cell);
    if(n===old)comparison.append(node('span','',stage.dir==='rtl'?'←':'→'))
   }
   panel.append(iconEl(defs[k][1]),node('small','',source||'בחירה ידנית'),node('h3','',defs[k][0]),comparison);
   const note=node('p','',k==='previewLanguage'?'בחירת השפה מסייעת לזיהוי המילים הראשונות בתצוגה החיה. במצב אוטומטי ג׳יני נעזרת בשפת הטיוטה ובכיוון הממשק. אפשר להמשיך להכתיב בשתי השפות.':k==='streaming'?(v==='on'?'המילים יופיעו תוך כדי דיבור. תוכן ההודעה יסומן בטורקיז, הוראות עריכה באפרסק, תיקונים בוורוד ובקשות לג׳יני בסגול. הסימון זמני ויכול להשתנות בזמן הדיבור.':'הטיוטה תתעדכן אחרי הפסקה בדיבור. אפשר להמשיך לערוך ולבקש הקראה בקול.'):k==='tools'?(v==='on'?'ג׳יני תוכל לפתוח כלים ולבצע פעולות בקול בכל השיחות במחשב הזה.':'כל השיחות במחשב הזה יוגבלו לדיבור. חידוש ההרשאה דרך ההגדרות בלבד.'):'השינוי יישמר במכשיר הזה בלבד.');
   const actions=node('div','gpBtns'),cancel=btn('ביטול','',()=>home());
   const accept=btn(k==='tools'?'אישור ב־Touch ID':'אישור השינוי','',async e=>{
    if(performance.now()<readyAt||!e.isTrusted||!document.hasFocus()||document.hidden||!accept.isConnected||host!==widgetHost||expansion||!floatLayer.hasAttribute('data-expanded')||accept.disabled)return;
    if(Date.now()>=expires||old!==read(k))return home('הבקשה פגה. אפשר לנסות שוב.');
    clearTimeout(timeout);accept.disabled=cancel.disabled=true;
    try{
     if(k==='tools'){
      controller=new AbortController();
      note.textContent='ממתינה לזיהוי במחשב…';
      const r=await fetch('/genie-policy',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:v==='on',version})});
      if(!r.ok)throw Error();
      policy=await r.json();
     }else if(k==='previewLanguage'){
      localStorage.setItem(languageKey,JSON.stringify(v))
     }else if(k==='streaming'){
      saveStream(v==='on');
     }else if(k==='volume'){
      localStorage.setItem(volKey,String(v));
      if(call?.speaker)call.speaker.gain.setTargetAtTime(v/100,call.ctx.currentTime,.025)
     }else if(k==='direction'){
      localStorage.setItem(directionKey,JSON.stringify(v));stage.dir=v;
      if(active){updateDraft();syncThread()}
     }else if(k==='inset'){
      localStorage.setItem(marginKey,JSON.stringify(v));setWidgetMargin(v)
     }else if(k==='layout'){
      localStorage.setItem(widgetPref,JSON.stringify(v));widgetStyle=v;alarmStyle=null;paintLook()
     }else{
      localStorage.setItem(storageKey,JSON.stringify({...style,[k]:v}));style[k]=v;
      const slider=by('opacity-'+k);if(slider)updateControl(slider)
     }
    }catch{if(!dead)home('השינוי לא אושר. אפשר לפתוח שוב את ההגדרות.');return}
    const entry=[new Date().toLocaleString('he-IL',{dateStyle:'short',timeStyle:'short'}),source||'ידני',defs[k][0],format(k,old)+' ← '+format(k,v)].join(' · ');
    try{localStorage.setItem(logKey,JSON.stringify([entry,...localRead(logKey,[])].slice(0,10)))}catch{}
    if(!dead)home('נשמר · '+defs[k][0]+' · '+format(k,v))
   });
   actions.append(accept,cancel);panel.append(note,actions);root.append(panel);
   timeout=setTimeout(()=>home('פג תוקף הבקשה'),45000)
  }
  let pending=true;
  const onVisibility=()=>{if(document.hidden&&root.querySelector('.gpReview'))host.resetPrefs()};
  document.addEventListener('visibilitychange',onVisibility);
  host.resetPrefs=()=>{pending=false;controller?.abort();home()};
  host.disposePrefs=()=>{dead=true;document.removeEventListener('visibilitychange',onVisibility);clearTimeout(timeout);controller?.abort()};
  home();
  const source=a.spoken?'הצעה משיחה עם ג׳יני':'בקשה בהקלדה';
  if(proposed&&proposed.k!=='tools')review(proposed.k,proposed.v,source);
  fetch('/genie-policy',{cache:'no-store'}).then(r=>r.json()).then(p=>{
   if(dead||typeof p.enabled!=='boolean')return;
   policy=p;
   if(pending&&proposed?.k==='tools'&&root.querySelector('.gpSecurity:not(.streamSetting)'))review('tools',proposed.v,source);
   else if(root.querySelector('.gpSecurity:not(.streamSetting)')){
    const b=root.querySelector('.gpSecurity:not(.streamSetting)');b.disabled=p.version<0;
    if(!b.disabled)b.querySelector('b+span').textContent=format('tools',read('tools'))
   }
  }).catch(()=>{});
  requestAnimationFrame(()=>{if(widgetHost===host&&widgetOpen()&&!expansion)showDetails()});
  return proposed?{status:'confirm',summary:'נדרש אישור במסך ההגדרות. לא בוצע שינוי.'}:{status:'shown',summary:'מסך ההגדרות נפתח. לא בוצע שינוי.'}
 }
 return {open,volume,streaming,streamLanguage,previewLanguage,saveStream,recordingBackControls,matches:t=>!/(?:הודעה|שלח|תזכיר|פגישה|טיימר|remind|message|send |timer|event)/i.test(t)&&(/settings|הגדרות/i.test(t)||keys.some(k=>defs[k][4].test(t)))}
})();
