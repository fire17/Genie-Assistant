// This view owns no history. The native host supplies only the paired project's status.
const orbitProject=(()=>{
 const t=(en,he)=>stage.dir==='ltr'?en:he;
 const stateLabels={
  'Approval':['Approval needed','ממתין לאישור'],'Input requested':['Input needed','נדרשת תשובה'],
  'Possible question':['Possible question','ייתכן שיש שאלה'],'Plan only?':['Possible plan only','ייתכן שזו תוכנית בלבד'],
  'Blocked?':['May be blocked','ייתכן שיש חסם'],Working:['Working','בעבודה'],Quiet:['Quiet','ללא פעילות לאחרונה'],
  Failed:['Failed','נכשל'],Stopped:['Interrupted','נעצר'],Review:['Review','לבדיקה'],
  'Reported done':['Reported done','דווח שהסתיים'],'No turn':['No activity','ללא פעילות'],
  Writing:['Writing','כותב'],Responded:['Responded','השיב'],'Running command':['Running command','מריץ פקודה'],
  'Ran command':['Ran command','הריץ פקודה'],'File changes':['Editing files','עורך קבצים'],
  'Web search':['Searching','מחפש ברשת'],'Agent activity':['Coordinating','מתאם עבודה'],'Tool activity':['Using a tool','מפעיל כלי']
 };
 const kinds={'Main session':['Main','ראשי'],'Side chat':['Side chat','שיחה צדדית'],Agent:['Agent','סוכן']};
 const icon=()=>{
  const span=node('span','opMark');
  span.innerHTML='<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><circle cx="24" cy="24" r="15" stroke="currentColor" opacity=".36"/><ellipse cx="24" cy="24" rx="23" ry="8" transform="rotate(-33 24 24)" stroke="currentColor" stroke-width="1.6"/><circle cx="24" cy="24" r="5.2" fill="currentColor"/><circle cx="40" cy="12" r="3.3" fill="#b2ffe8"/></svg>';
  return span
 };
 let target,full,timer,ticket=0,revision=0,last=0,model,filter='active',expanded='',query='',topic='',limit=30,ui;
 function stop(){
  if(!target)return;
  clearInterval(timer);ticket++;
  if(full)window.GenieHost?.projectOrbit?.(0,false,0);
  wipe();target=null;ui=null
 }
 function wipe(){
  revision=0;last=0;model=null;expanded=topic=query='';
  if(full&&ui){
   ui.body.replaceChildren();ui.filters.replaceChildren();ui.query.value='';
   ui.message.textContent=t('Waiting for Orbit on your Mac','ממתין לחיבור ל־Orbit במק');
   connection(false)
  }else target?.querySelector('.opCard')?.remove()
 }
 function connection(live){
  ui.status.textContent=live?t('Live','בזמן אמת'):t('Connecting','מתחבר');
  ui.status.classList.toggle('opLive',live)
 }
 function poll(){
  if(!target?.isConnected){stop();return}
  if(document.hidden)return;
  if(last&&performance.now()-last>11500)wipe();
  window.GenieHost.projectOrbit(++ticket,full,revision)
 }
 function start(list,inside){
  if(typeof window.GenieHost?.projectOrbit!=='function')return;
  target=list;full=inside;
  if(full){
   filter='active';limit=30;target.classList.add('opPage');
   const head=node('div','opHead'),title=node('div','opBrand'),status=node('span','opStatus');
   title.append(icon(),node('strong','','Orbit'));head.append(title,status);
   const message=node('div','opCaption',t('Connecting to your Mac…','מתחבר למק…'));
   const filters=node('div','opFilters'),body=node('div','opBody'),input=node('input','opQuery');
   input.type='search';input.placeholder=t('Find a session or topic','חיפוש שיחה או נושא');input.dir='auto';
   input.setAttribute('aria-label',input.placeholder);input.autocomplete='off';input.spellcheck=false;
   input.oninput=()=>{query=input.value.trim().toLowerCase();limit=30;render()};
   target.append(head,message,filters,input,body);
   ui={status,message,filters,query:input,body};connection(false)
  }
  timer=setInterval(poll,inside?1050:2400);poll()
 }
 function card(){
  if(target.querySelector('.opCard'))return;
  const b=btn(null,'opCard',()=>{detail=orbitProject;renderDock()}),v=node('span','opBrandText');
  v.append(node('strong','','Genie Chat'),node('span','',t('Orbit · Project activity','Orbit · פעילות הפרויקט')));
  b.append(icon(),v,iconEl('next','opNext'));target.prepend(b)
 }
 function render(){
  if(!model||!ui)return;
  const {rows,total,warming}=model;
  const before=target.scrollTop,focus=document.activeElement?.dataset.opFocus;
  const active=rows.filter(x=>x.active),needs=rows.filter(x=>x.needs);
  const stats=[[t('Working','בעבודה'),active,'active'],[t('Attention','לתשומת לב'),needs,'needs'],[t('All','הכול'),rows,'all']];
  const count=k=>rows.filter(x=>x.kind===k).length;
  ui.message.textContent=warming?t('Live activity first · Gathering evidence…','הפעילות כבר כאן · משלים נתוני בדיקות…'):
    t('Main · '+count('Side chat')+(count('Side chat')===1?' side chat':' side chats')+' · '+count('Agent')+(count('Agent')===1?' agent':' agents'),'ראשי · '+(count('Side chat')===1?'שיחת צד אחת':count('Side chat')+' שיחות צד')+' · '+(count('Agent')===1?'סוכן אחד':count('Agent')+' סוכנים'))+
    (rows.length<total?t(' · Showing '+rows.length+' of '+total,' · מוצגים '+rows.length+' מתוך '+total):'');
  ui.filters.replaceChildren(...stats.map(([label,list,id])=>{
   const b=btn(null,'',()=>{filter=id;limit=30;topic='';expanded='';render()});
   b.dataset.opFocus=b.dataset.scope=id;b.setAttribute('aria-pressed',String(filter===id));
   b.append(node('strong','',list.length),node('span','',label));return b
  }));
  const scoped=stats.find(s=>s[2]===filter)[1];
  const filtered=scoped.filter(x=>(!topic||x.topics.includes(topic))&&(!query||[x.name,...x.topics,t(...kinds[x.kind]),t(...stateLabels[x.state])].join(' ').toLowerCase().includes(query)));
  const frag=document.createDocumentFragment();
  if(topic){
   const reset=btn(topic+'  ×','opTopic',()=>{topic='';limit=30;render()});
   reset.setAttribute('aria-label',t('Clear topic ','ניקוי נושא ')+topic);frag.append(reset)
  }
  if(!filtered.length)frag.append(node('p','opEmpty',query||topic?t('No matches','אין תוצאות'):warming?t('Updating…','מעדכן…'):
    filter==='needs'?t('Nothing flagged for review','אין כרגע פריטים שסומנו לבדיקה'):t('No active sessions right now','אין שיחות פעילות כרגע')));
  for(const item of filtered.slice(0,limit)){
   const row=node('div','opRow'),open=item.key===expanded;
   const b=btn(null,'opMain',()=>{expanded=open?'':item.key;render()});
   b.dataset.opFocus=item.key;b.setAttribute('aria-expanded',String(open));
   const chip=node('span','opRole',t(...kinds[item.kind]));
   const name=node('b','',item.name);name.dir='auto';name.style.textAlign=stage.dir==='ltr'?'left':'right';
   const line=node('span','opName'),sub=node('span','opSub');
   const status=item.active&&item.state==='Working'?item.step:item.state;
   const stamp=new Date(item.at*1000);
   const now=new Date();
   const date=stamp.toDateString()===now.toDateString()?{hour:'2-digit',minute:'2-digit',hour12:false}:{month:'short',day:'numeric'};
   const when=node('time','',item.at?stamp.toLocaleString(stage.dir==='ltr'?'en-GB':'he-IL',date):'');
   sub.append(chip,node('span','',t(...(stateLabels[status]||stateLabels[item.state]))));
   line.append(name,sub);
   row.dataset.state=item.needs?'alert':item.active?'running':'idle';
   b.append(node('i','opDot'),line,when,iconEl('next','opNext'));row.append(b);
   if(open){
    const more=node('div','opDetail');
    const parent=rows.find(x=>x.key===item.parent);
    if(parent)more.append(node('div','opParent',t('Under ','בתוך ')+parent.name));
    if(warming&&!item.active)more.append(node('span','',t('Checking evidence…','משלים נתונים…')));
    else{
     const proof=node('div','opProof');
     for(const [label,num] of [[t('Files','קבצים'),item.edits],[t('Checks passed','בדיקות עברו'),item.checks],[t('Failed','נכשלו'),item.failed],[t('Queued','בתור'),item.queued]]){
      const part=node('span');part.append(node('strong','',num),node('small','',label));proof.append(part)
     }
     more.append(proof)
    }
    for(const tag of item.topics){
     const a=btn(tag,'opTopic',()=>{topic=tag;expanded='';limit=30;render();target.scrollTop=0});a.dir='auto';more.append(a)
    }
    row.append(more)
   }
   frag.append(row)
  }
  if(filtered.length>limit)frag.append(btn(t('Show more','הצגת עוד'),'opMore',()=>{limit+=30;render()}));
  frag.append(node('p','opFoot',t('Read only · Latest turn per session. Status estimates can change. Passed checks don’t confirm a release.','צפייה בלבד · מוצג הסבב האחרון בכל שיחה. חלק מהמצבים הם הערכות. בדיקות שעברו אינן אישור הפצה.')));
  ui.body.replaceChildren(frag);
  if(focus)Array.from(target.querySelectorAll('[data-op-focus]')).find(b=>b.dataset.opFocus===focus)?.focus({preventScroll:true});
  target.scrollTop=before
 }
 window.genieOrbitReceive=(id,json)=>{
  if(!target||id!==ticket||document.hidden)return;
  try{
   const data=JSON.parse(json);
   if(!data.available){wipe();if(full)ui.message.textContent=t('Orbit is disconnected. Waiting for the paired Mac…','החיבור ל־Orbit נותק. ממתין למק המצומד…');return}
   if(!full){card();return}
   if(!data.revision){if(last)wipe();return}
   last=performance.now();
   if(data.snapshot?.v===1&&Array.isArray(data.snapshot.rows)&&data.revision!==revision){
    model=data.snapshot;
    if(!revision&&!model.rows.some(r=>r.active))filter='all';
    revision=data.revision;render()
   }
   connection(!!model)
  }catch{wipe()}
 };
 document.addEventListener('visibilitychange',()=>{
  if(!target)return;
  if(document.hidden){ticket++;wipe();window.GenieHost.projectOrbit(0,false,0)}
  else poll()
 });
 return {start,stop}
})();
