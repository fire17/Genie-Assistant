// Same dock, components and application back stack, isolated practice records.
// Interactive controls dispatch local intent names only. No live recipient,
// media, provider, address book or dialer is reachable from these renderers.
function geniePracticeScreen({l,policy,space,route,content,simulationStrip,navigate,go,act,stack,card,grid,group,badge,caption,input,row,titleRow,paint,execute,team,share,ideas}){
 const labels={chat:l('צ׳אטים','Chats'),wishes:l('משאלות','Wishes'),projects:l('פרויקטים','Projects'),calls:l('שיחות','Calls')};
 if(!policy.can(space)||!Object.hasOwn(labels,space))return navigate('chat');
 const bar=pageTitle(labels[space]),list=pageList();
 list.classList.add('betaPage','profileSpace');list.dir=stage.dir;
 simulationStrip(list);
 const contacts=[
  {id:'maya',name:l('מאיה','Maya'),text:l('מה עם הטיול בשישי?','Still up for Friday’s trip?')},
  {id:'daniel',name:l('דניאל','Daniel'),text:l('אשלח את התמונות בערב','I’ll send the photos tonight')},
  ...(policy.can('agents')?[{id:'genie',agent:true,name:'Genie',text:l('יש לי רעיון למסלול','I have a route in mind')}]:[])
 ];
 const find=id=>contacts.find(p=>p.id===id);
 const alive=fn=>()=>{if(list.isConnected)fn()};
 const chat=id=>go({space:'chat',contact:id});
 const edit=(key,label,button,op,args={})=>input('workspace-'+key,label,button,text=>execute(op,{...args,text}));
 const read=()=>caption(l('לפרופיל הזה יש גישת צפייה בלבד כאן.','This profile has read-only access here.'));
 const call=p=>act(l('חיוג מדומה','Simulate call'),()=>execute('call',{contact:p.id},()=>go({space:'calls',last:p.id})),'chosen','phone');
 if(policy.quick){
  const shortcut=space==='chat'&&policy.can('projects')?'projects':'chat';
  if(shortcut!==space)bar.append(act(labels[shortcut],()=>navigate(shortcut),'plain'))
 }
 if(space==='chat'){
  const p=find(route.contact);
  if(p){
   list.append(titleRow(p.name,policy.can('dial')?call(p):null));
   list.append(caption(l('זוהי שיחת דוגמה. רק פנייה לצוות הבטא מגיעה לתיבת המנהל.','Sample chat. Only tickets to the Beta team reach the manager inbox.')));
   const posts=node('div','practicePosts');
   const messages=content.messages.filter(m=>m.contact===p.id);
   for(const [index,m] of [{text:p.text},...messages].entries()){
    const line=node('div','post '+(m.at?'mine':'received')),bubble=node('div','bubble');
    bubble.dir='auto';bubble.textContent=m.text;
    if(m.at)bubble.append(node('time','stamp',displayTime(m.at)));
    line.append(bubble);posts.append(line);
    if(m.at&&share)posts.append(act(l('הפיכה לפנייה למנהל','Turn into a ticket'),()=>share('help',m.text,p.id+'-'+index+'-'+m.at),'forward'))
   }
   list.append(posts,policy.can('send')?edit('chat-'+p.id,l('הודעה לדוגמה','Practice message'),l('שליחה מקומית','Send locally'),'send',{contact:p.id}):read());
   requestAnimationFrame(()=>{if(list.isConnected)list.scrollTop=list.scrollHeight});
   return
  }
  const entry=team();if(entry)list.append(entry);
  if(policy.quick&&policy.can('wishes'))list.append(row(labels.wishes,l('קיצור דרך','Quick access'),()=>navigate('wishes'),'agents'));
  const latest=new Map(content.messages.map(m=>[m.contact,m]));
  for(const c of contacts.sort((a,b)=>(latest.get(b.id)?.at||0)-(latest.get(a.id)?.at||0))){
   const button=btn(null,'contact',alive(()=>chat(c.id))),about=node('div','about'),meta=node('div','meta'),summary=node('div','summary');
   const last=latest.get(c.id);
   meta.append(node('strong','',c.name),node('time','',last?displayTime(last.at):''));
   summary.append(node('small','',last?.text||c.text));about.append(meta,summary);button.append(avatar(c),about);list.append(button)
  }
  list.append(caption(l('אנשים וסוכנים לדוגמה בלבד. אין שליחה לרשת.','Sample conversations only. Nothing is sent over the network.')));
  return
 }
 if(space==='projects'){
  const project=content.projects[route.project],allowed=policy.can('plan');
  if(project){
   list.append(titleRow(project.title),progressFor(project));
   for(const [i,item] of project.items.entries()){
    const b=act(item[0],()=>execute('check',{index:route.project,item:i}),item[1]?'chosen':'action',item[1]?'local':'checklist');
    b.disabled=!allowed;b.setAttribute('aria-pressed',String(!!item[1]));list.append(b)
   }
   list.append(allowed?edit('task-'+route.project,l('משימה חדשה','New task'),l('הוספה','Add'),'task',{index:route.project}):read());return
  }
  for(const [i,p] of content.projects.entries()){
   list.append(projectCard(p,i,alive(()=>go({space,project:i}))));
   const item=p.items.findIndex(t=>!t[1]);
   if(policy.quick&&allowed&&item>=0)list.append(act(p.items[item][0],()=>execute('check',{index:i,item}),'chosen','checklist'))
  }
  list.append(allowed?edit('new-project',l('שם הפרויקט','Project name'),l('יצירת פרויקט','Create project'),'project'):read());return
 }
 if(space==='wishes'){
  const allowed=policy.can('wish');
  for(const [index,w] of content.wishes.entries()){
   const change=allowed?alive(()=>execute('complete',{index})):null;
   list.append(wishRow({...w,id:'preview-'+index,group:'personal',sub:w.done?l('הושלמה','Done'):l('במעקב','Tracking')},
    {open:alive(()=>{route.detail=route.detail===index?null:index;paint(true)}),change}));
   if(route.detail===index)list.append(card(node('strong','',w.title),change?act(w.done?l('פתיחה מחדש','Reopen'):l('סיום','Complete'),change,'chosen'):read(),
    share&&ideas?act(l('שיתוף כחלום עם צוות הבטא','Share a wish with Beta'),()=>share('idea',w.title,'wish-'+index),'plain'):null))
  }
  list.append(allowed?edit('new-wish',l('מה המשאלה שלך?','What do you wish for?'),l('הוספה','Add'),'wish'):read());return
 }
 if(space==='calls'){
  const last=find(route.last);
  if(last)list.append(card(titleRow(last.name,badge(l('הסתיימה','Ended'))),caption(l('שיחה מדומה בלבד. המיקרופון לא הופעל.','Simulated call. Microphone stayed off.'))));
  const recent=content.calls.concat([{contact:'maya',at:Date.now()-120000,incoming:true}]);
  for(const item of recent){
   const p=find(item.contact);if(!p)continue;
   list.append(callRow({...item,direction:item.incoming?'incoming':'outgoing',topic:item.incoming?l('שיחה לדוגמה','Sample call'):l('חיוג מדומה','Simulated call')},p,
    {details:alive(()=>go({space,last:p.id})),chat:alive(()=>chat(p.id))}))
  }
  if(policy.can('dial'))for(const p of contacts)list.append(group(node('b','',p.name),call(p)));
  else list.append(read())
 }
}
