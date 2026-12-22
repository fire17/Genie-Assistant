// Page linked history without mixing in demo calls.
let callFilter='all';
lineArt.waDeclined='M5 8l7 7 7-7M5 15V8h7M16 15l5 5m0-5-5 5';
async function callsPanel(){
 const account=attempt,peer=detail?.waPeer,rtl=stage.dir!=='ltr';
 const l=(he,en)=>rtl?he:en;
 const heading=pageTitle(peer?l('פרטי שיחה','Call details'):l('שיחות WhatsApp','WhatsApp calls'));
 heading.querySelector('.next').setAttribute('aria-label',peer?l('חזרה לרשימה','Back to calls'):l('חזרה לצ׳אט','Back to chats'));
 if(!peer)phoneControl(heading);else callRec.status(heading);
 const list=pageList();list.classList.add('waLog');
 const valid=()=>live&&attempt===account&&tab==='calls'&&list.isConnected;
 const labels={
  missed:l('שיחה שלא נענתה','Missed call'),declined:l('שיחה שנדחתה','Declined call'),
  incoming:l('שיחה נכנסת','Incoming call'),outgoing:l('שיחה יוצאת','Outgoing call')
 };
 const icon=d=>d==='declined'?'waDeclined':d;
 const dateKey=at=>new Date(at).setHours(0,0,0,0);
 const today=dateKey(Date.now()),yesterday=new Date(today);yesterday.setDate(yesterday.getDate()-1);
 const fullDate=new Intl.DateTimeFormat(rtl?'he-IL':'en-GB',{day:'numeric',month:'short',year:'numeric'});
 const day=at=>dateKey(at)===today?l('היום','Today'):dateKey(at)===+yesterday?l('אתמול','Yesterday'):fullDate.format(at);
 const duration=seconds=>seconds<3600?callTime(seconds):Math.floor(seconds/3600)+':'+callTime(seconds%3600).padStart(5,'0');
 const description=e=>e.direction==='outgoing'&&!e.seconds?l('ניסיון חיוג','Outgoing attempt'):labels[e.direction];
 const person=e=>rows.find(t=>t.jid===e.jid)||{wa:true,id:'wa-'+e.jid,jid:e.jid,name:e.name,
  group:e.group||e.jid.endsWith('@g.us')?l('קבוצת WhatsApp','WhatsApp group'):'',posts:[]};
 const face=(t,known)=>avatar(known?t:{name:t.name});
 const nameFor=t=>{const label=node('strong','',t.name);label.dir='auto';return label};
 const openChat=t=>{
  if(!valid())return;
  switchDock('chat',true);setMode('inbox');messages(t,'open')
 };
 function callButton(t,full=false){
  const b=button(full?l('שיחה','Call'):'',async()=>{
   if(!valid()||!b.isConnected||b.disabled)return;
   b.disabled=true;try{await dial(t)}finally{b.disabled=false}
  },full?'logCallback':'callToChat');
  bindWhatsAppTap?.(b,()=>valid()&&{op:'dial',jid:t.jid});
  b.prepend(iconEl('waPhone'));b.setAttribute('aria-label','WhatsApp · '+t.name);return b
 }
 function status(e){
  const line=node('small','logStatus '+e.direction);
  line.append(iconEl(icon(e.direction)),node('span','',description(e)));
  if(e.video)line.append(iconEl('previewVideo'));
  if(e.seconds>0)line.append(node('bdi','',duration(e.seconds)));
  return line
 }
 function moment(at){
  const el=node('time','',displayTime(at));el.dateTime=new Date(at).toISOString();el.dir='ltr';
  el.title=new Date(at).toLocaleString(rtl?'he-IL':'en-GB');return el
 }
 function row(e,group){
  const t=person(e),known=e.known!==false;
  const item=node('div','callRow'),meta=node('span','about'),title=node('span','logName');
  title.append(nameFor(t));
  if(group?.length>1)title.append(node('bdi','logCount','×'+group.length));
  const open=button('',()=>{
   if(!valid()||!item.isConnected)return;
   if(!group)return openChat(t);
   scrollPlaces.calls=list.scrollTop;detail={waPeer:t.jid,at:e.at,direction:e.direction};renderDock()
  },'recent'+(group?' '+e.direction:''));
  meta.append(title);
  if(group){
   const when=moment(e.at);
   if(dateKey(e.at)!==today)when.append(node('small','',day(e.at)));
   meta.append(status(e));open.append(face(t,known),meta,when);
   open.setAttribute('aria-label',[l('פרטי שיחה עם','Call details for'),t.name,description(e),day(e.at),displayTime(e.at),
    e.seconds?duration(e.seconds):'',group.length>1?'×'+group.length:''].filter(Boolean).join(' · '))
  }else{
   meta.append(node('small','',t.group?l('קבוצת WhatsApp','WhatsApp group'):'WhatsApp'));
   open.append(face(t,true),meta);open.setAttribute('aria-label',l('פתיחת צ׳אט עם ','Chat with ')+t.name)
  }
  item.append(open);
  if(known)item.append(callButton(t));
  return item
 }
 function showDetail(entries){
  const latest=entries[0];
  if(!latest){
   list.append(node('p','logEmpty',l('השיחה כבר אינה ביומן האחרון','This call is no longer in recent history.')));return
  }
  const t=person(latest),known=latest.known!==false;
  const card=node('div','logCard'),title=node('h3','',t.name);
  title.dir='auto';card.append(face(t,known),title);
  if(known){
   const actions=node('div','logActions');
   const chat=button(l('הודעה','Message'),()=>openChat(t),'logChat');chat.prepend(iconEl('bubble'));
   actions.append(chat,callButton(t,true));card.append(actions)
  }else card.append(node('small','',l('אין צ׳אט מקושר','No linked conversation')));
  list.append(card);
  if(known)callRec.contact(card,t.name);
  let previous,selected;
  for(const e of entries){
   if(previous!==dateKey(e.at)){previous=dateKey(e.at);list.append(sectionTitle(day(e.at)))}
   const item=node('div','logAttempt');
   item.append(status(e),moment(e.at));list.append(item);
   if(e.at===detail.at&&e.direction===detail.direction){selected=item;item.setAttribute('aria-current','true')}
  }
  heading.querySelector('.next').focus({preventScroll:true});
  if(selected&&selected.getBoundingClientRect().bottom>list.getBoundingClientRect().bottom-16){
   list.scrollTop=selected.offsetTop-list.clientHeight/2
  }
 }
 function retry(where){
  where.append(button(l('הטעינה נכשלה · ניסיון נוסף','Loading failed · Try again'),()=>{if(valid())renderDock()},'waLoad'))
 }
 function contacts(where,data,offset){
  if(data?.error||!Array.isArray(data?.chats)){retry(where);return}
  if(!offset&&!data.chats.length){where.append(node('p','logEmpty',l('אין צ׳אטים זמינים','No available chats')));return}
  for(const c of data.chats)where.append(row(c));
  offset+=data.chats.length;
  if(data.more&&data.chats.length)where.append(button(l('אנשי קשר נוספים','More contacts'),async e=>{
   const key=e.currentTarget;key.disabled=true;
   const next=await ask('list',{offset,text:''});
   if(!valid()||!key.isConnected)return;
   if(next.error){key.disabled=false;key.textContent=l('ניסיון נוסף','Try again');return}
   key.remove();contacts(where,next,offset)
  },'waLoad'))
 }
 list.setAttribute('aria-busy','true');
 list.append(node('p','logEmpty',l('יומן השיחות נטען…','Loading calls…')));
 const scope=peer&&/@(s\.whatsapp\.net|lid|g\.us)$/.test(peer)?{jid:peer}:!peer&&callFilter==='missed'?{flag:true}:{};
 const [log,initial]=await Promise.all([ask('calls',scope),peer||callFilter==='missed'?null:ask('list',{offset:0,text:''})]);
 if(!valid())return;
 list.setAttribute('aria-busy','false');list.replaceChildren();
 if(log.error||!Array.isArray(log.calls)){retry(list);return}
 const normalize=rows=>rows.filter(e=>e?.jid&&Number.isFinite(e.at)).map(e=>({...e,
  direction:['incoming','declined','missed'].includes(e.direction)?e.direction:'outgoing',
  seconds:Number.isFinite(e.seconds)&&e.seconds>0?Math.floor(e.seconds):0
 })).sort((a,b)=>b.at-a.at);
 const calls=normalize(log.calls);
 let more=!!log.more,offset=log.calls.length;
 function loadOlder(){
  if(!more)return;
  const b=button(l('שיחות קודמות','Earlier calls'),async()=>{
   b.disabled=true;
   const next=await ask('calls',{...scope,offset});
   if(!valid()||!b.isConnected)return;
   if(!Array.isArray(next.calls)||next.error){
    b.disabled=false;b.textContent=l('ניסיון נוסף','Try again');return
   }
   const top=list.scrollTop;
   more=!!next.more&&next.calls.length>0;offset+=next.calls.length;
   calls.push(...normalize(next.calls));
   if(peer)details();else render();
   list.scrollTop=top
  },'waLoad');
  list.append(b)
 }
 function details(){
  list.replaceChildren();showDetail(calls.filter(e=>e.jid===peer));loadOlder()
 }
 if(peer){details();return}
 const filters=node('div','filters callFilters logFilters');
 filters.setAttribute('role','group');filters.setAttribute('aria-label',l('סינון שיחות','Filter calls'));
 const directory=node('div','logDirectory');
 directory.append(sectionTitle(l('שיחה חדשה ב־WhatsApp','New WhatsApp call')));
 let requested=false;
 function render(){
  const offset=scrollPlaces.calls||0,missed=calls.filter(c=>c.direction==='missed');
  filters.querySelector('[data-log-filter=missed]').textContent=l('לא נענו','Missed')+(missed.length?' · '+missed.length+(more?'+':''):'');
  list.replaceChildren();
  for(const b of filters.children)b.setAttribute('aria-pressed',b.dataset.logFilter===callFilter);
  if(callFilter!=='contacts'){
   const entries=callFilter==='missed'?missed:calls;
   list.append(sectionTitle(l('שיחות WhatsApp','WhatsApp calls')));
   if(!entries.length)list.append(node('p','logEmpty',callFilter==='missed'?l('אין שיחות שלא נענו','No missed calls'):l('עדיין אין שיחות','No recent calls')));
   const groups=new Map();
   for(const e of entries){
    const key=dateKey(e.at)+'/'+e.jid;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(e)
   }
   for(const group of groups.values())list.append(row(group[0],group));
   loadOlder()
  }
  if(callFilter!=='missed'){
   list.append(directory);
   if(!requested){
    requested=true;
    if(initial)contacts(directory,initial,0);
    else ask('list',{offset:0,text:''}).then(data=>{if(valid())contacts(directory,data,0)})
   }
  }
  list.scrollTop=offset
 }
 for(const [key,label] of [['all',l('הכול','All')],['missed',l('לא נענו','Missed')],['contacts',l('אנשי קשר','Contacts')]]){
  const b=button(label,()=>{
   if(!valid()||callFilter===key)return;
   callFilter=key;scrollPlaces.calls=0;
   // A page of answered calls says nothing about older missed calls.
   // Offset always belongs to one query, including when returning from detail.
   if(scope.flag||(key==='missed'&&more)){renderDock();return}
   render()
  },'');
  b.dataset.logFilter=key;filters.append(b)
 }
 list.before(filters);render()
}
