// Alarm scheduling and interaction. Included in the schedule closure so voice,
// the dial editor and the alert all use the same local clocks.
const weekdays=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
const weekText=days=>days.length===7?'כל יום':days.length===0?'פעם אחת':days.join('')==='01234'?'ראשון עד חמישי':days.join('')==='56'?'שישי ושבת':days.map(n=>'אבגדהוש'[n]+'׳').join(', ');
function nextAlarm(time,days=[],after=Date.now()){
 const start=new Date(after);
 for(let i=0;i<=7;i++){
  const d=plusDays(start,i);
  if(days.length&&!days.includes(d.getDay()))continue;
  const t=localStamp(dateKey(d),time);
  if(t>after&&hhmm(new Date(t))===time)return t
 }
}
function finishAlarm(item){
 stopRing(item);
 if(!item.days?.length){if(item.prefs?.song)songStore(item.prefs.song,null).catch(()=>{});return deleteClock(item)}
 item.at=nextAlarm(item.time,item.days);item.span=item.at-Date.now();item.ringing=false;
 notified.delete(item.id);persist();drawIfVisible()
}
function toggleAlarm(item,on,redraw=true){
 item.enabled=on;item.ringing=false;notified.delete(item.id);
 if(on){
  makeAudio();
  if(item.at<=Date.now()||item.days?.length)item.at=nextAlarm(item.time||hhmm(new Date(item.at)),item.days);
  item.span=item.at-Date.now()
 }
 persist();if(redraw)drawIfVisible()
}

// The wheel tracks unbounded positions. Only the visible values wrap.
function alarmWheel(count,initial,label,onChange){
 const wheel=node('div','awWheel');wheel.tabIndex=0;wheel.dir='ltr';
 wheel.setAttribute('role','spinbutton');wheel.setAttribute('aria-label',label);
 wheel.setAttribute('aria-valuemin','0');wheel.setAttribute('aria-valuemax',count-1);
 const core=typeof genieCore!=='undefined'?genieCore:null;
 const step=55,wrap=value=>(value%count+count)%count;
 let pos=initial,selected=initial,drag=null,frame=0,tail=0,goal=null,keySeq='',keyAt=0;
 const cells=Array.from({length:7},()=>node('span','awDigit'));
 for(const c of cells)c.setAttribute('aria-hidden','true');
 wheel.append(...cells);
 function render(p){
  pos=p;
  const center=Math.round(pos),index=wrap(center);
  if(core)core.e.dial(pos-center);
  for(let i=-3;i<=3;i++){
   const delta=center+i-pos,r=Math.abs(delta),c=cells[((center+i)%7+7)%7];
   const text=pad(wrap(center+i));if(c.textContent!==text)c.textContent=text;
   c.classList.toggle('awCenter',i===0);
   if(core){
    const q=core.wheel,k=(i+3)*4;
    c.style.transform='translate3d(0,'+q[k]+'px,0) scale('+q[k+1]+','+q[k+2]+')';
    c.style.opacity=q[k+3];continue
   }
   const angle=delta*.62;
   const y=step*Math.sin(angle)/.62;
   c.style.transform='translate3d(0,'+y+'px,0) scale('+(1-.41*Math.min(1,r))+','+Math.max(.05,Math.cos(angle)*(1-.29*Math.min(1,r)))+')';
   c.style.opacity=r>=1.8?0:Math.max(0,1-.64*r)
  }
  wheel.setAttribute('aria-valuenow',index);wheel.setAttribute('aria-valuetext',pad(index));
  if(selected!==index){selected=index;onChange(index)}
 }
 function halt(){cancelAnimationFrame(frame);clearTimeout(tail);goal=null}
 function glide(to,v=0){
  halt();
  const from=pos,start=performance.now();
  let duration,power;
  if(core){
   core.e.glide(pos,to,v,+!reduced.matches);
   [goal,duration,power]=core.wheel
  }else{
   // Compatibility for restricted browsers without WebAssembly.
   v=reduced.matches||Math.abs(v)<.003?0:Math.max(-.068,Math.min(.068,v));
   goal=Math.round(to+v*335);
   duration=v?Math.min(1680,Math.max(230,Math.abs((goal-pos)/v)*4.3)):Math.min(390,155+Math.abs(goal-pos)*38);
   power=v?4.3:3
  }
  const dist=goal-from;
  if(!duration||reduced.matches||Math.abs(dist)<.001){render(goal);goal=null;return}
  function tick(now){
   if(!wheel.isConnected||goal===null)return;
   const t=Math.max(0,Math.min(1,(now-start)/duration));
   render(from+dist*(core?core.e.genie_ease(t,power):1-(1-t)**power));
   if(t<1)frame=requestAnimationFrame(tick);else goal=null
  }
  frame=requestAnimationFrame(tick)
 }
 function settle(){halt();render(Math.round(pos))}
 wheel.onpointerdown=e=>{
  if(e.button!==0||!e.isPrimary)return;
  const moving=goal!==null;halt();
  const bounds=wheel.getBoundingClientRect();
  drag={id:e.pointerId,y:e.clientY,origin:pos,k:wheel.clientHeight/bounds.height/step,t:e.timeStamp,v:0,last:e.clientY,moving};
  wheel.setPointerCapture(e.pointerId);wheel.focus({preventScroll:true})
 };
 wheel.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const d=drag,dy=d.y-e.clientY;
  if(!d.moved&&Math.abs(dy)<3)return;
  d.moved=true;
  const dt=e.timeStamp-d.t;
  if(dt>0){
   const speed=(d.last-e.clientY)*d.k/Math.max(6,dt);
   d.v=dt>90?speed:.38*d.v+.62*speed;d.last=e.clientY;d.t=e.timeStamp
  }
  render(d.origin+dy*d.k)
 };
 function finish(e){
  const d=drag;if(!d||d.id!==e.pointerId)return;
  drag=null;
  if(e.type!=='pointerup')return glide(pos);
  if(!d.moved){
   const b=wheel.getBoundingClientRect(),offset=(d.y-b.top-b.height/2)*d.k;
   glide(Math.round(pos)+(d.moving?0:Math.abs(offset)>.48?Math.sign(offset):0));return
  }
  const v=Math.max(-.068,Math.min(.068,d.v))*Math.max(0,1-(e.timeStamp-d.t)/100);
  glide(pos,v)
 }
 wheel.onpointerup=wheel.onpointercancel=wheel.onlostpointercapture=finish;
 wheel.addEventListener('wheel',e=>{
  if(e.ctrlKey||!e.deltaY)return;
  e.preventDefault();e.stopPropagation();
  if(Math.abs(e.deltaY)>=80||e.deltaMode){
   glide((goal??Math.round(pos))+Math.sign(e.deltaY));return
  }
  halt();render(pos+e.deltaY/step);
  tail=setTimeout(()=>glide(pos),95)
 },{passive:false});
 wheel.onkeydown=e=>{
  const changes={ArrowUp:1,ArrowDown:-1,PageUp:5,PageDown:-5};
  const k=e.key;
  if(k in changes)glide((goal??Math.round(pos))+changes[k]);
  else if(k==='Home'||k==='End'||/^\d$/.test(k)){
   if(performance.now()-keyAt>1000||keySeq.length===2)keySeq='';
   keyAt=performance.now();
   if(/^\d$/.test(k)){keySeq+=k;if(+keySeq>=count)keySeq=k}
   const number=k==='Home'?0:k==='End'?count-1:+keySeq;
   halt();render(number)
  }else return;
  e.preventDefault()
 };
 // Platform pickers use the same validated draft update as touch and keys.
 wheel.setNativeValue=n=>{if(Number.isInteger(n)&&n>=0&&n<count){halt();render(n)}};
 render(initial);
 return {wheel,settle,set(n){halt();render(n)}}
}

function previewAlarm(container){
 const samples=[['07:30','בוקר טוב',[0,1,2,3,4]],['08:15','אימון בוקר',[0,2,4]],['13:00','ארוחת צהריים',[]],['19:45','יוגה',[1,3]]].map(([time,title,days],i)=>({
  id:id(),kind:'alarm',time,title,days,at:nextAlarm(time,days),enabled:i!==2
 }));
 renderAlarm(container,samples[0],null,samples)
}
function renderAlarm(container,selected,seed=null,samples=null){
 const list=samples||model.clocks.filter(c=>c.kind==='alarm');
 const surface=node('section','awRoot');surface.dataset.mode='alarm';
 if(samples)surface.dataset.preview='';
 const defaultTime='07:30',original=selected||seed||{};
 const time=original.time||(original.at?hhmm(new Date(original.at)):defaultTime);
 let [hr,min]=time.split(':').map(Number),days=[...(original.days||[])];
 const originalAt=original.at||original.absolute;
 const explicit=original.date||(!days.length&&originalAt>nextAlarm(time)+60000?dateKey(new Date(originalAt)):'');
 let date=explicit,dirty=false;
 const startName=original.title===clockLabel.alarm?'':original.title||'';
 const fmt=()=>pad(hr)+':'+pad(min);
 const defaultName=()=>selected?'שעון מעורר':'שעון חדש';
 function at(){
  if(originalAt&&fmt()===time&&date===explicit&&days.join()===(original.days||[]).join()&&originalAt>Date.now())return originalAt;
  if(days.length)return nextAlarm(fmt(),days);
  if(date)return localStamp(date,fmt());
  if(originalAt&&fmt()===time&&originalAt>Date.now())return originalAt;
  return nextAlarm(fmt())
 }
 const title=()=>name.value.trim()||defaultName();
 surface.toggleAttribute('data-new',!selected);
 const studio=node('div','awStudio'),head=node('div','awHead'),nameBox=node('label','awName');
 const name=node('input','awText');name.type='text';name.maxLength=70;name.value=startName;name.placeholder=defaultName();
 name.setAttribute('aria-label','שם השעון');name.enterKeyHint='done';name.autocomplete='off';
 const mirror=node('span','awSizer');mirror.setAttribute('aria-hidden','true');
 nameBox.append(mirror,name,iconEl('write','awPen'));
 const icon=iconEl('alarm','awIcon');
 head.append(icon,nameBox);
 const sw=(item,change)=>{
  const b=btn(null,'awSwitch',()=>change(item.enabled===false));
  b.setAttribute('role','switch');b.setAttribute('aria-checked',String(item.enabled!==false));
  b.setAttribute('aria-label',item.title+' '+(item.time||hhmm(new Date(item.at))));
  b.disabled=!!item.ringing;return b
 };
 const prefs={volume:70,tone:'bell',ramp:0,snooze:5,before:0,trigger:'',...original.prefs};
 let enabled=original.enabled!==false,pendingFile=null,loading=false;
 const switcher=sw({enabled,title:'הפעלת השעון',time:' '},()=>{enabled=!enabled;switcher.setAttribute('aria-checked',String(enabled));refresh()});
 head.append(switcher);
 const cancel=btn('ביטול','awDismiss',()=>reopen(selected||list[0]||null,false));
 const settings=node('div','awSettings');
 function choice(title,key,options){
  const row=node('label','awOption',title),select=node('select');
  for(const [v,t] of options)select.add(new Option(t,v));
  select.value=prefs[key];select.onchange=()=>{
   prefs[key]=typeof prefs[key]==='number'?+select.value:select.value;
   refresh()
  };
  row.append(select);return row
 }
 const volume=node('input');volume.type='range';volume.min=0;volume.max=100;volume.value=prefs.volume;volume.dir='ltr';volume.setAttribute('aria-label','עוצמת צלצול');
 const level=node('bdi','',prefs.volume+'%'),vol=node('label','awOption awVolume','עוצמה');
 volume.oninput=()=>{prefs.volume=+volume.value;level.textContent=prefs.volume+'%';refresh()};
 vol.append(volume,level);
 const sound=choice('צליל','tone',[['bell','פעמונים'],['soft','זריחה'],['song','שיר מהמכשיר'],['quiet','ללא צליל']]);
 const upload=node('input');upload.type='file';upload.accept='audio/*';upload.hidden=true;
 const fileBtn=btn(prefs.filename||'בחירת שיר מהמכשיר','awFile',()=>upload.click());
 const note=node('div','awProblem');note.setAttribute('role','status');
 upload.onchange=async()=>{
  const f=upload.files[0];if(!f)return;
  makeAudio();loading=true;note.textContent='בודק את השיר…';refresh();
  try{
   if(f.size>32000000)throw Error();
   await audio.decodeAudioData(await f.arrayBuffer());
   pendingFile=f;fileBtn.textContent=prefs.filename=f.name;note.textContent=''
  }catch{note.textContent='בחרו קובץ שמע נתמך עד 32MB'}
  loading=false;refresh()
 };
 const advanced=node('details','awAdvanced');
 advanced.append(node('summary','','נודניק, תזכורות ופעולות'),
  choice('נודניק','snooze',[[0,'כבוי'],[3,'3 דקות'],[5,'5 דקות'],[10,'10 דקות'],[15,'15 דקות']]),
  choice('הגברה הדרגתית','ramp',[[0,'כבויה'],[15,'15 שניות'],[30,'30 שניות'],[60,'דקה']]),
  choice('התראה מקדימה','before',[[0,'ללא'],[5,'5 דקות לפני'],[10,'10 דקות לפני'],[15,'15 דקות לפני']]));
 const trigger=choice('לאחר כיבוי הצלצול','trigger',[['','ללא פעולה'],['agenda','פתיחת היומן'],['weather','תחזית מזג האוויר'],['timer','טיימר ל־10 דקות']]);
 advanced.append(trigger);settings.append(vol,sound,upload,fileBtn,note,advanced);
 const scroll=node('div','awEditScroll');scroll.onscroll=()=>scroll.classList.toggle('awScrolled',scroll.scrollTop>4);
 advanced.ontoggle=()=>{if(advanced.open)scroll.scrollTo({top:scroll.scrollHeight,behavior:reduced.matches?'instant':'smooth'})};
 sound.lastChild.addEventListener('change',()=>{if(prefs.tone==='song'&&!prefs.filename)upload.click()});
 const main=node('div','awRoll'),separator=node('span','awColon',':');main.dir='ltr';
 const hours=alarmWheel(24,hr,'שעות',n=>{hr=n;refresh()});
 const minutes=alarmWheel(60,min,'דקות',n=>{min=n;refresh()});
 main.append(hours.wheel,separator,minutes.wheel);main.prepend(node('span','awBand'));
 const meta=node('div','awMeta'),dateBox=node('label','awDate'),dayLabel=node('span'),pick=node('input');
 pick.type='date';pick.min=dateKey(new Date());pick.setAttribute('aria-label','תאריך השעון');
 const relative=node('span','awRelative');dateBox.append(dayLabel,iconEl('event'),pick);
 pick.onclick=()=>{try{pick.showPicker()}catch{}};
 pick.oninput=()=>{date=pick.value;refresh()};
 meta.append(dateBox,relative);
 const repeat=node('div','awRepeat'),legend=node('div','awLegend'),freq=node('strong'),all=btn('','awAll',()=>{
  days=days.length===7?[]:[0,1,2,3,4,5,6];refresh()
 });
 legend.append(freq,all);
 repeat.setAttribute('role','group');repeat.setAttribute('aria-label','ימי חזרה');
 weekdays.forEach((day,i)=>{
  const b=btn('אבגדהוש'[i],'awDay',()=>{
   days=days.includes(i)?days.filter(d=>d!==i):[...days,i].sort();refresh()
  });
  b.setAttribute('aria-label','יום '+day);repeat.append(b)
 });
 const actions=node('div','awActions'),save=btn('שמירה','awSave',commit);
 const remove=btn(null,'awDelete',()=>erase());remove.setAttribute('aria-label','מחיקת שעון');
 remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14M10 10v7m4-7v7"/></svg>';
 actions.append(remove,save,cancel);
 const others=node('div','awOthers'),hint=node('div','awHint',samples?'הדגמה בלבד · השעונים לא יצלצלו':clockHint());
 const listing=node('div','awStudio awList'),bar=node('div','awListHead awDrag');
 const plus=btn(null,'awPlus',()=>reopen(null,true));plus.append(iconEl('plus'));plus.setAttribute('aria-label','שעון חדש');
 bar.append(iconEl('alarm'),node('strong','','שעונים מעוררים'),plus);
 const addRow=btn('שעון חדש','awLast',()=>reopen(null,true));addRow.prepend(iconEl('plus'));
 const listHint=node('div','awHint',hint.textContent);
 listing.append(bar,others,listHint);
 scroll.append(main,meta,legend,repeat,settings);
 studio.classList.add('awEdit');studio.append(head,scroll,actions,hint);
 function mode(edit){
  studio.hidden=!edit;listing.hidden=edit;
  surface.toggleAttribute('data-list',!edit);
  if(edit)scroll.scrollTop=0;
  else if(others.scrollHeight>others.clientHeight){
   const active=others.querySelector('.awSelected');
   if(active)others.scrollTop=active.offsetTop
  }
 }

 const compact=node('div','scClockCard scSun'),stamp=node('div','scAlarmTime'),tag=node('div','scClockTag'),tagTitle=node('div','scClockTitle'),until=node('div','scUntil'),left=node('span','scCounter');
 until.append(left);compact.append(tagTitle,stamp,tag,until);alarmTarget(compact,!!samples);
 surface.append(compact,listing,studio);container.replaceChildren(surface);container.scrollTop=0;
 if(!samples)root=surface;
 if(floatLayer.hasAttribute('data-expanded')&&!expansion&&!reduced.matches){
  main.animate([{opacity:.25,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:190,easing:'ease-out'})
 }
 function reopen(item,edit=false){
  if(samples)renderAlarm(container,item,null,samples);
  else{current=item;draft=item?null:draftFor('alarm');kind='alarm';draw()}
  container.firstElementChild.alarm?.mode(edit)
 }
 function erase(){
  if(!selected)return;
  if(samples){list.splice(list.indexOf(selected),1);reopen(list[0]||null)}
  else deleteClock(selected);
  const next=container.querySelector('.awList .awHint');
  container.firstElementChild.alarm?.mode(false);if(!next)return;
  const undo=btn('ביטול מחיקה','awUndo',()=>{
   if(samples)list.push(selected);
   else{model.clocks.unshift(selected);persist()}
   reopen(selected)
  });
  const message=next.textContent;
  next.replaceChildren(node('span','','השעון נמחק'),undo);
  setTimeout(()=>{
   if(undo.isConnected)next.textContent=message;
   if(selected.prefs?.song&&!(samples||model.clocks).includes(selected))songStore(selected.prefs.song,null).catch(()=>{})
  },5500)
 }
 async function commit(){
  hours.settle();minutes.settle();refresh();if(save.disabled)return;
  if(prefs.tone==='song'&&pendingFile){
   loading=true;refresh();
   try{prefs.song=id();await songStore(prefs.song,pendingFile)}
   catch{loading=false;delete prefs.song;note.textContent='שמירת השיר נכשלה';refresh();return}
   if(!surface.isConnected){songStore(prefs.song,null).catch(()=>{});return}
  }
  if(prefs.tone!=='song'){delete prefs.song;delete prefs.filename}
  if(original.prefs?.song&&original.prefs.song!==prefs.song)songStore(original.prefs.song,null).catch(()=>{});
  const obj={prefs,enabled,id:selected?.id||id(),kind:'alarm',title:name.value.trim()||clockLabel.alarm,time:fmt(),days:[...days],absolute:at()};
  if(samples){
   const item={...obj,at:obj.absolute};delete item.absolute;
   if(selected)list.splice(list.indexOf(selected),1,item);else list.unshift(item);
   reopen(item)
  }else startClock(obj);
  container.firstElementChild.alarm?.mode(false)
 }
 function status(){
  const target=at(),diff=target-Date.now(),sec=Math.ceil(diff/1000);
  const valid=Number.isFinite(target)&&diff>0&&hhmm(new Date(target))===fmt();
  const disabled=!enabled;
  const when=valid?shortDay(dateKey(new Date(target))).replace('יום ',''):'תאריך אחר';
  const mins=Math.ceil(sec/60),h=Math.floor(mins/60),m=mins%60;
  const span=sec<60?'בעוד פחות מדקה':h>=24?'בעוד '+(Math.floor(h/24)===1?'יום':Math.floor(h/24)===2?'יומיים':Math.floor(h/24)+' ימים')+(h%24?' ו־'+h%24+' שע׳':''):h?'בעוד '+h+' שע׳'+(m?' ו־'+m+' דק׳':''):'בעוד '+m+' דק׳';
  const sub=disabled?'כבוי':valid?span:'בחרו מועד עתידי';
  dayLabel.textContent=when;
  if(document.activeElement!==pick)pick.value=valid?dateKey(new Date(target)):date||'';
  dateBox.classList.toggle('awFixed',!!days.length);pick.disabled=!!days.length;
  relative.textContent=sub;save.disabled=!valid||loading||(prefs.tone==='song'&&!prefs.song&&!pendingFile);
  fileBtn.hidden=prefs.tone!=='song';volume.disabled=prefs.tone==='quiet';
  cancel.disabled=remove.disabled=loading;
  if(left.textContent!==sub)left.textContent=sub;
  tag.textContent=when;
  surface.alarm.sub=selected&&!dirty?sub:'טיוטה · '+when;
  surface.alarm.valid=!save.disabled
 }
 function refresh(){
  dirty=fmt()!==time||name.value.trim()!==startName||days.join()!==(original.days||[]).join()||date!==explicit;
  mirror.textContent=name.value||defaultName();
  const editing=dirty||!selected;
  surface.toggleAttribute('data-dirty',dirty);
  remove.hidden=!selected;
  freq.textContent=days.length?weekText(days):'ללא חזרה';
  all.textContent=days.length===7?'ניקוי':'כל יום';
  [...repeat.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(days.includes(i))));
  tagTitle.textContent=title();stamp.textContent=fmt();
  surface.alarm.time=fmt();surface.alarm.title=title();surface.alarm.editing=editing;
  status()
 }
 surface.alarm={commit,mode,discard(){if(!studio.hidden)reopen(selected||list[0]||null,false)},settle(){hours.settle();minutes.settle()},status};
 name.oninput=refresh;
 name.onfocus=()=>name.select();
 name.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();name.blur()}};
 head.classList.add('awDrag');
 const rows=[...list].sort((a,b)=>(a.time||hhmm(new Date(a.at))).localeCompare(b.time||hhmm(new Date(b.at))));
 others.setAttribute('aria-label','שעונים מעוררים');others.setAttribute('role','group');
 for(const item of rows){
  const row=node('div','awRow');
  const b=btn(null,'awPick',()=>reopen(item,true));if(item===selected)row.classList.add('awSelected');
  const value=node('bdi','awSmallTime',item.time||hhmm(new Date(item.at)));value.dir='ltr';
  const details=node('span','awDetails');
  details.append(node('strong','',item.title),node('small','',item.days?.length?weekText(item.days):shortDay(dateKey(new Date(item.at)))));
  const [rh,rm]=value.textContent.split(':');value.replaceChildren(node('span','awLH',rh),node('span','awLS',':'),node('span','awLM',rm));
  b.append(value,details);
  row.append(b,sw(item,on=>{
   if(samples){item.enabled=on;if(on)item.at=nextAlarm(item.time,item.days)}
   else toggleAlarm(item,on,false)
   row.lastChild.setAttribute('aria-checked',String(on));
   if(item===selected){enabled=on;switcher.setAttribute('aria-checked',String(on));refresh()}
  }));others.append(row)
 }
 if(!rows.length){
  const empty=node('div','awEmpty');
  empty.append(iconEl('alarm'),node('strong','','אין עדיין שעונים'),node('span','','אפשר להוסיף שעון כאן או לבקש מג׳יני להעיר אותך.'));
  others.append(empty)
 }
 others.append(addRow);mode(!selected);
 refresh();
 function updateStatus(){
  if(!surface.isConnected)return;
  if(!expansion&&!document.hidden&&!hours.wheel.matches(':active')&&!minutes.wheel.matches(':active'))status();
  setTimeout(updateStatus,15000)
 }
 setTimeout(updateStatus,15000);
}
