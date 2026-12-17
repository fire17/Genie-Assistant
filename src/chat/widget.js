// A compact view of the currently mounted utility. The full view still owns
// drafts, forecasts, contacts and clock controls, including voice updates.
const viewportDock=by('widgetWindow'),faceDock=by('opalFace');
const looks=[...document.querySelectorAll('#alarmLooks [data-look]')];
const initialLook=request.get('alarm');
const alarmBlur=by('lower').cloneNode();
alarmBlur.id='alarmBlur';by('lower').after(alarmBlur);
// Both sizes are measured in the same logical phone coordinates.
const marginKey='genie.widgets.inset.v1';
const widgetMargin=()=>Math.max(4,Math.min(22,Number(localRead(marginKey,12))||12));
function setWidgetMargin(n){stage.style.setProperty('--card-inset',n+'px')}
setWidgetMargin(widgetMargin());
window.addEventListener('storage',e=>{if(e.key===marginKey)setWidgetMargin(widgetMargin())});
document.addEventListener('pointerdown',()=>stage.removeAttribute('data-key-nav'),true);
document.addEventListener('keydown',e=>{
 if(e.key==='Tab'||e.key.startsWith('Arrow'))stage.dataset.keyNav=''
},true);
const widgetPref='ginie.widgets.layout.v1';
let widgetStyle=localRead(widgetPref,localRead('ginie.alarm.layout.v2','dock'));
let alarmStyle=['free','boxed'].includes(initialLook)?initialLook:null;
if(!['edge','dock'].includes(widgetStyle)){
 if(!alarmStyle&&['free','boxed'].includes(widgetStyle))alarmStyle=widgetStyle;
 widgetStyle='dock'
}
if(['dock','edge'].includes(initialLook||request.get('style'))){
 widgetStyle=initialLook||request.get('style');alarmStyle=null
}
let slide,widgetKind,widgetHost,widgetState,closing=false;
function widgetOpen(){return !floatLayer.hidden&&!viewportDock.hidden}
function canDock(){return !alarmStyle||!widgetHost?.querySelector('.alarmTarget')}
function paintLook(){
 const isAlarm=!!widgetHost?.querySelector('.alarmTarget');
 const choice=isAlarm&&alarmStyle||widgetStyle;
 floatLayer.dataset.alarm=choice;
 stage.dataset.finish=widgetStyle;
 for(const b of looks){
  b.hidden=!isAlarm&&['boxed','free'].includes(b.dataset.look);
  b.setAttribute('aria-pressed',String(b.dataset.look===choice))
 }
}
for(const b of looks)b.onclick=()=>{
 const key=b.dataset.look;
 alarmStyle=['free','boxed'].includes(key)?key:null;
 if(!alarmStyle){
  widgetStyle=key;
  try{localStorage.setItem(widgetPref,JSON.stringify(key))}catch{}
 }
 showWidget()
};
paintLook();
function alarmTarget(card,sample=false){
 card.classList.add('alarmTarget');
 if(sample)card.dataset.alarmSample='';
 card.setAttribute('role','button');card.tabIndex=0;
 card.setAttribute('aria-expanded',String(!alarmStyle));
 card.onclick=()=>{
  if(floatLayer.hasAttribute('data-expanded')){collapseSheet();return}
  showDetails()
 };
 card.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();card.click()}}
}
function flyIn(el){
 if(reduced.matches)return null;
 return el.animate([{transform:'translateY(-160px)'},{transform:'translateY(0)'}],
    {duration:490,easing:'cubic-bezier(.32,.02,.16,1)'})
}
function stopSlide(){
 if(slide){slide.onfinish=null;slide.cancel();slide=null}
 closing=false;floatLayer.removeAttribute('data-leaving');floatLayer.removeAttribute('data-arriving')
}
function releaseWidget(){
 widgetHost?.disposePrefs?.();
 resetExpansion();
 stopSlide();watchWidget.disconnect();widgetHost=null;widgetState=null;
 viewportDock.hidden=true;floatLayer.removeAttribute('data-compact');
 faceDock.replaceChildren();quickSheet.inert=false
}
function revealSheet(autoFocus=false){
 if(!widgetHost)return;
 stopSlide();viewportDock.hidden=true;floatLayer.removeAttribute('data-compact');
 quickSheet.inert=false;setLift(0);
 widgetHost.querySelector('.alarmTarget')?.setAttribute('aria-expanded','true');
 if(autoFocus){quickSheet.setAttribute('data-write','');opalWrite.setAttribute('aria-expanded','true');askField.focus({preventScroll:true})}
 else if(stage.hasAttribute('data-key-nav'))(floatLayer.hasAttribute('data-expanded')?downGrip:by('quickMin')).focus({preventScroll:true});
 // Weather can finish loading before the expanded view becomes visible.
 for(const el of widgetHost.querySelectorAll('.wxSlider [aria-pressed=true]')){
  const row=el.parentNode;row.scrollLeft=el.offsetLeft-(row.clientWidth-el.offsetWidth)/2
 }
}
function showWidget(){
 if(!widgetHost||floatLayer.hidden)return;
 resetExpansion();
 const unsent=faceDock.querySelector('input')?.value;
 stopSlide();swapMotion?.cancel();paintLook();
 floatPill.hidden=true;floatLayer.removeAttribute('data-mini');
 if(!canDock()){
  revealSheet();widgetHost.querySelector('.alarmTarget').setAttribute('aria-expanded','false');return
 }
 widgetHost.querySelector('.alarmTarget')?.setAttribute('aria-expanded','true');
 quickSheet.inert=true;floatLayer.dataset.compact='';viewportDock.hidden=false;
 paintWidget();
 if(unsent&&faceDock.querySelector('input'))faceDock.querySelector('input').value=unsent;
 slide=flyIn(faceDock);
 if(slide){
  // A timer cannot identify the last frame on a cold or busy renderer.
  // Keep the card and its title together until the slide actually finishes.
  floatLayer.setAttribute('data-arriving','');
  const entering=slide;
  entering.onfinish=()=>{
   if(entering===slide&&!closing)floatLayer.removeAttribute('data-arriving')
  }
 }
}
function retireWidget(){
 closing=true;
 floatLayer.setAttribute('data-leaving','');
 // Restore the moving glyphs before translating their painted background.
 window.panelClient?.travel?.();
}
function dismissSheet(){
 if(closing)return;
 if(reduced.matches||expansion)return hideUtilities();
 retireWidget();
 const bounds=quickSheet.getBoundingClientRect();
 const distance=(floatLayer.getBoundingClientRect().top-bounds.top-bounds.height/2)/(stage.getBoundingClientRect().width/390);
 slide=quickSheet.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY('+distance+'px) scale(.94,.06)'}],
  {duration:270,easing:'cubic-bezier(.5,0,.24,1)',fill:'both'});
 slide.onfinish=hideUtilities
}
function foldWidget(){
 if(!widgetOpen()||closing)return;
 if(reduced.matches)return hideUtilities();
 if(!slide){slide=flyIn(faceDock);slide.finish()}
 retireWidget();
 slide.onfinish=hideUtilities;
 slide.playbackRate=-1.3;slide.play()
}
stage.addEventListener('click',e=>{
 if(e.target.closest('#gesture'))return;
 if(e.detail&&e.target===stage&&clock()<blockClickUntil){e.preventDefault();e.stopImmediatePropagation();return}
 if(e.target.closest('#clockAlert,.micIndicator'))return;
 if(floatLayer.hasAttribute('data-expanded')&&!e.target.closest('#utilities,#stripe')){
  e.stopImmediatePropagation();e.preventDefault();dismissSheet();return
 }
 if(!widgetOpen()||e.target.closest('#floatLayer'))return;
 if(!e.target.closest('#stripe')){e.preventDefault();e.stopImmediatePropagation()}
 foldWidget()
},true);
function beginWidget(host,kind){
 const stayExpanded=floatLayer.hasAttribute('data-expanded')&&!expansion;
 releaseWidget();widgetHost=host;widgetKind=kind;
 if(stayExpanded)floatLayer.dataset.expanded='';
 quickSheet.removeAttribute('data-write');opalWrite.setAttribute('aria-expanded','false');
 watchWidget.observe(host,{childList:true,subtree:true,characterData:true});
 queueMicrotask(()=>{if(widgetHost===host&&!widgetState)syncWidget()})
}
const watchWidget=new MutationObserver(syncWidget);
function syncWidget(){
 if(!widgetHost||!visibleTool||!floatPill.hidden)return;
 if(expansion){
  if(widgetHost.firstElementChild!==expansion.root)settleExpansion(expansion.target);
  else{
   for(const {g,target} of expansion.counters)g.textContent=target.textContent;
   return
  }
 }
 const root=widgetHost.firstElementChild;if(!root)return;
 const k=root.dataset.mode||widgetKind;
 const phase=root.planner?'plan':root.querySelector('.scClockCard')?'clock':root.querySelector('.scEvent')?'saved':root.querySelector('input')?'draft':'other';
 const state=k+'-'+phase;
 const previous=widgetState;widgetState=state;
 if(widgetKind!==k){widgetKind=k;labelExpanded()}
 if(!previous){
  if(floatLayer.hasAttribute('data-expanded')){
   paintLook();labelExpanded();revealSheet();
   if(!reduced.matches){
    // Reveal a complete list. No compact placeholder or detached native
    // labels while its surface is still moving.
    const owner=widgetHost;
    floatLayer.setAttribute('data-arriving','');
    slide=quickSheet.animate([{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}],{duration:215,easing:'ease-out'});
    slide.onfinish=()=>{if(widgetHost===owner)floatLayer.removeAttribute('data-arriving')}
   }
  }else{
   showWidget();
   if(root.alarm&&root.alarm.editing&&root.alarm.autoOpen)requestAnimationFrame(()=>{if(widgetHost?.firstElementChild===root)showDetails()})
  }
  return
 }
 if(floatLayer.hasAttribute('data-expanded')){
  const title=root.querySelector('.scClockTitle');
  if(title)title.classList.toggle('isGeneric',title.textContent===dailyLabels[k]);
  root.querySelector('.alarmTarget')?.setAttribute('aria-expanded','true')
 }
 if(closing)return;
 if(!widgetOpen()){
  if(floatLayer.hasAttribute("data-expanded"))return;
  if(previous!==state&&['clock','saved'].includes(phase))showWidget();
  return
 }
 if(previous!==state){showWidget();return}
   if(root.planner&&faceDock.dataset.plan===root.planner.key){
  const v=root.planner.read?.(),counter=faceDock.querySelector('.opCount');
  if(v&&counter){counter.textContent=v.count;faceDock.style.setProperty('--left',100*v.ratio+'%')}
  return
 }
 if(root.alarm&&faceDock.querySelector('.awH')){
  if(!!faceDock.querySelector('.awQuick')!==root.alarm.editing||faceDock.querySelector('.opValue').textContent!==root.alarm.time||faceDock.querySelector('.opTitle').textContent!==root.alarm.title){paintWidget();return}
  const shown=faceDock.querySelector('.opSub');
  if(shown)shown.textContent=root.alarm.sub;
  return
 }
 if(phase==='clock'&&faceDock.dataset.clock===root.querySelector('[data-clock]')?.dataset.clock&&faceDock.dataset.paused===root.dataset.paused&&faceDock.dataset.ringing===root.dataset.ringing){
   updateTime();return
 }
 if(k==='calculator'&&faceDock.querySelector('.opValue')){
   faceDock.querySelector('.opValue').textContent=root.querySelector('output').value;return
 }
 paintWidget()
}
const part=(c,t)=>node('span',c,t);
function toolButton(title,icon,fn,cls='opButton'){
 const b=btn(null,cls,fn);b.setAttribute('aria-label',title);b.title=title;b.innerHTML=graphic(icon);return b
}
function lines(title,sub){
 const box=part('opLines');
 box.append(part('opTitle',title),part('opSub',sub));return box
}
function updateTime(){
 const source=widgetHost.querySelector('.scCounter');
 if(!source)return;
 const clock=faceDock.querySelector('.opCount');
 if(clock)clock.textContent=source.textContent;
 const meter=widgetHost.querySelector('.scMeter');
 if(meter)faceDock.style.setProperty('--left',(100-parseFloat(meter.style.strokeDashoffset||0))+'%')
}
function paintWidget(){
 const host=widgetHost,k=widgetKind;
 if(!host)return;
 const one=s=>host.querySelector(s),get=s=>one(s)?.textContent.trim()||'';
 const list=s=>[...host.querySelectorAll(s)];
 const detail=()=>showDetails(),go=s=>()=>one(s)?.click();
 const primary=btn(null,'opPrimary',detail);
 primary.title='פתיחת פרטים';
 const lead=(...items)=>{primary.append(...items);faceDock.append(primary)};
 const glyph=icon=>iconEl(icon,'opMark');
 const large=t=>{const n=part('opValue',t);n.dir='ltr';return n};
 const shortcut=(text,action)=>btn(text,'opChip',action);
 const controls=(...items)=>{const row=part('opShortcuts');row.append(...items);faceDock.append(row)};
 const field=(name,send)=>{
   const f=node('form','opForm'),input=node('input');
   input.placeholder=name;input.setAttribute('aria-label',name);input.dir='auto';input.maxLength=500;
   const button=toolButton('ביצוע','send',null);button.type='submit';
   f.append(input,button);f.onsubmit=e=>{e.preventDefault();if(input.value.trim())send(input.value.trim())};
   faceDock.append(f)
 };
 const grip=btn(null,'upGrip',()=>showDetails());
 grip.setAttribute('aria-label','החלקה למעלה או לחיצה להרחבה');
 faceDock.replaceChildren(grip);faceDock.dataset.kind=k;
 faceDock.setAttribute('aria-label',dailyLabels[k]||'ג׳יני');
 delete faceDock.dataset.clock;
 if(k==='settings'){lead(glyph('settings'),lines(dailyLabels.settings,'קול, מראה והרשאות'),iconEl('next'));return}
 if(k==='actions'){
  const tiles=list('.qTile').slice(0,6).map(el=>{
   const b=btn(null,'opTile',()=>el.click());b.title=el.textContent;b.setAttribute('aria-label',b.title);
   b.append(el.querySelector('svg').cloneNode(true),part('',b.title));return b
  });
  controls(...tiles,toolButton('כל הפעולות','more',detail,'opTile'));
  field('מה לעשות בשבילך?',typedQuick);return
 }
 if(k==='weather'){
  if(one('.wxTemp')){
   const chosen=one('.wxHour[aria-pressed=true]'),slot=part('opClimate');
   if(chosen)slot.append(chosen.querySelector('svg').cloneNode(true));
   const when=get('.wxWhen').split(' · ');
   const hour=when.at(-1).replace(' מקומי','');
   const label=get('.wxPlace b'),condition=get('.wxReading strong');
   const rain=get('.wxFacts>div:nth-child(2) bdi');
   const text=lines(label,when[0]+' · '+hour);
   const info=lines(condition,rain&&rain!=='—'?'גשם '+rain:'');
   lead(large(get('.wxTemp')),text,info,slot);
   return
  }
  if(one('.wxLoading')){lead(glyph('weather'),lines('מזג האוויר',get('.wxLoading')));return}
  const opts=list('.wxOptions button');
  lead(glyph('weather'),lines(get('h3')||'מזג האוויר',''),iconEl('next'));
  controls(...opts.slice(0,4).map(o=>shortcut(o.firstChild.textContent,()=>o.click())));
  return
 }
 if(k==='message'||k==='app'){
  const people=list('.quickPerson');
  if(people.length){
   const buttons=people.slice(0,4).map(el=>{
    const b=btn(null,'opContact',()=>el.click());b.append(el.firstElementChild.cloneNode(true),part('',el.querySelector('strong').textContent.split(' ')[0]));return b
   });
   lead(lines(get('.askPerson'),'כל אנשי הקשר'),iconEl('next'));controls(...buttons)
  }else{
   const links=list('.externalApp');
   lead(glyph('gridOpen'),lines(get('.askPerson')||'פתיחת אפליקציה',''),iconEl('next'));
   controls(...links.slice(0,3).map(el=>{const a=el.cloneNode(true);a.className='opChip';a.querySelector('.appLetter')?.remove();return a}))
  }
  return
 }
 if(k==='calculator'){
  const value=large(one('output')?.value||'0');
  lead(lines('מחשבון','לחיצה לפתיחת המקשים'),value,iconEl('next'));return
 }
 const plan=host.firstElementChild?.planner;
 delete faceDock.dataset.plan;
 if(plan){
  faceDock.dataset.plan=plan.key;
  const {item,proposed,type}=plan,d=item||proposed||{};
  const open=mode=>{plan.direct=mode;detail()};
  primary.onclick=()=>open(true);
  if(type==='timer'){
   if(item){
    const v=plan.read(),value=large(''),count=part('opCount',v.count);count.dir='ltr';value.append(count);
    lead(value,lines(item.title,item.paused?'מושהה':plan.total));
    faceDock.style.setProperty('--left',100*v.ratio+'%');
    faceDock.append(toolButton(item.paused?'המשך':'השהיה',item.paused?'opPlay':'opPause',plan.toggle,'opButton opPauseKey opDial'))
   }else{
    lead(glyph('timer'),lines('טיימר','בחירת משך'),iconEl('next'));
    controls(...[1,5,10,20].map(n=>shortcut(n+' דק׳',()=>plan.start(n))))
   }
   return
  }
  if(type==='reminder'){
   if(item){
    const stamp=part('opStamp'),info=lines(item.title,'');
    const count=part('opCount',plan.read().count);count.dir='ltr';info.lastChild.append('בעוד ',count);
    stamp.append(large(plan.time),part('opSub',plan.day));lead(stamp,info)
   }else lead(glyph('reminder'),lines(d.title||'תזכורת חדשה',d.time||'בחירת מועד'))
  }
  if(type==='event'){
   const date=d.date||plan.day,at=new Date(date+'T12:00');
   const stamp=part('opDate');stamp.append(part('',at.toLocaleDateString('he-IL',{month:'short'})),part('',at.getDate()));
   lead(stamp,lines(d.title||(proposed?'אירוע חדש':'היומן שלי'),[d.time,d.location||(!item?'הוספת אירוע':'')].filter(Boolean).join(' · ')));
  }
  if(type==='event'&&proposed&&!scheduleState().missing.length)faceDock.append(shortcut('שמירה',()=>runQuick({kind:'event',action:'save'})));
  else faceDock.append(toolButton('הוספה','plus',()=>open('new')));return
 }
 const alarm=host.firstElementChild?.alarm;
 if(k==='alarm'&&alarm){
  const value=large(''),[h,m]=alarm.time.split(':');
  value.append(part('awH',h),part('awSep',':'),part('awM',m));
  lead(value,lines(alarm.title,alarm.sub),glyph('alarm'));
  primary.onclick=e=>{alarm.direct=!!e.target.closest('.opValue');detail()};
  if(alarm.editing){
   const apply=toolButton(host.firstElementChild.hasAttribute('data-preview')?'שמירה בהדגמה':'הפעלת שעון','awCheck',alarm.commit,'opButton awQuick');
   apply.disabled=!alarm.valid;faceDock.append(apply)
  }
  return
 }
 const root=one('.scRoot');
 if(!root){lead(glyph('agents'),lines(dailyLabels[k],get('.taskNote')));return}
 const clock=one('.scClockCard');
 if(clock){
  const paused=root.dataset.paused==='true',ringing=root.dataset.ringing==='true';
  faceDock.dataset.clock=one('[data-clock]')?.dataset.clock||'sample';
  faceDock.dataset.paused=root.dataset.paused;faceDock.dataset.ringing=root.dataset.ringing;
  const count=part('opCount',get('.scCounter'));count.dir='ltr';
  const title=get('.scClockTitle')||dailyLabels[k];
  if(k==='timer'){
   const value=large('');value.append(count);
   lead(value,lines(title,ringing?'הזמן נגמר':paused?'מושהה':get('.scClockTag')));
   if(!ringing)faceDock.append(toolButton(paused?'המשך':'השהיה',paused?'opPlay':'opPause',go('.scControls .scMain'),'opButton opPauseKey opDial'))
  }else{
   const info=lines(title,'');info.lastChild.append(ringing?'הזמן נגמר':'בעוד ',count);
   const value=large(get('.scAlarmTime'));
   if(k==='reminder'){const stamp=part('opStamp');stamp.append(value,part('opSub',get('.scClockTag')));lead(stamp,info,glyph(k))}
   else lead(value,info,glyph('alarm'));
 
  }
  updateTime();return
 }
 if(k==='agenda'||k==='event'){
  const draft=scheduleState().draft;
  const entries=list('.scEntry'),next=entries.find(el=>Number(el.dataset.at)>=Date.now())||entries[0];
  const date=next?.dataset.day||root.dataset.day||draft?.date;
  const at=date?new Date(date+'T12:00'):new Date();
  const stamp=part('opDate');stamp.append(part('',at.toLocaleDateString('he-IL',{month:'short'})),part('',String(at.getDate())));
  const saved=!!one('.scEvent');
  const title=saved?get('.scEventTitle'):next?.querySelector('.scRowTitle').firstChild.textContent||draft?.title||get('.scBlank')||'אירוע חדש';
  const sub=saved?'\u2066'+get('.scHours')+'\u2069':next?[next.querySelector('.scClockValue').textContent,get('.scSubhead')&&at.toLocaleDateString('he-IL',{weekday:'long'}),entries.length>1?entries.length+' אירועים':''].filter(Boolean).join(' · '):draft?[draft.time,get('.scAsk')].filter(Boolean).join(' · '):'היומן שלי';
  lead(date?stamp:glyph('event'),lines(title,sub));
  if(k==='agenda')faceDock.append(toolButton('אירוע חדש','plus',()=>runQuick({kind:'event',action:'new'})));
  else if(saved)faceDock.append(toolButton('עריכה','write',()=>{detail();one('.scAlt').click()}));
  else if(one('.scMain:enabled'))faceDock.append(shortcut('שמירה',go('.scMain')));
  else faceDock.append(toolButton('השלמת פרטים','write',detail));
  return
 }
 if(k==='timer'){
  lead(glyph('timer'),lines('טיימר','בחירת משך'),iconEl('next'));
  controls(...[1,5,10,20].map(n=>shortcut(n+' דק׳',()=>runQuick({kind:k,seconds:n*60,action:'new'}))));return
 }
 const draft=scheduleState().draft;
 lead(glyph(k),lines(draft?.title||dailyLabels[k],get('.scAsk')||get('.scBlank')));
 faceDock.append(toolButton(draft?'השלמת פרטים':'יצירה',draft?'write':'plus',()=>{
   detail();if(!draft)one('.scMain')?.click()
 }))
}
Object.assign(lineArt,{awCheck:'M4 12l5 5L20 6',opPause:'M8 5v14M16 5v14',opPlay:'M7 4v16l12-8Z'});

const remindersQueue=[];
function scheduleAlert(info){
 const el=by('clockAlert');
 if(!info||remindersQueue.some(n=>n.id===info.id))return;
 remindersQueue.push(info);
 if(remindersQueue.length===1)showAlert();
 function showAlert(){
  const x=remindersQueue[0];el.replaceChildren();el.hidden=!x;
  if(!x){stage.removeAttribute('data-ringing');return}
  stage.dataset.ringing=x.kind;
  const content=node('div','opalFace opNotice');
  content.append(iconEl(x.kind,'opMark'),lines(x.title||dailyLabels[x.kind],x.summary));
  function resolve(cb){
   content.inert=true;
   const finish=()=>{cb?.();remindersQueue.shift();showAlert()};
   if(reduced.matches)return finish();
   content.animate([{transform:'none'},{transform:'translateY(-160px)'}],{duration:305,easing:'ease-in',fill:'forwards'}).onfinish=finish
  }
  if(x.snooze)content.append(btn('עוד '+(x.minutes||5)+' דק׳','opChip',()=>resolve(x.snooze)));
  content.append(toolButton('סגירה','x',()=>resolve(x.dismiss)));
  el.append(content);flyIn(content)
 }
}
if(looks.some(b=>b.dataset.look===initialLook)&&!dest){
 const replay=btn('הצגת השעון מחדש','alarmReplay',()=>{
  if(!visibleTool&&!call)previewAlarm(launchSheet('alarm'))
 });
 by('alarmLooks').after(replay);requestAnimationFrame(()=>replay.click())
}
