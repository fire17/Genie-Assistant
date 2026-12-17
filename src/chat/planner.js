// Shared interaction shell. The dock and the editor read the same schedule.
function planner(){
 const cal=kind==='agenda'||kind==='event',timer=kind==='timer',type=cal?'event':kind;
 const today=()=>dateKey(new Date()),dayOf=s=>new Date(s+'T12:00');
 const page=node('section','planRoot awStudio');page.dataset.mode=kind;
 const list=()=>cal?sortedEvents():model.clocks.filter(c=>c.kind===kind).sort((a,b)=>a.at-b.at);
 const initial=cal&&kind==='agenda'?(sortedEvents(listDate).find(e=>e.at+e.duration*60000>Date.now())||sortedEvents(listDate)[0]):current;
 let day=listDate&&kind==='agenda'?listDate:initial?.date||draft?.date||today();
 let filter=kind==='agenda'&&!!listDate,settlers=[];
 const item=initial||null,proposed=draft?{...draft}:null;
 const api=page.planner={key:id(),day,type,item,proposed,mode,settle:()=>settlers.forEach(w=>w.settle()),direct:false};
 root=page;host.replaceChildren(page);
 if(timer){
  api.start=n=>startClock({kind:'timer',seconds:n*60});
  if(item){
   api.toggle=()=>clockAction(item,item.paused?'resume':'pause');
   api.total=secsToText(item.span/1000)
  }
 }
 if(item&&type==='reminder'){
  api.day=shortDay(dateKey(new Date(item.at)));
  api.time=hhmm(new Date(item.at))
 }
 if(item&&!cal)api.read=()=>({count:howLong(remain(item)),ratio:remain(item)/item.span});
 const title=cal?'היומן שלי':timer?'טיימרים':'תזכורות';
 const addText=cal?'אירוע חדש':timer?'טיימר חדש':'תזכורת חדשה';
 const iconButton=(icon,label,cls,fn)=>{
  const b=btn(null,cls,fn);b.append(iconEl(icon));b.setAttribute('aria-label',label);return b
 };
 function mode(direct){
  if(direct==='new')edit(null);
  else if(direct)edit(item,proposed);
  else overview()
 }
 function show(...children){
  page.replaceChildren(...children);host.scrollTop=0;
  if(item&&!cal){
   const tick=node('span','scCounter',howLong(remain(item)));tick.hidden=true;tick.dataset.clock=item.id;page.append(tick)
  }
  if(!reduced.matches&&floatLayer.hasAttribute('data-expanded')&&!expansion){
   for(const el of children)el.animate([{opacity:.35,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:190,easing:'ease-out'})
  }
 }
 function overview(){
  api.clockTick=null;settlers=[];page.dataset.view='list';
  const top=node('div','awListHead awDrag'),body=node('div','plBody'),bottom=btn(addText,'awLast',()=>edit(null));
  top.append(iconEl(type),node('strong','',title),iconButton('plus',addText,'awPlus',()=>edit(null)));
  bottom.prepend(iconEl('plus'));
  const extra=[];
  if(cal)calendar(extra,body);
  else if(timer)timers(extra,body);
  else reminders(extra,body);
  if(proposed&&(proposed.title||proposed.time||proposed.seconds)){
   const resume=btn('טיוטה · '+(proposed.title||addText),'plResume',()=>edit(null,proposed));
   resume.prepend(iconEl('write'));body.prepend(resume)
  }
  if(!cal)body.append(bottom);
  show(top,...extra,body,...(cal?[bottom]:[]),node('div','awHint',cal?(deviceClocks?'אירועים במכשיר הזה':'אירועים מהלשונית הזו'):clockHint()))

 }
 function dateInput(value,onchange){
  const label=node('label','plDate'),field=node('input'),text=node('span','',pretty(value));
  field.type='date';field.value=value;field.setAttribute('aria-label','בחירת תאריך');
  field.onclick=()=>{try{field.showPicker()}catch{}};
  field.oninput=()=>{if(isDate(field.value)){text.textContent=pretty(field.value);onchange(field.value)}};
  label.append(iconEl('event'),text,field);return label
 }
 function calendar(extra,body){
  const week=node('div','plWeek'),nav=node('div','plNav'),scope=node('div','plScope'),rows=node('div','plRows');
  const date=dateInput(day,select);
  const jump=n=>select(dateKey(plusDays(dayOf(day),n)));
  nav.append(iconButton('next','שבוע קודם','plStep',()=>jump(-7)),date,iconButton('next','שבוע הבא','plStep',()=>jump(7)));
  for(let i=0;i<7;i++){
   const b=btn(null,'plDay',()=>select(b.dataset.date));
   b.append(node('small','','אבגדהוש'[i]),node('strong'));week.append(b)
  }
  const now=btn('היום','',()=>select(today())),toggle=btn('','',()=>select(day,!filter));
  scope.append(now,toggle);
  extra.push(nav,week,scope);body.append(rows);
  function select(key,single=true){
   day=key;filter=single;
   const base=dayOf(day),start=plusDays(base,-base.getDay());
   date.querySelector('input').value=day;
   date.children[1].textContent=pretty(day);
   [...week.children].forEach((b,i)=>{
    const d=plusDays(start,i),v=dateKey(d);
    if(b.dataset.date!==v){
     b.dataset.date=v;b.lastChild.textContent=d.getDate();
     b.setAttribute('aria-label',pretty(v));b.classList.toggle('plMarked',sortedEvents(v).length>0)
    }
    b.setAttribute('aria-pressed',String(v===day))
   });
   now.style.visibility=day===today()?'hidden':'visible';
   toggle.textContent=filter?'כל האירועים':'יום בלבד';
   rows.replaceChildren();body.scrollTop=0;
   fillCalendarRows(rows)
  }
  select(day,filter)
 }
 function fillCalendarRows(body){
  const events=sortedEvents(filter?day:null);
  if(!events.length)body.append(node('div','plEmpty',filter?'אין אירועים ביום הזה':'אין אירועים ביומן'));
  let prev;
  for(const e of events){
   if(!filter&&prev!==e.date)body.append(node('strong','plSection',shortDay(e.date)));
   prev=e.date;
   const b=btn(null,'plEvent'+(e.id===item?.id?' plSelected':''),()=>edit(e));
   const times=node('span','plTimes'),info=node('span','awDetails');
   times.dir='ltr';times.append(node('strong','',e.time),node('small','',hhmm(new Date(e.at+e.duration*60000))));
   info.append(node('strong','',e.title),node('small','',[e.location,e.duration+' דק׳'].filter(Boolean).join(' · ')));
   b.append(times,info,iconEl('next'));body.append(b)
  }
 }
 function reminders(extra,body){
  let last;
  for(const c of list()){
   const key=dateKey(new Date(c.at));
   if(last!==key)body.append(node('strong','plSection',shortDay(key)));last=key;
   const row=node('div','plRow'+(c===item?' plSelected':''));
   const done=iconButton('awCheck','סימון כהושלם','plDone',()=>completeReminder(c));
   const pick=btn(null,'plPick',()=>edit(c)),details=node('span','awDetails');
   details.append(node('strong','',c.title),node('small','',c.days?.length?weekText(c.days):'חד־פעמי'));
   const time=node('span','plTimes');time.append(node('strong','',hhmm(new Date(c.at))));
   pick.append(time,details);
   const later=btn('10+ דק׳','plLater',()=>{
    c.at+=600000;c.span=c.at-Date.now();c.nudged=c.at;persist();draw()
   });
   later.setAttribute('aria-label','דחייה בעשר דקות');
   row.append(done,pick,later);body.append(row)
  }
  if(!list().length)body.append(node('div','plEmpty','אין תזכורות ממתינות'));
  if(model.done?.length){
   const history=node('details','awAdvanced plHistory');
   history.append(node('summary','','הושלמו · '+model.done.length));
   for(const c of model.done){
    const row=node('div','plRow'),label=node('span','awDetails',c.title);
    row.append(label,btn('שחזור','plLater',()=>{
     model.done=model.done.filter(x=>x!==c);
     if(!model.clocks.some(x=>x.id===c.id)){
      c.at=Math.max(c.at,Math.ceil((Date.now()+600000)/60000)*60000);
      c.span=c.at-Date.now();c.time=hhmm(new Date(c.at));model.clocks.push(c)
     }
     persist();draw()
    }));history.append(row)
   }
   body.append(history)
  }
 }
 function alertOptions(body,prefs){
  const more=node('details','awAdvanced plPrefs');
  more.append(node('summary','','צליל, עוצמה ופעולות'));
  const choice=(label,key,items)=>{
   const row=node('label','awOption',label),select=node('select');
   for(const [v,t] of items)select.add(new Option(t,v));
   select.value=prefs[key];select.onchange=()=>{prefs[key]=typeof prefs[key]==='number'?+select.value:select.value};
   row.append(select);more.append(row)
  };
  choice('צליל','tone',[['bell','פעמונים'],['soft','זריחה'],['quiet','ללא צליל']]);
  const vol=node('label','awOption awVolume','עוצמה'),slider=node('input'),level=node('bdi','',prefs.volume+'%');
  slider.type='range';slider.value=prefs.volume;slider.dir='ltr';
  slider.oninput=()=>{prefs.volume=+slider.value;level.textContent=prefs.volume+'%'};
  vol.append(slider,level);more.append(vol);
  choice('הגברה הדרגתית','ramp',[[0,'כבויה'],[15,'15 שניות'],[30,'30 שניות']]);
  if(timer)choice('נודניק','snooze',[[0,'כבוי'],[1,'דקה'],[5,'5 דקות'],[10,'10 דקות']]);
  else choice('התראה מקדימה','before',[[0,'ללא'],[5,'5 דקות לפני'],[15,'15 דקות לפני']]);
  choice('לאחר כיבוי הצלצול','trigger',[['','ללא פעולה'],['agenda','פתיחת היומן'],['weather','מזג האוויר'],['timer','טיימר ל־10 דקות']]);
  more.ontoggle=()=>{if(more.open)body.scrollTo({top:body.scrollHeight,behavior:reduced.matches?'instant':'smooth'})};
  body.append(more)
 }
 function reminderOptions(body,d,setDate,setTime){
  const opts=node('div','plChoices');
  for(const n of [10,30,60])opts.append(btn(n===60?'בעוד שעה':'בעוד '+n+' דק׳','',()=>{
   const t=new Date(Math.ceil((Date.now()+n*60000)/60000)*60000);
   setDate(dateKey(t));setTime(hhmm(t))
  }));
  const days=node('div','awRepeat'),repeat=node('details','awAdvanced'),summary=node('summary');
  d.days=[...(d.days||[])];d.prefs={snooze:5,volume:70,tone:'bell',before:0,ramp:0,trigger:'',...d.prefs};
  function refresh(){
   summary.textContent='חזרה · '+weekText(d.days);
   [...days.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(d.days.includes(i))))
  }
  weekdays.forEach((day,i)=>{
   const b=btn('אבגדהוש'[i],'awDay',()=>{
    d.days=d.days.includes(i)?d.days.filter(n=>n!==i):[...d.days,i].sort();refresh()
   });b.setAttribute('aria-label',day);days.append(b)
  });
  repeat.append(summary,days);refresh();
  const label=node('label','awOption','נודניק'),sel=node('select');
  for(const n of [0,5,10,15,30])sel.add(new Option(n?n+' דקות':'כבוי',n));
  sel.value=d.prefs.snooze;sel.onchange=()=>d.prefs.snooze=+sel.value;label.append(sel);
  body.append(opts,repeat,label);alertOptions(body,d.prefs)
 }
 function timerPresets(){
  const options=node('div','plChoices plQuick');
  for(const n of [1,5,10,20])options.append(btn(n+' דק׳','',()=>startClock({kind:'timer',seconds:n*60})));
  return options
 }
 function timers(extra,body){
  extra.push(timerPresets());
  if(!list().length)body.append(node('div','plEmpty','אין טיימרים פעילים'));
  for(const c of list()){
   const row=node('div','plRow plTimer'+(c===item?' plSelected':''));
   const pick=btn(null,'plPick',()=>edit(c)),count=node('bdi','plTime',howLong(remain(c))),details=node('span','awDetails');
   count.dir='ltr';count.dataset.clock=c.id;
   details.append(node('strong','',c.title),node('small','',c.paused?'מושהה':secsToText(c.span/1000)));
   pick.append(count,details);
   row.append(pick,btn('+1','plLater',()=>clockAction(c,'add')),iconButton(c.paused?'opPlay':'opPause',c.paused?'המשך':'השהיה','plPause',()=>clockAction(c,c.paused?'resume':'pause')));
   body.append(row)
  }
 }
 function durationEditor(existing,base,name,body,save){
  const prefs={snooze:5,volume:70,tone:'bell',ramp:0,trigger:'',...base.prefs};
  let tracking=false;
  const total=existing?Math.ceil(remain(existing)/1000):base.seconds||300;
  let amount=[Math.floor(total/3600),Math.floor(total/60)%60,total%60],touched=false;
  const labels=node('div','plUnits'),roll=node('div','awRoll plDuration'),info=node('div','plInfo');
  const seconds=()=>amount[0]*3600+amount[1]*60+amount[2];
  function sync(){
   save.disabled=!seconds();
   info.textContent=seconds()?existing?.paused?'מושהה':('סיום ב־'+hhmm(new Date(Date.now()+seconds()*1000))):'בחרו משך זמן';
   if(existing)save.textContent=touched?'עדכון הזמן':'שמירה'
  }
  labels.dir=roll.dir='ltr';roll.append(node('span','awBand'));
  for(const [i,title] of ['שעות','דקות','שניות'].entries()){
   const w=alarmWheel(i?60:Math.max(100,amount[0]+1),amount[i],title,n=>{amount[i]=n;if(!tracking)touched=true;sync()});
   settlers.push(w);labels.append(node('span','',title));
   if(i)roll.append(node('span','awColon',':'));roll.append(w.wheel)
  }
  body.append(labels,roll,info);
  const bar=node('div','plChoices');
  if(existing){
   api.clockTick=()=>{
    if(touched||roll.querySelector(':active')||!page.isConnected)return;
    const s=Math.ceil(remain(existing)/1000);
    if(seconds()===s)return;
    tracking=true;[Math.floor(s/3600),Math.floor(s/60)%60,s%60].forEach((v,i)=>settlers[i].set(v));tracking=false
   };
   const active=node('div','plLive'),value=node('bdi','plTime',howLong(remain(existing)));
   value.dataset.clock=existing.id;value.dir='ltr';
   const pause=iconButton(existing.paused?'opPlay':'opPause',existing.paused?'המשך':'השהיה','plPause',()=>{
    if(existing.paused){existing.at=Date.now()+existing.left;existing.paused=false;makeAudio()}
    else{existing.left=remain(existing);existing.paused=true}
    persist();pause.replaceChildren(iconEl(existing.paused?'opPlay':'opPause'));pause.setAttribute('aria-label',existing.paused?'המשך':'השהיה');sync()
   });
   active.append(node('span','','זמן שנותר'),value,pause);body.prepend(active);
   bar.append(btn('התחלה מחדש','',()=>startClock({id:existing.id,title:name.value,prefs,kind:'timer',seconds:Math.ceil(existing.span/1000)})));
   for(const n of [1,5])bar.append(btn('+'+n+' דק׳','',()=>set(Math.ceil((touched?seconds():remain(existing)/1000)+60*n))))
  }else for(const n of [1,5,10,20])bar.append(btn(n+' דק׳','',()=>set(n*60)));
  function set(s){
   const a=[Math.floor(s/3600),Math.floor(s/60)%60,s%60];
   settlers.forEach((w,i)=>w.set(a[i]));touched=true;sync()
  }
  body.append(bar);alertOptions(body,prefs);sync();
  save.onclick=()=>{
   settlers.forEach(w=>w.settle());
   if(!seconds())return;
   if(!existing)return startClock({kind:'timer',prefs,title:name.value,seconds:seconds()});
   existing.prefs=prefs;existing.title=name.value.trim()||clockLabel.timer;
   if(touched){
    existing.span=seconds()*1000;existing.at=Date.now()+existing.span;existing.left=existing.span
   }
   current=existing;draft=null;persist();draw()
  }
 }
 function edit(existing,seed){
  api.clockTick=null;page.dataset.view='edit';settlers=[];
  const base=existing||seed||{},top=node('div','awHead awDrag'),name=node('input','plTitle');
  name.value=base.title===clockLabel[type]?'':base.title||'';name.placeholder=cal?'שם האירוע':timer?'שם הטיימר':'מה להזכיר?';
  name.maxLength=120;name.setAttribute('aria-label',name.placeholder);name.dir='auto';
  top.append(iconEl(type,'awIcon'),name,iconButton('write','עריכת שם','plPen',()=>name.focus()));
  const body=node('div','plBody plEditor'),actions=node('div','awActions'),save=btn(timer?'התחלה':'שמירה','awSave',null);
  if(existing)actions.append(btn('מחיקה','plDelete',e=>{
   const b=e.currentTarget;if(!b.dataset.confirm){b.dataset.confirm='yes';b.textContent='לאשר?';return}
   if(cal){model.events=model.events.filter(x=>x.id!==existing.id);persist();openAgenda()}
   else deleteClock(existing)
  }));
  actions.append(save,btn('ביטול','awDismiss',()=>{
   if(seed&&draft){draft=null;current=null;if(cal)kind='agenda';draw()}else overview()
  }));
  if(timer)durationEditor(existing,base,name,body,save);
  else datedEditor(existing,base,name,body,save);
  name.onkeydown=e=>{if(e.key==='Enter')name.blur()};
  show(top,body,actions)
 }
 function datedEditor(existing,base,name,body,save){
  const suggested=new Date(Math.ceil((Date.now()+30*60000)/900000)*900000);
  const d={...base,kind:type,date:base.date||(base.at?dateKey(new Date(base.at)):cal&&day>today()?day:dateKey(suggested)),time:base.time||hhmm(base.at?new Date(base.at):suggested)};
  if(!isTime(d.time))d.time=hhmm(suggested);
  if(!cal&&base.time&&!base.date&&!base.at)d.date=dateKey(new Date(nextAlarm(d.time)));
  if(!isDate(d.date))d.date=today();
  if(cal)d.duration=d.duration||30;
  let [h,m]=d.time.split(':').map(Number);
  const info=node('div','plInfo'),roll=node('div','awRoll'),dates=node('div','plDates'),opts=node('div','plChoices');
  roll.dir='ltr';
  function setDate(v){d.date=v;d.absolute=null;refreshDates();sync()}
  function refreshDates(){
   dates.replaceChildren(dateInput(d.date,setDate));
   for(const [i,t] of ['היום','מחר'].entries()){
    const v=dateKey(plusDays(new Date(),i)),b=btn(t,'',()=>setDate(v));
    b.setAttribute('aria-pressed',String(v===d.date));dates.append(b)
   }
  }
  refreshDates();
  const wh=alarmWheel(24,h,'שעות',v=>{h=v;changeTime()}),wm=alarmWheel(60,m,'דקות',v=>{m=v;changeTime()});
  settlers.push(wh,wm);
  roll.append(node('span','awBand'),wh.wheel,node('span','awColon',':'),wm.wheel);
  function changeTime(){d.time=pad(h)+':'+pad(m);delete d.unclear;d.absolute=null;sync()}
  function sync(){
   d.title=name.value.trim();const issues=missing(d);
   save.disabled=issues.length>0;
   info.textContent=issues.length?question(d):conflict(d)?'חפיפה עם '+conflict(d).title:cal?'סיום ב־'+hhmm(new Date(localStamp(d.date,d.time)+d.duration*60000)):shortDay(d.date)+' · '+d.time;
   info.classList.toggle('plWarn',!!conflict(d)||issues.includes('past'))
  }
  name.oninput=sync;body.append(dates,roll,info);
  if(cal){
   const length=node('input');length.type='number';length.min=1;length.max=1440;length.value=d.duration;length.setAttribute('aria-label','משך בדקות');
   const choose=v=>{d.duration=v;if(document.activeElement!==length)length.value=[15,30,60,90].includes(v)?'':v;length.placeholder='אחר';[...opts.querySelectorAll('button')].forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.min===v)));sync()};
   for(const n of [15,30,60,90]){const b=btn(n+'׳','',()=>choose(n));b.dataset.min=n;opts.append(b)}
   length.oninput=()=>choose(+length.value);opts.append(length,node('small','','דק׳'));choose(d.duration);
   const loc=node('input','plLocation');loc.placeholder='הוספת מקום';loc.value=d.location||'';loc.setAttribute('aria-label','מיקום');loc.oninput=()=>d.location=loc.value;
   body.append(opts,loc);
   if(existing){
    const links=node('div','plLinks'),google=node('a','','Google Calendar ↗');
    const stamp=ms=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
    google.href='https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:existing.title,location:existing.location||'',dates:stamp(existing.at)+'/'+stamp(existing.at+existing.duration*60000)});
    google.target='_blank';google.rel='noopener noreferrer';links.append(eventLink(existing),google);body.append(links)
   }
  }else reminderOptions(body,d,setDate,v=>{d.time=v;[h,m]=v.split(':').map(Number);wh.set(h);wm.set(m);changeTime()});
  save.onclick=()=>{
   settlers.forEach(w=>w.settle());sync();if(save.disabled)return;
   if(cal){listDate=d.date;saveEvent(d)}else startClock(d)
  };
  sync()
 }
 mode(!!proposed&&floatLayer.hasAttribute('data-expanded'));
}
