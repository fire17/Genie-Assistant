// Calendar and countdowns share the local device clock. No permissions to the
// device's native alarms or calendar are implied by a successful local save.
const {parseWhen,showSchedule,scheduleState,previewAlarm,deviceClockEvent}=(()=>{
 const pad=x=>String(x).padStart(2,'0');
 const dateKey=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
 const hhmm=d=>pad(d.getHours())+':'+pad(d.getMinutes());
 const plusDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n,12);
 const isDate=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&dateKey(new Date(s+'T12:00'))===s;
 const isTime=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
 const localStamp=(date,time)=>+new Date(date+'T'+time);
 const normalize=s=>String(s||'').trim().toLowerCase().replace(/[?!,،]/g,' ').replace(/[\u0591-\u05c7]/g,'').replace(/(?:^|\s)([ובל]{1,2})[-–־](?=\S)/g,' $1').replace(/\s+/g,' ').replace(/[.]$/,'').trim();
 const wordRows=['אפס zero','אחד אחת one a an','שתי שני שתים שתיים שניים two','שלוש שלושה שלש three','ארבע ארבעה four','חמש חמישה five','שש שישה ששה six','שבע שבעה seven','שמונה שמונה eight','תשע תשעה nine','עשר עשרה ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
 const nums={};wordRows.forEach((r,i)=>r.split(' ').forEach(k=>nums[k]=i));
 for(const k of Object.keys(nums))if(/^[א-ת]/.test(k)&&nums[k]>0&&nums[k]<10){
  for(const suf of ['עשר','עשרה'])nums[k+' '+suf]=nums[k]+10
 }
 nums['אחת עשרה']=11;nums['אחד עשר']=11;nums['שתים עשרה']=nums['שתיים עשרה']=12;
 for(const [word,n] of Object.entries({'עשרים':20,'שלושים':30,'ארבעים':40,'חמישים':50,'שישים':60,'תשעים':90,twenty:20,thirty:30,forty:40,fifty:50,sixty:60})){
  nums[word]=n;
  for(const [k,i] of Object.entries(nums))if(i>0&&i<10&&/^[א-ת]/.test(k)===/^[א-ת]/.test(word))nums[word+' '+(/^[א-ת]/.test(k)?'ו':'')+k]=n+i
 }
 const numeric=s=>Number.isFinite(+s)?+s:nums[s];
 const words='(?:[0-9]+(?:\\.[0-9]+)?|'+Object.keys(nums).sort((a,b)=>b.length-a.length).join('|')+')';
 const hours='(?:[0-9]{1,2}|'+Object.keys(nums).filter(k=>nums[k]<=23&&k!=='a'&&k!=='an').sort((a,b)=>b.length-a.length).join('|')+')';
 const heDays=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
 const enDays=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
 const months=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
 const enMonths=['january','february','march','april','may','june','july','august','september','october','november','december'];
 const numberDay=(day,month,year,now)=>{
  let y=year?+year+(year.length===2?2000:0):now.getFullYear();
  if(!year&&new Date(y,+month-1,+day,23,59,59)<now)y++;
  return [y,pad(month),pad(day)].join('-')
 };
 function takeDate(s,now){
  let date,match;
  const take=(re,func)=>{
   if(match)return;
   const m=s.match(re);if(!m)return;
   match=m[0];date=func(...m.slice(1));s=s.replace(match,' ')
  };
  take(/(?:^|\s)(?:[ובל]*)(\d{4}-\d\d-\d\d)(?=$|\s)/,x=>x);
  take(/(?:^|\s)(?:[ובל]*)(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?(?=$|\s)/,(d,m,y)=>numberDay(d,m,y,now));
  take(new RegExp('(?:^| )ב?ה?(\\d{1,2}) ב?('+months.join('|')+')(?: (\\d{4}))?(?=$| )'),(d,m,y)=>numberDay(d,months.indexOf(m)+1,y,now));
  take(new RegExp('(?:^| )('+enMonths.join('|')+') (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?(?=$| )'),(m,d,y)=>numberDay(d,enMonths.indexOf(m)+1,y,now));
  take(/(?:^|\s)(?:[ובל]*)(מחרתיים|מחר|היום|מחרתים|יום אחרי מחר|day after tomorrow|tomorrow|today)(?=\s|$)/,v=>dateKey(plusDays(now,/^(היום|today)$/.test(v)?0:/^(מחר|tomorrow)$/.test(v)?1:2)));
  take(/(?:^|\s)(?:(?:ב?עוד|in) )(\d+(?= ימים| days?)|יומיים|שבוע)(?: ימים| days?)?(?=\s|$)/,(n)=>dateKey(plusDays(now,n==='שבוע'?7:n==='יומיים'?2:Number(n))));
  take(new RegExp('(?:^| )ו?[בל]?(?:יום )?('+heDays.join('|')+')( הבא)?(?= |$)(?! (?:ימים|שניות|דקות|שעות|טיימרים))'),w=>dateKey(plusDays(now,(heDays.indexOf(w)-now.getDay()+7)%7||7)));
  take(new RegExp('(?:^| )(?:next |on )?('+enDays.join('|')+')(?= |$)'),w=>dateKey(plusDays(now,(enDays.indexOf(w)-now.getDay()+7)%7||7)));
  return {date,s:s.replace(/\s+/g,' ').trim()}
 }
 const relativeRE=new RegExp('(?:^| )((?:ל?ב?עוד |בעוד כ|בעוד כ |בעוד|למשך |in |for |after |ל|ב)?)(?:('+words+'|חצי|רבע|half(?: an)?|a quarter(?: of an)?) ?)?(שעתיים|שעתים|שעה|שעות|דקה|דקות|שנייה|שניה|שניות|hours?|hrs?|minutes?|mins?|seconds?|secs?)( וחצי| ורבע| and a half)?(?=$| )','g');
 function takeDelay(s){
  let seconds=0,duration=0,prev='seconds';
  const rest=s.replace(/(?:^| )לשעה (?=[0-9]|אחת|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)/g,' בשעה ').replace(/ (?:ו|and )(?=\S+)/g,(v,i,str)=>/(שעה|דקה|שעתיים|שעות|דקות|hours?|minutes?)$/.test(str.slice(0,i))&&!/^(חצי|רבע|a half)/.test(str.slice(i+v.length))?' ':v)
   .replace(relativeRE,(all,prefix,n,u,extra)=>{
    if(!n&&!/^(שעתיים|שעתים|שעה|דקה|שנייה|שניה)$/.test(u))return all;
    if(!n&&u==='שעה'&&prefix==='ב')return all;
    let amount=/^(שעתיים|שעתים)$/.test(u)?2:!n?1:/^(חצי|half)/.test(n)?.5:/^(רבע|a quarter)/.test(n)?.25:numeric(n);
    if(extra)amount+=extra===' ורבע'?.25:.5;
    if(/^(למשך |for |ל)$/.test(prefix))prev='duration';else if(prefix)prev='seconds';
    const count=amount*(/^(שעת|שעה|שעו|hour|hr)/.test(u)?3600:/^(דק|min)/.test(u)?60:1);
    if(prev==='duration')duration+=count;else seconds+=count;
    return ' '
   });
  return {s:rest.replace(/\s+/g,' ').trim(),seconds:Math.round(seconds)||undefined,duration:Math.round(duration)||undefined}
 }
 const clockRE=new RegExp('(?:^| )((?:ו?[בל]?(?:שעה|שעות) ?|(?:at|by|until|to|for) |ו?[בל] ?)?)(רבע ל|חצי אחרי |half past |quarter (?:past|to) )?('+hours+')(?:(?::(\\d{1,2}))| (וחצי|ורבע|וחמש|ועשר|ועשרים|וחמישה|שלושים|וחמישים|וארבעים))?(?: ?(am|pm))?(?=$| )','g');
 function parseText(text,now){
  let s=normalize(text),when={};
  const byDate=takeDate(s,now);s=byDate.s;if(byDate.date)when.date=byDate.date;
  const rel=takeDelay(s);s=rel.s;if(rel.seconds||rel.duration)when.seconds=(rel.seconds||0)+(rel.duration||0);
  const dayPart=/(?:^|\s)(אחרי הצהריים|אחר הצהריים|אחה[״"]?צ|אחר הצהרים|ב?צהריים|ב?צהרים|ב?ערב|ב?בוקר|ב?לילה|הלילה|הערב|הבוקר|חצות|(?:in the )?morning|(?:in the )?afternoon|(?:in the )?evening|(?:at )?night|tonight|noon|midnight)(?=$|\s)/;
  let part=s.match(dayPart)?.[1];s=s.replace(dayPart,' ').trim();
  if(part==='הערב'||part==='הבוקר'||part==='הלילה'||part==='tonight')when.date??=dateKey(now);
  let ambiguous,invalid,explicit=false;
  s=s.replace(clockRE,(all,prefix,before,h,m,after,ampm)=>{
   if(when.time||(!prefix&&!before&&!m&&!after&&!ampm&&!part&&s.trim()!==all.trim()))return all;
   let hour=numeric(h),mins=+m||0;
   if(after)mins=({'וחצי':30,'ורבע':15,'וחמש':5,'ועשר':10,'ועשרים':20,'וחמישה':5,'שלושים':30,'וחמישים':50,'וארבעים':40})[after]||0;
   if(before)mins=before.includes('half')||before.includes('חצי')?30:15;
   if(before==='רבע ל'||before==='quarter to '){hour=(hour+23)%24;mins=45}
   if(hour>23||mins>59){invalid=true;return ' '}
   const p=ampm||part||'';
   if(!p&&!m&&!/^0/.test(h)&&hour>=1&&hour<12)ambiguous=hour;
   if(hour<12&&(/(אחר|אחה|צהר|ערב|pm|afternoon|evening|tonight)/.test(p)||(/לילה|night/.test(p)&&hour>5)||(!p&&!m&&hour>=1&&hour<=6)))hour+=12;
   if(hour===12&&/בוקר|לילה|am|night|חצות/.test(p))hour=0;
   explicit=true;when.time=pad(hour)+':'+pad(mins);return ' '
  });
  if(!when.time&&part&&!invalid)when.time=/(חצות|midnight)/.test(part)?'00:00':/בוקר|morning/.test(part)?'08:00':/אחר|אחה|afternoon/.test(part)?'16:00':/צהר|noon/.test(part)?'12:00':/לילה|night/.test(part)&&part!=='tonight'?'22:00':'19:00';
  return {when,rel,part,explicit,ambiguous,invalid,s:s.replace(/\s+/g,' ').trim()}
 }
 function parseWhen(text,now=new Date()){return parseText(text,new Date(now)).when}
 parseWhen.remainder=(text,now=new Date())=>parseText(text,new Date(now)).s;
 // Schedule data
 const storage='nima.clock.v1';
 let model={events:[],clocks:[]},draft=null,host=null,root=null,current=null,kind=null,listDate=null,audio=null;
 const clockLabel={timer:'טיימר',alarm:'שעון מעורר',reminder:'תזכורת'};
 const clockKind=n=>Object.hasOwn(clockLabel,n);
 const deviceClocks=typeof GenieHost!=='undefined'&&typeof GenieHost.clockData==='function';
 let clockActive=!deviceClocks,delivery='';
 function loadClocks(){
  try{
   const raw=deviceClocks?GenieHost.clockData():sessionStorage.getItem(storage);
   if(!raw||raw===JSON.stringify(model))return;
   const saved=JSON.parse(raw);
   if(Array.isArray(saved?.events)&&Array.isArray(saved?.clocks)){
    model=saved;
    if(current)current=[...model.events,...model.clocks].find(i=>i.id===current.id)||null
   }
  }catch{}
 }
 loadClocks();
 function persist(){
  try{
   if(deviceClocks){
    delivery=GenieHost.saveClocks(JSON.stringify(model));
    if(delivery==='error')phoneToast('לא ניתן לשמור את התזמון במכשיר');
   }else sessionStorage.setItem(storage,JSON.stringify(model))
  }catch{delivery='error'}
  syncClockTicks()
 }
 function clockHint(){
  if(!deviceClocks)return 'ההתראות פעילות כשהלשונית פתוחה';
  return GenieHost.exactClocks()?'התזמון נשמר במכשיר':'התזמון משוער · אפשר לאשר תזמון מדויק בהגדרות ג׳יני'
 }
 function deviceClockEvent(event){
  if(!deviceClocks)return;
  if(event==='pause'){
   clockActive=false;syncClockTicks();for(const c of model.clocks)stopRing(c);return
  }
  if(event==='clockResume'){
   loadClocks();clockActive=true;syncClockTicks();
   if(root?.isConnected&&!draft)draw()
  }
  tick()
 }
 const id=()=>crypto.randomUUID();
 const sortedEvents=date=>model.events.filter(e=>!date||e.date===date).sort((a,b)=>a.at-b.at);
 const pretty=d=>new Date(d+'T12:00').toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long'});
 const shortDay=d=>d===dateKey(new Date())?'היום':d===dateKey(plusDays(new Date(),1))?'מחר':pretty(d);
 const secsToText=s=>[Math.floor(s/3600)?Math.floor(s/3600)+' שע׳':'',Math.floor(s/60)%60?Math.floor(s/60)%60+' דק׳':'',s%60?s%60+' שנ׳':''].filter(Boolean).join(' ');
 const remain=c=>Math.max(0,c.ringing?0:c.paused?c.left:c.at-Date.now());
 const howLong=ms=>{
  const sec=Math.ceil(Math.max(0,ms)/1000);
  return [sec>=3600?pad(Math.floor(sec/3600)):null,pad(Math.floor(sec/60)%60),pad(sec%60)].filter(Boolean).join(':')
 };
 function scheduleState(){
  const open=root?.isConnected&&host?.contains(root)&&!root.closest('[hidden]');
  return {kind:open?kind:null,pending:!!draft&&!!open,missing:open&&draft?missing(draft):[],draft:open&&draft?{...draft}:null,activeTimers:model.clocks.filter(c=>c.kind==='timer').length,activeAlarms:model.clocks.filter(c=>c.kind==='alarm'&&c.enabled!==false).length}
 }
 function makeAudio(){
  if(!window.AudioContext||audio?.state==='running')return;
  try{audio??=new AudioContext();audio.resume().catch(()=>{})}catch{}
 }
 // The first scheduling gesture unlocks the tone; an assistant voice command
 // may also reuse a user gesture on the voice bar.
 for(const event of ['pointerdown','keydown','click'])document.addEventListener(event,e=>{
  if(e.isTrusted&&(model.clocks.length||e.target?.closest('#utilityHost,#stripe,#live,#wake')))makeAudio()
 },true);
 function songStore(key,file){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-local-alarms',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('songs');
   req.onerror=()=>reject(req.error);
   req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('songs',file===undefined?'readonly':'readwrite'),store=tx.objectStore('songs');
    const op=file===undefined?store.get(key):file?store.put(file,key):store.delete(key);
    tx.oncomplete=()=>{db.close();resolve(op.result)};
    tx.onabort=()=>{db.close();reject(tx.error)}
   }
  })
 }
 const playing=new Map();
 function stopRing(c){
  const playback=playing.get(c.id);if(!playback)return;
  playing.delete(c.id);clearTimeout(playback.timer);playback.track?.stop();playback.gain.disconnect()
 }
 async function chime(c){
  const pref=c.prefs||{};
  if(!audio||pref.tone==='quiet'||playing.has(c.id))return;
  const gain=audio.createGain(),volume=(pref.volume??70)/100,state={gain};
  playing.set(c.id,state);gain.connect(audio.destination);
  gain.gain.setValueAtTime(pref.ramp?volume*.08:volume,audio.currentTime);
  if(pref.ramp)gain.gain.linearRampToValueAtTime(volume,audio.currentTime+pref.ramp);
  if(pref.tone==='song'&&pref.song){
   try{
    const file=await songStore(pref.song),buffer=await audio.decodeAudioData(await file.arrayBuffer());
    if(playing.get(c.id)!==state)return;
    const track=state.track=audio.createBufferSource();track.buffer=buffer;track.loop=true;track.connect(gain);track.start();return
   }catch{if(playing.get(c.id)===state)phoneToast('השיר לא זמין · מופעל צלצול רגיל')}
  }
  function ring(){
   if(playing.get(c.id)!==state)return;
   const soft=pref.tone==='soft';
   for(const [i,hz] of (soft?[392,493.88,587.33,783.99]:[660,880,1108.73]).entries()){
    const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+i*(soft?.34:.19);
    o.frequency.value=hz;g.gain.setValueAtTime(.00001,t);g.gain.linearRampToValueAtTime(.107,t+(soft?.18:.025));g.gain.exponentialRampToValueAtTime(.0002,t+(soft?1.25:.6));
    o.connect(g).connect(gain);o.start(t);o.stop(t+1.4)
   }
   state.timer=setTimeout(ring,3000)
  }
  ring()
 }
 const drawIfVisible=()=>{if(root?.isConnected&&host?.contains(root))draw()};
 function deleteClock(item){
  stopRing(item);
  model.clocks=model.clocks.filter(c=>c!==item);
  if(item===current)current=model.clocks.find(c=>c.kind===kind)||null;
  persist();drawIfVisible()
 }
 function completeReminder(c){
  notified.delete(c.id);stopRing(c);c.ringing=false;
  model.done=[{...c},...(model.done||[]).filter(a=>a.id!==c.id)].slice(0,30);
  if(c.days?.length){c.at=nextAlarm(c.time,c.days);c.span=c.at-Date.now();persist();drawIfVisible()}
  else deleteClock(c)
 }
 function postpone(item){
  if(!model.clocks.includes(item))return;
  stopRing(item);notified.delete(item.id);item.ringing=false;item.paused=false;item.span=(item.prefs?.snooze||5)*60000;item.at=Date.now()+item.span;item.nudged=item.at;
  persist();drawIfVisible()
 }
 function trigger(item){
  if(deviceClocks)makeAudio();
  item.ringing=true;persist();drawIfVisible();chime(item);
  const summary=item.kind==='timer'?'הזמן נגמר':item.kind==='alarm'?'הגיע הזמן לקום':'הגיע הזמן';
  if(typeof scheduleAlert==='function')scheduleAlert({kind:item.kind,id:item.id,title:item.title,summary,minutes:item.prefs?.snooze,silence:()=>stopRing(item),dismiss:()=>{
   if(item.kind==='reminder')completeReminder(item);
   else if(item.kind==='alarm')finishAlarm(item);
   else deleteClock(item);
   const target=item.prefs?.trigger;
   if(['agenda','weather','timer'].includes(target))runQuick(target==='timer'?{kind:'timer',action:'new',seconds:600}:{kind:target})
  },snooze:item.prefs?.snooze===0?null:()=>postpone(item)})
 }
 const notified=new Set();
 const running=c=>c&&c.enabled!==false&&!c.paused&&!notified.has(c.id);
 let clockTicks=null;
 // Native alarms own delivery while the surface is paused. Browser clocks
 // retain their existing cadence, even when the tab is temporarily hidden.
 function syncClockTicks(){
  if(clockActive&&model.clocks.some(running)){
   clockTicks??=setInterval(tick,220)
  }else if(clockTicks!==null){
   clearInterval(clockTicks);clockTicks=null;
   if(clockActive)paintClocks()
  }
 }
 function tick(){
  if(!clockActive)return;
  for(const c of model.clocks){
   if(!running(c))continue;
   if(c.at>Date.now()){
    if(c.prefs?.before&&c.nudged!==c.at&&c.at-Date.now()<=c.prefs.before*60000){
     c.nudged=c.at;persist();phoneToast(c.title+' · '+hhmm(new Date(c.at)))
    }
    continue
   }
   notified.add(c.id);trigger(c)
  }
  paintClocks()
 }
 function paintClocks(){
  if(!root?.isConnected||!model.clocks.length)return;
  root.planner?.clockTick?.();
  root.querySelectorAll('[data-clock]').forEach(n=>{
   const c=model.clocks.find(it=>it.id===n.dataset.clock);if(!c)return;
   const wait=remain(c),t=howLong(wait);
   if(n.textContent!==t)n.textContent=t;
   const ring=n.closest('.scRing')?.querySelector('.scMeter');
   if(ring)ring.style.strokeDashoffset=String(100-100*Math.min(1,wait/c.span))
  })
 }
 syncClockTicks();document.addEventListener('visibilitychange',tick);
 function clockAction(c,action){
  if(c.kind==='alarm'){
   if(action==='pause'||action==='resume')return toggleAlarm(c,action==='resume');
   if(action==='stop'&&c.days?.length)return finishAlarm(c)
  }
  if(action==='pause'&&!c.paused&&!c.ringing){c.left=remain(c);c.paused=true}
  if(action==='resume'&&c.paused){c.at=Date.now()+c.left;c.paused=false;makeAudio()}
  if(action==='snooze'){postpone(c);return}
  if(['stop','cancel'].includes(action)){deleteClock(c);return}
  if(action==='add'){
   c.span+=60000;if(c.paused)c.left+=60000;else c.at+=60000
  }
  persist();drawIfVisible()
 }
 function missing(d){
  if(d.kind==='timer')return d.seconds>0&&d.seconds<=365*86400?[]:['seconds'];
  const need=[];
  if((d.kind==='event'||d.kind==='reminder')&&!d.title?.trim())need.push('title');
  if((d.kind==='event'||d.date)&&!isDate(d.date))need.push('date');
  if(!isTime(d.time))need.push('time');
  if(d.kind==='event'&&(!Number.isInteger(d.duration)||d.duration<1||d.duration>1440))need.push('duration');
  if(!need.includes('date')&&isDate(d.date)&&isTime(d.time)){
   const when=localStamp(d.date,d.time);
   if(hhmm(new Date(when))!==d.time)need.push('invalidTime');
   else if((d.absolute||when)<=Date.now())need.push('past')
  }
  if(d.unclear)need.push('period');
  return need
 }
 const conflict=d=>d.kind==='event'&&model.events.find(e=>e.id!==d.id&&e.at<localStamp(d.date,d.time)+d.duration*60000&&e.at+e.duration*60000>localStamp(d.date,d.time));
 function question(d){
  const m=missing(d);
  if(m.includes('past'))return 'המועד עבר. מתי לקבוע במקום?';
  if(m.includes('invalidTime'))return 'השעה לא קיימת ביום הזה. באיזו שעה לקבוע?';
  if(m.includes('seconds'))return 'לכמה זמן להפעיל טיימר?';
  if(m.includes('title'))return d.kind==='reminder'?'על מה להזכיר לך?':'מה שם האירוע?';
  if(m.includes('date')&&m.includes('time'))return 'באיזה יום ובאיזו שעה?';
  if(m.includes('date'))return 'באיזה יום לקבוע?';
  if(m.includes('period'))return 'התכוונת ל־'+pad(d.unclear)+d.time.slice(2)+' או ל־'+pad(d.unclear+12)+d.time.slice(2)+'?';
  if(m.includes('time'))return d.kind==='alarm'?'באיזו שעה להעיר אותך?':d.kind==='reminder'?'מתי להזכיר לך?':'באיזו שעה מתחילים?';
  if(m.includes('duration'))return 'כמה דקות יימשך האירוע?';
  if(conflict(d))return 'יש חפיפה ביומן. לשמור בכל זאת?';
  return d.kind==='event'?'לשמור את האירוע?':'הכול מוכן'
 }
 function summary(d){
  return [d.title,d.date&&isDate(d.date)?shortDay(d.date):'',d.time,d.location,d.duration?d.duration+' דקות':''].filter(Boolean).join(' · ')
 }
 function saveEvent(d){
  const e={...d,id:d.id||id(),at:localStamp(d.date,d.time),title:d.title.trim()};
  model.events=model.events.filter(x=>x.id!==e.id);model.events.push(e);
  draft=null;current=e;kind='event';persist();draw();
  return {status:'saved',summary:summary(e)+' · נשמר ביומן המקומי של ההדגמה. אפשר להוריד קובץ ליומן.'}
 }
 function startClock(d){
  makeAudio();
  const now=Date.now(),today=new Date(now);
  let at=d.kind==='timer'?now+d.seconds*1000:d.absolute||localStamp(d.date||dateKey(today),d.time);
  if(!d.date&&at<=now)at=localStamp(dateKey(plusDays(today,1)),d.time);
  const item={id:d.id||id(),kind:d.kind,title:d.title?.trim()||clockLabel[d.kind],at,span:at-now};
  if(d.kind==='timer')item.prefs=d.prefs||model.clocks.find(c=>c.id===item.id)?.prefs;
  if(['alarm','reminder'].includes(d.kind)){
   item.time=d.time;item.days=d.days||[];item.enabled=d.enabled!==false;
   item.prefs=d.prefs||model.clocks.find(c=>c.id===item.id)?.prefs;
   if(item.days.length){item.at=at=nextAlarm(item.time,item.days,d.kind==='reminder'?Math.max(now,at-1):now);item.span=at-now}
  }
  model.clocks=model.clocks.filter(c=>c.id!==item.id);model.clocks.unshift(item);notified.delete(item.id);
  draft=null;kind=d.kind;current=item;persist();draw();
  if(deviceClocks&&delivery==='error')return {status:'error',summary:'השמירה במכשיר נכשלה'};
  const availability=deviceClocks?delivery==='approximate'?' · '+clockHint():'':' · פועל בדפדפן כל עוד הדף פתוח.';
  return {status:'started',summary:item.title+' · '+(d.kind==='timer'?secsToText(d.seconds):shortDay(dateKey(new Date(at)))+' '+hhmm(new Date(at))+(d.absolute?':'+pad(new Date(at).getSeconds()):''))+availability}
 }
 function draftFor(kind){return kind==='event'?{kind,duration:30}:{kind}}
 function fillDraft(d,args,parsed){
  const {when,rel,s,part,ambiguous}=parsed,k=d.kind;
  let time=args.time||when.time,date=args.date||when.date;
  if(part&&!parsed.explicit&&!args.time&&!d.unclear&&!/חצות|midnight|noon/.test(part)){
   if(!d.time){time=null;d.period=part}
   else if(isTime(d.time)){
    const h=+d.time.slice(0,2)%12;
    time=pad(h+(/(ערב|צהר|לילה|after|evening|pm|night)/.test(part)?12:0))+d.time.slice(2)
   }
  }
  if(time&&ambiguous&&!part&&d.period&&!args.time){
   time=pad(ambiguous+(/(ערב|צהר|לילה|after|evening|pm|night)/.test(d.period)?12:0))+time.slice(2)
  }
  const seconds=Number(args.seconds)||(k==='event'?rel.seconds:when.seconds);
  if(time&&/^\d:\d\d$/.test(time))time='0'+time;
  if(seconds>0&&k==='timer')d.seconds=Math.round(seconds);
  if(seconds>0&&k!=='timer'&&!args.time){
   const at=Date.now()+Math.round(seconds)*1000;
   d.absolute=k==='event'?null:at;
   const target=new Date(k==='event'?Math.ceil(at/60000)*60000:at);
   date=dateKey(target);time=hhmm(target)
  }else if(date||time)d.absolute=null;
  if(date)d.date=date;
  if(time){
   if(d.unclear&&part&&!args.time&&!/\d{1,2}|אחת|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר/.test(normalize(args.text))){
    time=pad(d.unclear+(/(ערב|צהר|לילה|after|evening|pm|night)/.test(part)?12:0))+d.time.slice(2)
   }
   d.time=time;d.unclear=!args.time&&!d.period&&ambiguous&&k!=='timer'&&k!=='alarm'?ambiguous:undefined;if(!d.unclear)delete d.period
  }
  if(parsed.invalid&&!args.time){delete d.time;delete d.unclear}
  if(k==='event'&&(args.duration||rel.duration))d.duration=Number(args.duration)||Math.round(rel.duration/60);
  if(typeof args.location==='string'&&args.location)d.location=args.location.slice(0,120);
  if(typeof args.title==='string'&&args.title.trim())d.title=args.title.trim().slice(0,120);
  else if(k==='event'||k==='reminder'){
   let name=s.replace(/^(?:תכניסי לי|אני רוצה לקבוע|אני רוצה להוסיף|תוסיפי לי|תוסיף לי) /,'').replace(/^(?:אוקיי |בבקשה |היי |ג[׳']יני |אפשר |אני רוצה |בואי |בוא |תוכלי |את יכולה |אתה יכול |נא |במקום |בעצם |לא |אולי |טוב |כן |עדיף |תעבירי |תשני |תעדכני )+/,'')
    .replace(/^(?:(?:ת?קבעי?|לקבוע|לקבוע לי|נקבע|קבע|ת?וסיפי?|ת?וסיף|הוסף|הוסיפי|להוסיף|ת?צרי?|צור|ליצור|ת?כניסי?|הכנס|לשים|לרשום|ת?רשמי?|תזכירי?|להזכיר|שים|שימי|תשימי?|ת?תאמי?|תאם|תקבעו|צריכה|להכניס|תפתחי?|הגדר|תגדירי?|תזכורת|לי|את|השם הוא|בשם|בכותרת|שמו|תקראי לזה|ליומן|ביומן|ביומן שלי|בקלנדר|שלי|למחר|בבקשה|schedule|set up|book|add|an?|to|my|calendar|remind me to|reminder|please|set)\s*)+(?= |$)/u,'')
    .replace(/(?:^| )(?:לי|את|ל?יומן|ביומן|ביומן שלי|למחר|לעוד|בשעה|בבקשה|please|to my calendar)(?= |$)/g,' ').trim();
   name=name.replace(/^(?:to |לי |עם השם |בשם |השם |בבקשה )/,'').replace(/\s+/g,' ').trim();
   const loc=name.match(/(?:^| )ב(זום|משרד|בית|בית קפה|חיפה|ירושלים|תל אביב|הרצליה|רמת גן|באר שבע|נתניה|אילת)(?= |$)/);
   if(k==='event'&&loc){d.location=args.location||loc[1];name=name.replace(loc[0],' ').trim()}
   if(/^עם /.test(name))name='פגישה '+name;
   if(name&&!/^(?:פגישה|אירוע|מפגש|ישיבה|meeting|event|כן|לא|באיזה יום|תאריך|מתי|שעה|עדיף|בעצם|שמור|שמרי|בסדר|שנה|תקבעי|תקבע|במקום|עוד|ל|ב|ו)$/u.test(name)&&(!d.title||!date&&!time||/^(פגישה|ישיבה|עם |אירוע|meeting)/.test(name)))d.title=name.slice(0,120)
  }
 }
 function showSchedule(target,args={}){
  const now=new Date(),txt=normalize(args.text),parsed=parseText(txt,now);
  let key=args.kind||draft?.kind||kind||'agenda',action=args.action;
  if(!action){
   if(/^(?:ת?שמרי|תשמור|שמור|לשמור|אישור|מאשרת|מאשר|אשר|אשרי|confirm|save)(?: |$)/.test(txt))action='save';
   else if(clockKind(args.kind||kind)&&/^(?:כמה זמן|כמה נותר|כמה נשאר|מתי|מה השעה|אילו|הצג|how long|time left|when will|show|list)/.test(txt))action='list';
   else if(/^(?:כן|אשרי?|מאשר|שמור|שמרי|תשמרי|תשמור|כן תשמרי|בטח|אוקיי|בדיוק|yes|confirm|save|save it)$/.test(txt))action='save';
   else if(/^(?:ביטול|בטל|תבטלי?|בטלי|לא תודה|עזבי|cancel|stop)$/.test(txt))action='cancel';
   else if(/בטל|ביטול|כבה|תכבי|cancel/.test(txt))action='cancel';
   else if(/השה[יה]|תשה[יה]|pause/.test(txt))action='pause';
   else if(/המש[ךיכ]|תמשי[ךכ]|resume/.test(txt))action='resume';
   else if(/עצור|תעצר|תעצור|stop/.test(txt))action='stop';
   else if(/נודניק|snooze/.test(txt))action='snooze'
  }
  if(key==='agenda'&&['save','update','cancel'].includes(action)&&draft?.kind==='event')key='event';
  kind=key;host=target;
  const list=model.clocks.filter(c=>c.kind===key);
  if(!action&&key==='timer'&&list.length&&!draft&&!parsed.when.seconds&&!args.seconds&&!args.title&&txt&&!/נוסף|חדש|another|new/.test(txt))action='list';
  const selected=list.find(c=>c.id===args.id)||list.find(c=>args.title&&c.title===args.title)||list.find(c=>c===current)||list[0];
  if(action==='cancel'&&draft&&key===draft.kind){
   draft=null;current=null;draw();return {status:'cancelled',summary:'הטיוטה בוטלה'}
  }
  if(clockKind(key)&&['cancel','stop','pause','resume','snooze'].includes(action)){
   draft=null;current=selected||null;
   if(!selected){draw();return {status:'not_found',summary:'אין '+clockLabel[key]+' פעיל'}}
   clockAction(selected,action);draw();
   return {status:'updated',summary:selected.title+' · '+({cancel:'בוטל',stop:'נעצר',pause:'מושהה',resume:'הופעל מחדש',snooze:'נדחה בחמש דקות'})[action]}
  }
  if(key==='agenda'||action==='list'){
   draft=null;kind=key==='event'?'agenda':key;
   listDate=args.date||parsed.when.date;
   if(kind==='agenda'){
    current=null;draw();const events=sortedEvents(listDate);
    return {status:'listed',summary:'ביומן המקומי '+(listDate?shortDay(listDate)+' · ':'')+(events.length?events.slice(0,8).map(summary).join(' | '):'אין אירועים')}
   }
   current=selected||null;draw();
   return {status:'listed',summary:list.length?list.map(c=>c.title+' '+(c.enabled===false?'כבוי':(c.paused?'מושהה ':'')+howLong(remain(c)))).join(' · '):'אין '+clockLabel[key]+' פעיל'}
  }
  if(action==='cancel'||action==='stop'){
   draw();return {status:'not_found',summary:'אין טיוטה לביטול. אפשר לפתוח אירוע ביומן ולמחוק אותו שם.'}
  }
  const update=action==='update'&&current?.kind===key&&key!=='timer';
  if(action==='save'&&!draft&&!update&&!args.date&&!args.time&&!args.seconds&&!args.title){
   draw();return {status:'not_found',summary:'אין כרגע טיוטה לשמירה'}
  }
  if(action==='new'||!draft||draft.kind!==key){
   draft=draftFor(key);
   if(update){
    if(key==='event')draft={...current};
    else{draft.title=current.title;draft.id=current.id;if(key==='alarm')draft.days=current.days}
   }else if(key==='timer'&&action==='update'&&selected)draft.id=selected.id
  }
  current=null;
  if(action==='save'&&txt&&!args.title&&!args.time&&!args.date&&!args.duration&&!args.location&&!parsed.when.time&&!parsed.when.date&&!parsed.when.seconds)parsed.s='';
  fillDraft(draft,args,parsed);
  const fields=missing(draft);
  if(!fields.length){
   if(clockKind(kind))return startClock(draft);
   if(action==='save')return saveEvent(draft)
  }
  draw();return {status:fields.length?'needs_info':'confirm',pending:true,missing:fields,summary:[summary(draft),conflict(draft)?'חופף ל'+conflict(draft).title:'',question(draft)].filter(Boolean).join(' · ')}
 }
 // The small component only ever renders inside the host owned by the action sheet.
 const el=(cls,text,tag='div')=>node(tag,'sc'+cls,text);
 const button=(text,fn,cls='Chip')=>btn(text,'sc'+cls,fn);
 function draw(){
  if(!host)return;
  if(kind==='alarm'&&!current?.ringing){
   const item=draft?null:current?.kind==='alarm'?current:model.clocks.find(c=>c.kind==='alarm');
   if(typeof syncVoiceScreen==='function')queueMicrotask(syncVoiceScreen);
   return renderAlarm(host,item,draft)
  }
  if(['agenda','event','reminder','timer'].includes(kind)&&!current?.ringing){
   queueMicrotask(syncVoiceScreen);return planner()
  }
  root=el('Root');root.dataset.mode=kind;
  if(typeof syncVoiceScreen==='function')queueMicrotask(syncVoiceScreen);host.replaceChildren(root);host.scrollTop=0;
  if(draft){
   if(draft.kind==='timer')timerForm(draft);else dateForm(draft)
  }else if(kind==='event'&&current)eventPreview(current);
  else if(kind==='event'||kind==='agenda')agenda();
  else clocks();
 }
 const note=()=>el('Note',clockHint());
 function openForm(k,item=null){
  draft=item?{...item}:draftFor(k);kind=k;current=null;
  if(k==='event'&&!item&&listDate)draft.date=listDate;
  draw()
 }
 function input(label,key,d,type='text',placeholder=''){
  const wrap=el('Field',label,'label'),field=el('Input',null,'input');
  field.name=key;field.type=type;field.placeholder=placeholder;field.maxLength=120;
  if(type==='date')field.min=dateKey(new Date());
  if(type==='number'){field.min=1;field.max=1440;field.inputMode='numeric'}
  if(type==='text')field.dir='auto';else field.dir='ltr';
  field.value=d[key]??'';wrap.append(field);return wrap
 }
 function chipRow(){const r=el('Choices');root.append(r);return r}
 function dateForm(d){
  const ev=d.kind==='event',alarm=d.kind==='alarm';
  const hero=el('Hero'),badge=el('Paper'),cap=el('Kicker',ev?d.id?'עריכת אירוע':'אירוע חדש':alarm?'שעון מעורר':'תזכורת חדשה'),ask=el('Ask');
  ask.setAttribute('role','status');
  hero.append(cap,ask,badge);root.append(hero);
  const grid=el('Fields',null,'form');grid.noValidate=true;
  const title=input(alarm?'שם השעון · רשות':ev?'שם האירוע':'תוכן התזכורת','title',d,'text',ev?'למשל פגישה עם יונתן':alarm?'השכמה':'מה להזכיר?');
  title.classList.add('scWide');grid.append(title);
  grid.append(input(ev?'תאריך':'תאריך · רשות','date',d,'date'),input('שעה','time',d,'time'));
  if(ev)grid.append(input('משך בדקות','duration',d,'number'),input('מיקום · רשות','location',d,'text','הוספת מקום'));
  const choices=el('Choices'),info=el('Hint'),action=button(ev?'שמירה ביומן המקומי':alarm?'הפעלת השעון':'שמירת תזכורת',null,'Main');
  action.type='submit';root.append(grid,choices,info);
  const controls=el('Controls');
  controls.append(action,button('ביטול',()=>{draft=null;current=null;draw()},'Alt'));grid.id='scForm';action.setAttribute('form','scForm');root.append(controls);
  root.append(ev?el('Note','נשמר בלשונית הזו. אחרי השמירה אפשר להוריד קובץ ליומן.'):note());
  function reflect(){
   const need=missing(d),date=isDate(d.date)?new Date(d.date+'T12:00'):null;
   badge.replaceChildren(el('Top',date?months[date.getMonth()]:'תאריך'),el('Day',date?date.getDate():'—'));
   ask.textContent=question(d);action.disabled=!!need.length;
   cap.textContent=date?pretty(d.date)+(d.time?' · '+d.time:''):ev?d.id?'עריכת אירוע':'אירוע חדש':alarm?'שעון מעורר':'תזכורת חדשה';
   const clash=conflict(d);
   info.textContent=clash?'חופף לאירוע ״'+clash.title+'״':!ev&&!d.date?'בלי תאריך, ההתראה הקרובה בשעה שבחרת תופעל אוטומטית.':'';
   info.hidden=!info.textContent;info.classList.toggle('warn',!!clash);
   choices.replaceChildren();
   const choice=(label,k,v)=>button(label,()=>{const f=grid.elements.namedItem(k);f.value=v;f.dispatchEvent(new Event('input',{bubbles:true}))});
   if(d.unclear){
    for(const h of [d.unclear,d.unclear+12]){
     const v=pad(h)+d.time.slice(2);choices.append(choice(v,'time',v))
    }
   }else if(!date||need.includes('past')){
    for(const [i,w] of ['היום','מחר','מחרתיים'].entries())choices.append(choice(w,'date',dateKey(plusDays(new Date(),i))))
   }else if(!d.time){
    for(const t of ['08:00','12:00','17:00','20:00'])choices.append(choice(t,'time',t))
   }
   choices.hidden=!choices.children.length
  }
  grid.oninput=e=>{
   const f=e.target;d[f.name]=f.type==='number'?Number(f.value):f.value;
   if(f.name==='time')d.unclear=undefined;
   if(f.name==='time'||f.name==='date')d.absolute=null;
   reflect()
  };
  grid.onsubmit=e=>{e.preventDefault();if(!missing(d).length){if(ev)saveEvent(d);else startClock(d)}else reflect()};
  reflect()
 }
 function timerForm(d){
  const chooser=el('TimePicker');
  root.append(el('Subhead','לכמה זמן להפעיל טיימר?'),chooser);
  const fields=[];
  for(const [key,label,max] of [['hours','שעות',8760],['minutes','דקות',59],['seconds','שניות',59]]){
   const wrap=el('PickerUnit',null,'label'),f=el('Num',null,'input');f.type='number';f.placeholder='00';f.min=0;f.max=max;f.inputMode='numeric';f.name=key;
   f.oninput=()=>{d.seconds=+fields[0].value*3600+fields[1].value*60+(+fields[2].value);launch.disabled=fields.some(x=>!x.validity.valid)||!d.seconds};
   f.onfocus=()=>f.select();fields.push(f);wrap.append(f,el('Unit',label));chooser.append(wrap)
  }
  const row=chipRow();
  const launch=button('התחלה',()=>startClock(d),'Main');launch.disabled=true;
  for(const n of [1,5,10,20])row.append(button(n+' דק׳',()=>{d.seconds=n*60;fields.forEach((f,i)=>f.value=i===1?pad(n):'00');launch.disabled=false}));
  root.append(input('שם הטיימר · רשות','title',d,'text','למשל פסטה'));
  root.querySelector('[name=title]').oninput=e=>d.title=e.target.value;
  const actions=el('Controls');actions.append(launch,button('ביטול',()=>{draft=null;current=null;draw()},'Alt'));
  root.append(actions,note())
 }
 function eventLink(e){
  const link=el('Download','הורדה ליומן','a'),esc=s=>String(s).replace(/[\\,;]/g,'\\$&').replace(/\r?\n/g,'\\n'),iso=t=>new Date(t).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Ginie//Calendar//HE','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+e.id+'@ginie.local','DTSTAMP:'+iso(Date.now()),'DTSTART:'+iso(e.at),'DTEND:'+iso(e.at+e.duration*60000),'SUMMARY:'+esc(e.title)];
  if(e.location)lines.push('LOCATION:'+esc(e.location));
  lines.push('END:VEVENT','END:VCALENDAR','');
  const encoder=new TextEncoder();
  function fold(line){let result='',col=0;for(const char of line){const bytes=encoder.encode(char).length;if(col+bytes>75){result+='\r\n ';col=1}result+=char;col+=bytes}return result}
  link.href='data:text/calendar;charset=utf-8,'+encodeURIComponent(lines.map(fold).join('\r\n'));link.download='ginie-event.ics';return link
 }
 function openAgenda(){draft=null;current=null;kind='agenda';listDate=null;draw()}
 function eventPreview(e){
  root.dataset.day=e.date;
  const card=el('Event'),head=el('Kicker','✓  נשמר ביומן המקומי');
  const d=el('BigDate',pretty(e.date)),times=el('Hours',e.time+' – '+hhmm(new Date(e.at+e.duration*60000)));times.dir='ltr';
  card.append(head,el('EventTitle',e.title),d,times);if(e.location)card.append(el('BigDate',e.location));root.append(card);
  const row=el('Controls');row.append(eventLink(e),button('עריכה',()=>openForm('event',e),'Alt'));
  root.append(row);
  const g=node('a','openCalendar','פתיחה ב־Google Calendar');
  const stamp=ms=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const query=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:stamp(e.at)+'/'+stamp(e.at+e.duration*60000)});
  if(e.location)query.set('location',e.location);
  g.href='https://calendar.google.com/calendar/render?'+query.toString();
  g.target='_blank';g.rel='noreferrer noopener';g.append(iconEl('northeast'));
  root.append(g);
  const nav=chipRow();nav.append(button('לכל האירועים',openAgenda),button('מחיקה',()=>{
   nav.replaceChildren(button('אישור מחיקה',()=>{model.events=model.events.filter(a=>a.id!==e.id);persist();openAgenda()}),button('ביטול',draw))
  }));
  root.append(el('Note','האירוע נשמר בלשונית הזו. אפשר לפתוח את הפרטים ב־Google Calendar ולאשר שם את השמירה, או להוריד קובץ ליומן אחר.'))
 }
 function agenda(){
  const events=sortedEvents(listDate);root.dataset.day=listDate||dateKey(new Date());
  const week=el('Week'),head=el('WeekHead'),row=el('WeekStrip');
  const base=new Date(root.dataset.day+'T12:00'),first=plusDays(base,-base.getDay());
  const change=n=>{listDate=dateKey(plusDays(base,n));draw()};
  const move=(icon,n,title)=>{
   const b=button(null,()=>change(n),'WeekStep');b.append(iconEl(icon));b.setAttribute('aria-label',title);return b
  };
  head.append(move('next',-7,'שבוע קודם'),el('WeekName',base.toLocaleDateString('he-IL',{month:'long',year:'numeric'})),move('next',7,'שבוע הבא'));
  for(let n=0;n<7;n++){
   const day=plusDays(first,n),key=dateKey(day),count=sortedEvents(key).length;
   const b=button(null,()=>{listDate=key;draw()},'DayButton');
   b.classList.add('agendaDay');b.setAttribute('aria-pressed',String(root.dataset.day===key));
   b.setAttribute('aria-label',pretty(key)+' · '+count+' אירועים');
   b.append(el('WeekLetter','אבגדהוש'[n]),el('WeekNum',day.getDate()));
   if(count)b.classList.add('hasEvents');row.append(b)
  }
  week.append(head,row);root.append(week);
  const bar=el('Choices');bar.append(button('＋ אירוע חדש',()=>openForm('event'),'Main'));
  if(listDate)bar.append(button('כל האירועים',openAgenda));root.append(bar);
  if(!events.length)root.append(el('Blank',listDate?'אין אירועים '+shortDay(listDate):'היומן המקומי עדיין ריק'));
  let prev;
  for(const e of events){
   if(e.date!==prev){root.append(el('Subhead',pretty(e.date)));prev=e.date}
   const row=button(null,()=>{current=e;kind='event';draw()},'Entry');row.dataset.day=e.date;row.dataset.at=e.at;const title=el('RowTitle',e.title);title.append(el('Extra',[e.location,e.duration+' דק׳'].filter(Boolean).join(' · '),'small'));
   row.append(el('ClockValue',e.time),title,iconEl('next'));root.append(row)
  }
  root.append(el('Note','רק אירועים שנשמרו בלשונית הזו מופיעים כאן.'))
 }
 function sunrise(card,item,tag,counter){
   const when=new Date(item.at);card.classList.add('scSun');
   card.append(el('ClockTitle',item.title),el('AlarmTime',hhmm(when)+(item.kind==='reminder'&&when.getSeconds()?':'+pad(when.getSeconds()):'')),tag);
   const dial=node('div','pearlDial');dial.setAttribute('aria-hidden','true');
   const h=node('i'),m=node('i');h.style.transform='rotate('+(30*when.getHours()+.5*when.getMinutes())+'deg)';m.style.transform='rotate('+6*when.getMinutes()+'deg)';
   dial.append(h,m);card.append(dial);
   const remainLine=el('Until');remainLine.append('בעוד ',counter);card.append(remainLine)
 }
 function clockList(container,items,timer,select){
  if(!items.length)return;
  const heading=el('RowsLabel',timer?'טיימרים נוספים':items[0].kind==='reminder'?'תזכורות נוספות':'שעונים נוספים');
  heading.append(node('small','',String(items.length)));container.append(heading);
  for(const c of [...items].sort((a,b)=>a.at-b.at)){
   const row=button(null,()=>select(c),'Entry'),value=el('ClockValue',timer?howLong(remain(c)):hhmm(new Date(c.at)));
   value.dir='ltr';
   const title=el('RowTitle',c.title),meta=el('Extra',timer?c.paused?'מושהה':'פועל':shortDay(dateKey(new Date(c.at))),'small');
   if(timer)value.dataset.clock=c.id;
   else if(!c.sample){
    const remaining=node('bdi','',howLong(remain(c)));remaining.dataset.clock=c.id;remaining.dir='ltr';meta.append(' · בעוד ',remaining)
   }
   title.append(meta);row.append(value,title,iconEl('next'));container.append(row)
  }
 }
 ALARM_DESIGNER
 function clocks(){
  const list=model.clocks.filter(c=>c.kind===kind),item=current&&list.includes(current)?current:list[0];
  if(!item){
   root.append(el('Blank','אין '+clockLabel[kind]+' פעיל'+(kind==='reminder'?'ה':'')),button('＋ '+({alarm:'שעון חדש',timer:'טיימר חדש',reminder:'תזכורת חדשה'})[kind],()=>openForm(kind),'Main'));
   if(kind==='timer'){
    const choices=chipRow();
    for(const n of [1,5,10,20])choices.append(button(n+' דק׳',()=>startClock({kind,seconds:n*60})))
   }else if(kind==='alarm'){
    const choices=chipRow();
    for(const t of ['06:30','07:00','07:30','08:00'])choices.append(button(t,()=>openForm('alarm',{kind:'alarm',time:t})))
   }
   return
  }
  current=item;root.dataset.paused=String(!!item.paused);root.dataset.ringing=String(!!item.ringing);const timer=item.kind==='timer',card=el('ClockCard');
  const counter=el('Counter',howLong(remain(item)));counter.dataset.clock=item.id;counter.dir='ltr';
  const tag=el('ClockTag',item.ringing?'הזמן נגמר':item.paused?'מושהה':timer?secsToText(item.span/1000):shortDay(dateKey(new Date(item.at))));
  if(timer){
   const ring=el('Ring');
   ring.innerHTML='<svg viewBox="0 0 188 188" aria-hidden="true"><defs><linearGradient id="scHue" x2="1" y2="1"><stop stop-color="#7bfff0"/><stop offset=".55" stop-color="#b9cfff"/><stop offset="1" stop-color="#ffc6a6"/></linearGradient></defs><circle cx="94" cy="94" r="86" stroke="#ffffff17"/><circle cx="94" cy="94" r="75" stroke="#ceffff66" stroke-width="4" stroke-dasharray=".85 6.99"/><circle cx="94" cy="94" r="86" stroke="url(#scHue)" stroke-linecap="round" class="scMeter" pathLength="100" transform="rotate(-90 94 94)" style="stroke-dashoffset:'+String(100-100*Math.min(1,remain(item)/item.span))+'"/></svg>';
   ring.append(counter,tag);card.append(el('ClockTitle',item.title),ring)
  }else{
   sunrise(card,item,tag,counter);
   if(item.kind==='alarm')alarmTarget(card);
  }
  root.append(card);
  const actions=el('Controls');
  if(item.ringing)actions.append(button('עוד 5 דקות',()=>clockAction(item,'snooze'),'Main'));
  else if(timer)actions.append(button(item.paused?'המשך':'השהיה',()=>clockAction(item,item.paused?'resume':'pause'),'Main'),button('דקה +',()=>clockAction(item,'add'),'Alt'));
  else actions.append(button('עריכה',()=>openForm(kind,{id:item.id,kind,title:item.title,date:dateKey(new Date(item.at)),time:hhmm(new Date(item.at))}),'Main'));
  actions.append(button(item.ringing?'כיבוי':'ביטול',()=>clockAction(item,'cancel'),'Alt'));
  root.append(actions,button('＋ '+({alarm:'שעון נוסף',timer:'טיימר נוסף',reminder:'תזכורת נוספת'})[kind],()=>openForm(kind),'Another'));
  clockList(root,list.filter(c=>c!==item),timer,c=>{current=c;draw()});
  root.append(note())
 }
 return {parseWhen,showSchedule,scheduleState,previewAlarm,deviceClockEvent}
})();
