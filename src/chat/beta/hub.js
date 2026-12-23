function createBetaHub(){
 const l=inboxLabel,lab=window.genieLab;
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
 const api=betaProgram(random),store=betaStore(),sim=betaPlayground(api,random,store,{
  projects:[{title:l('סוף שבוע בצפון','A weekend away'),items:[[l('בחירת מסלול','Choose a route'),1],[l('רשימת ציוד','Pack a bag'),0]]}],
  wishes:[{title:l('להכין אלבום מהטיול','Make a trip album'),done:false}]
 });
 const reviewTools=betaReviewTools(api);
 const areaLabels=()=>({voice:l('קול והקלטה','Voice and audio'),messages:l('שיחות והודעות','Chats and messages'),
  beta:l('תוכנית הבטא','Beta program'),identity:l('חשבון והרשאות','Account and permissions'),delivery:l('עדכונים','Updates'),other:l('כללי','General')});
 const contacts=()=>window.genieFriends?.labContacts?.()||[];
 const wire=betaTransport(api,{store,contacts,request:(...args)=>window.genieFriends.labRequest(...args),
  changed,fail:failed,paused:()=>document.hidden||navigator.onLine===false});
 const drafts=new Map(),history=[];
 let route={},filter={},batch=[],busy=false,broken=false,expires,accountEpoch=0;
 const data=()=>sim.active?sim.data:wire.data,host=()=>api.own(data());
 const heading=()=>l('בטא','Beta'),menuTitle=()=>l('תוכנית בטא','Beta program');
 const names=()=>({idea:l('חלום','Wish'),help:l('שאלה','Question'),bug:l('תקלה','Bug'),
  new:l('התקבלה','Received'),working:l('בטיפול','In progress'),ready:l('מוכן לבדיקה','Ready to try'),
  closed:l('נפתרה','Resolved'),waiting:host()?l('מחכה לתשובה','Awaiting reply'):l('מחכה לך','Your turn'),
  invited:l('הוזמן','Invited'),active:l('פעיל','Active'),removed:l('הוסר','Removed'),left:l('עזב','Left')});
 const member=(token,s=data())=>s.members.find(p=>p.token===token);
 const person=p=>sim.active?(sim.name(p.key)||l('צוות הבטא','Beta team')):contacts().find(c=>c.key===p.key)?.name||l('חיבור','Link')+' · '+p.token.slice(0,6);
 const author=t=>!t.member||!host()?l('אני','Me'):member(t.member)?person(member(t.member)):l('חברות קודמת','Past membership');
 const ticket=(s=data())=>api.find(s,route.m,route.r);
 const stamp=at=>new Date(at).toLocaleString(stage.dir==='rtl'?'he-IL':'en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 const title=t=>Array.from(t.posts[0].text).slice(0,76).join('')+(Array.from(t.posts[0].text).length>76?'…':'');
 const delivery=t=>data().out.some(o=>o.ref===t.ref&&o.token===t.member)?l('בתור','Queued'):names()[t.state];
 const code=t=>'#'+t.ref.slice(0,6).toUpperCase();
 const short=p=>'M-'+p.token.slice(0,8).toUpperCase();
 const icon=(name)=>iconEl(name,'betaIcon');
 const act=(title,fn,cls='action',glyph)=>{
  const epoch=accountEpoch;
  const b=btn(title,'betaBtn '+cls,()=>{if(epoch===accountEpoch&&b.isConnected)fn()});if(glyph)b.prepend(icon(glyph));return b
 };
 function pack(cls,...items){
  const box=node('div','beta'+cls);box.append(...items.filter(Boolean));return box
 }
 const grid=(...items)=>pack('Grid',...items),stack=(...items)=>pack('Stack',...items);
 const group=(...items)=>pack('Group',...items),caption=text=>node('div','betaHint',text);
 const titleRow=(title,action)=>group(node('h3','betaTitle',title),action);
 const badge=(text,warm=false)=>node('span','betaTag'+(warm?' warm':''),text);
 const card=(...items)=>pack('Card',...items);
 function row(text,sub,action,glyph='bubble',trailing){
  const b=act(null,action,'row');
  const name=node('strong','',text);name.dir='auto';
  const v=stack(name,sub?caption(sub):null);b.append(icon(glyph),v,trailing||icon('next'));return b
 }
 function select(label,items,selected,change){
  const el=node('select','betaSelect');el.setAttribute('aria-label',label);
  for(const [value,name] of items)el.add(new Option(name,value));
  const epoch=accountEpoch;
  el.value=selected;el.onchange=()=>{if(epoch===accountEpoch&&el.isConnected)change(el.value)};return el
 }
 function toggle(label,on,handle){
  const b=act(label,()=>handle(!on),'toggle');b.setAttribute('role','switch');
  b.setAttribute('aria-checked',String(on));b.append(node('span','betaSwitch'));return b
 }
 function draftScope(key){return [sim.id||'real',data()?.program||'',key].join('|')}
 function input(key,placeholder,label,send){
  key=draftScope(key);
  const field=node('textarea','betaInput');field.rows=3;field.dir='auto';
  field.dataset.betaDraft=key;field.maxLength=900;field.placeholder=placeholder;field.setAttribute('aria-label',placeholder);
  const b=act(label,async()=>{
   const text=field.value.trim();if(!text||busy)return;
   b.disabled=true;
   const epoch=accountEpoch;
   if(await send(text)){
    if(epoch===accountEpoch){drafts.delete(key);paint(true)}
   }else if(field.isConnected)b.disabled=false
  },'primary','send');
  const edit=()=>{b.disabled=!field.value.trim();if(field.value)drafts.set(key,field.value);else drafts.delete(key)};
  field.value=drafts.get(key)||'';field.oninput=edit;edit();
  return stack(field,b)
 }
 // Development makes setup visible without creating a real membership.
 function development(){
  try{return window.GenieHost?.developmentUpdates?.()===true}catch{return false}
 }
 let dev=development();
 function permissions(){
  if(sim.active)return sim.access();
  const s=wire.data,options=s?.appProfile;
  const arm=options?.edition==='trial'?api.trial(s)?.arm:options?.edition;
  return genieProfileAccess({role:s?.role||'member',development:dev,grants:options,arm})
 }
 function updateDevelopment(){
  const next=development();if(next===dev)return;
  dev=next;
  if(!next){overviewCache.clear();if(sim.preview||!wire.data||!api.own(wire.data))leave()}
  position();
  if(tab==='beta')paint(true)
 }
 function canStart(){return !!wire.data&&(api.own(wire.data)||dev&&wire.data.role==='none')}
 function onDock(key,home){
  if(home&&key==='chat')return false;
  if(!Object.hasOwn(pageTitles,key))return true;
  const policy=permissions();
  if(sim.active){
   if(!busy&&policy.can(key))navigate(key);
   return true
  }
  // Account and enrollment remain reachable via the explicit inbox menu.
  return !(key==='beta'&&home)&&!policy.can(key)
 }
 function navigate(key){
  if(!sim.active||!permissions().can(key))return;
  reset();if(key!=='beta')route.space=key;
  position();paint()
 }
 const tabs=by('appDock').querySelector('.dockTabs'),calls=tabs.querySelector('[data-dock=calls]');
 const entry=btn(null,'',()=>switchDock('beta'));
 entry.dataset.dock='beta';entry.setAttribute('aria-controls','dockPage');
 const path='M9 3h10m-8 0v8L4.7 21.3A2.4 2.4 0 0 0 7 25h14a2.4 2.4 0 0 0 2.3-3.7L17 11V3M8 16q3-1.7 6 0t6 0';
 entry.innerHTML='<svg viewBox="0 0 28 28" aria-hidden="true"><path d="'+path+'"/></svg><svg class="dockFilled" viewBox="0 0 28 28" aria-hidden="true"><path d="'+path+'"/><path fill="currentColor" d="M8 16q3-1.7 6 0t6 0l4 7-2 2H6l-2-2Z"/></svg>';
 entry.append(node('span','',heading()),node('span','dockLens'));
 function position(){
  const policy=permissions(),included=policy.can('beta'),scope=route.space||'beta';
  glass.dataset.edition=policy.variant;
  if(!included){
   entry.remove();const ix=dockKeys.indexOf(entry);if(ix>=0)dockKeys.splice(ix,1)
  }else{
   // Calls is the outside anchor. The grid itself mirrors in RTL.
   if(!dockKeys.includes(entry))dockKeys.splice(dockKeys.indexOf(calls),0,entry);
   if(entry.nextElementSibling!==calls)calls.before(entry);
   entry.querySelector('span').textContent=heading();
   entry.toggleAttribute('data-unread',!!data()?.tickets.some(t=>t.unread))
  }
  tabs.classList.toggle('withBeta',included);
  tabs.style.setProperty('--scope-count',String(policy.tabs.length));
  tabs.toggleAttribute('data-scoped',policy.tabs.length!==(included?5:4));
  for(const button of dockKeys){
   const key=button.dataset.dock;
   button.hidden=!policy.can(key);
   if((sim.active?scope:tab)===key)button.setAttribute('aria-current','page');
   else button.removeAttribute('aria-current')
  }
 }
 new MutationObserver(()=>{position();paint()}).observe(stage,{attributes:true,attributeFilter:['dir']});
 const currentScroll=()=>page.querySelector('.betaPage')?.scrollTop||0;
 function reset(){
  route={};filter={state:'all',queue:'all',kind:'all',arm:'all',search:''};batch=[];history.length=0;clearTimeout(expires)
 }
 function changed(rebind=false){
  if(rebind){
   sim.close();overviewCache.clear();accountEpoch++;broken=false;drafts.clear();reset();
   if(tab==='beta')switchDock('chat')
  }
  if(sim.active)return;
  position();
  if(tab!=='beta'&&!permissions().can(tab))switchDock('chat',true);
  if(tab==='beta'){
   const edit=page.querySelector('.betaInput:focus');
   if(!edit||!data()||!api.enrolled(data())||route.page==='thread'&&ticket()?.member&&member(ticket().member)?.state!=='active')paint(true)
  }
 }
 function failed(){broken=!data();notice(l('השינוי לא נשמר. בדקו את האחסון או את החיבור.','Change not saved. Check storage or connection.'));paint()}
 function paint(keep=false){
  if(tab!=='beta')return;
  if(sim.active)position();
  const y=keep?currentScroll():0;renderDock();
  const el=page.querySelector('.betaPage');if(el)el.scrollTop=y
 }
 function go(next){
  history.push({...route,y:currentScroll()});route=next;paint()
 }
 function back(){return busy||restorePrevious()}
 function restorePrevious(){
  if(!history.length){
   if(!sim.active)return false;
   if(route.space&&route.space!=='chat'){navigate('chat');return true}
   if(!route.space){if(host())endPractice();else swap('manager');return true}
   endPractice();return true
  }
  route=history.pop();paint();
  const el=page.querySelector('.betaPage');if(el)el.scrollTop=route.y||0;
  return true
 }
 function home(){reset();paint()}
 function leave(){
  sim.close();overviewCache.clear();accountEpoch++;reset();position()
 }
 function open(){switchDock('beta',true);wire.refresh()}
 function profiles(){open();go({page:'profiles'})}
 function refresh(){wire.refresh()}
 async function mutate(fn,after){
  if(busy)return false;
  const epoch=accountEpoch;busy=true;
  try{
   const ok=sim.active?await sim.change(fn):await wire.change(fn);
   if(ok&&sim.active){position();if(!page.querySelector('.betaInput:focus'))paint(true)}
   if(ok&&epoch===accountEpoch)after?.();
   return ok&&epoch===accountEpoch
  }catch{failed();return false}finally{busy=false}
 }
 function preview(text){
  const v=api.parse(text);if(!v)return;
  return heading()+' · '+(Object.assign(Object.create(null),{
   invite:l('הזמנה אישית · תפריט ראשי ← תוכנית בטא','Invitation · Inbox menu → Beta program'),
   join:l('בקשת הצטרפות','Join request'),accepted:l('ההצטרפות אושרה','Membership confirmed'),
   ticket:l('פנייה חדשה','New ticket'),reply:l('עדכון בפנייה','Ticket reply'),
   state:l('שינוי סטטוס','Status update'),leave:l('יציאה מהתוכנית','Left program'),
   remove:l('החברות הסתיימה','Membership ended')
  })[v.k]||l('עדכון ניסוי','Trial update'))
 }
 function choosePeer(list,action,skip=()=>false){
  const peers=contacts().filter(p=>!skip(p.key));
  if(!peers.length){
   list.append(caption(l('אין חיבורים זמינים. אפשר לחבר איש קשר דרך פרטי שיחה אישית ← ג׳יני ישיר.','No eligible links. Pair in contact info → Genie Direct.')));return
  }
  for(const p of peers)list.append(row(p.name,'Genie Direct · '+p.key.slice(0,6),()=>action(p.key),'people'))
 }
 function hero(label,title,sub,button){
  const box=pack('Hero',badge(label),node('h3','',title),caption(sub),button);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 116 196');svg.setAttribute('aria-hidden','true');
  for(let i=0;i<21;i++){
   const path=document.createElementNS(svg.namespaceURI,'path');
   path.setAttribute('d',`M-2 ${5+i*4} C${90+i} 96 ${i-37} 151 ${80+i*2} 201`);svg.append(path)
  }
  box.prepend(svg);return box
 }
 function welcome(list){
  const s=data(),p=s.members[0];
  if(s.role==='none'){
   if(canStart())list.append(practiceEntry());
   list.append(hero('Genie Beta',l('בונים יחד את ג׳יני','Shape Genie together'),
    l('כבר קיבלת הזמנה? בחרו את איש הקשר ששלח אותה דרך ג׳יני ישיר.','Already invited? Choose the person who invited you via Genie Direct.'),
    act(l('למציאת הזמנה','Find an invitation'),()=>go({page:'scan'}),'primary','people')),
    row(l('פתיחת תוכנית בניהולי','Create my own program'),l('מנהל ראשי במכשיר הזה','Superadmin on this device'),()=>go({page:'create'}),'agents'),
    row(l('מעבדת ג׳יני','Genie Lab'),l('דיווחים והקלטות','Reports and recordings'),lab.open,'bubble'));return
  }
  if(s.role==='left'){
   list.append(titleRow(l('החברות הסתיימה','Membership ended')),caption(l('הפניות הקודמות זמינות לקריאה במכשיר.','Past tickets are available on this device.')));
   for(const t of sorted())list.append(ticketRow(t));
   if(!sim.active&&!s.out.length)list.append(act(l('חיפוש הזמנה חדשה','Find a new invitation'),()=>mutate(d=>{d.role='none';d.members=[];d.program='';d.experiment=null},home)));
   return
  }

  const invalid=s.role!=='scan'&&p.until<Date.now();
  const waiting=s.role==='joining';
  const label=invalid?l('תוקף ההזמנה עבר','Invitation expired'):s.role==='offered'?l('הזמנה לתוכנית','Program invitation'):waiting?l('ממתינים לאישור','Awaiting approval'):l('חיפוש הזמנה','Checking for an invitation');
  list.append(hero(label,person(p),sim.active?l('הזמנה מקומית לתרגול','Local practice invitation'):l('גישה רק לדיווחי בטא מול איש הקשר שנבחר.','Only beta reports with the selected contact.')));
  if(s.role==='offered'&&!invalid){
   if(sim.active)route.opt??=!!sim.list().find(v=>v.id===sim.id)?.arm;
   list.append(caption(sim.active?l('ההצטרפות והניסוי נשארים במכשיר.','Joining and trial data stay here.'):l('הצטרפות מקשרת את החיבור המאומת לחברות בתוכנית. הפניות והתשובות מועברות דרך ג׳יני ישיר.','Joining associates this verified link with your membership. Tickets and replies travel via Genie Direct.')),
   toggle(l('ניסוי פתיחת פנייה ומדידת השלמה','Try ticket layouts and measure completion'),!!route.opt,on=>{route.opt=on;paint()}),
   act(l('להצטרף לבטא','Join beta'),()=>mutate(d=>api.join(d,route.opt)),'primary'))
  }else if(!invalid)list.append(caption(l('שני הצדדים צריכים חיבור פעיל. אפשר לחזור לכאן מהתפריט.','Both devices need a connection. Return here from the menu.')),act(l('בדיקה חוזרת','Check again'),refresh));
  if(sim.active)return;
  list.append(act(l('ביטול','Cancel'),()=>mutate(d=>{
   if(d.role==='joining')api.leave(d,d.members[0]);
   else{d.cursors={};d.members=[];d.role='none';d.program=''}
  },home),'plain'))
 }
 function sorted(){return [...data().tickets].sort((a,b)=>b.at-a.at)}
 function ticketRow(t){
  const who=host()?author(t):l('צוות הבטא','Beta team'),last=t.posts.at(-1);
  const v=act(null,()=>showTicket(t),'ticket');
  const unread=!!t.unread;
  const mark=initial(who);
  if(unread){v.classList.add('unread');mark.append(node('i'));v.setAttribute('aria-description',l('לא נקראה','Unread'))}
  const name=node('strong','',who);name.dir='auto';
  const message=node('span','betaSnippet',last.text);message.dir='auto';
  const category=caption((t.pinned?'★ · ':'')+names()[t.type]+' · '+code(t)+(t.posts.length>1?' · '+t.posts.length+' '+l('הודעות','posts'):''));
  v.append(mark,stack(group(name,caption(stamp(t.at))),message,group(category,badge(delivery(t),unread))));return v
 }
 function showTicket(t,sent=false){
  if(t.unread&&!busy)mutate(s=>{const found=api.find(s,t.member,t.ref);if(!found||found.posts.length!==t.posts.length||found.at!==t.at)return false;found.unread=false});
  go({page:'thread',r:t.ref,m:t.member,sent})
 }
 function mine(list){
  const s=data(),items=sorted(),first=items.find(t=>t.unread)||items.find(t=>t.state!=='closed');
  if(first)list.append(hero(delivery(first)+' · '+code(first),first.posts.at(-1).text.slice(0,90),first.posts.length>1?title(first):stamp(first.at),
    act(l('לפתוח את הפנייה','View ticket'),()=>showTicket(first),'primary')));
  else list.append(hero('Genie Beta',l('מה היית רוצה לשפר?','What should we improve?'),l('לכל פנייה יש שיחה אישית עם הצוות.','Every ticket has a private thread with the team.')));
  if(sim.active)list.append(act(l('הודעה למנהל','Message manager'),()=>go({page:'new',kind:'help'}),'chosen','bubble'));
  const create=act(l('פנייה חדשה','New ticket'),()=>go({page:'new',kind:'bug'}),'primary','plus');
  list.append(api.canSubmit(s,'idea')?grid(create,act(l('יש לי חלום','My wish'),()=>go({page:'new',kind:'idea'}),'action','agents')):create,
   titleRow(l('הפניות שלי','My tickets')+' · '+items.length));
  for(const t of items.filter(t=>t!==first).slice(0,route.limit||20))list.append(ticketRow(t));
  nextPage(list,items.length-(first?1:0));
  if(!sim.active)list.append(row(l('מעבדת ג׳יני','Genie Lab'),l('הקלטות, ניעור ובחירת יעד','Recordings, shake and destination'),lab.open,'agents'))
 }
 function nextPage(list,total){
  if(total>(route.limit||20))list.append(act(l('עוד פניות','More tickets'),()=>{route.limit=(route.limit||20)+20;paint(true)}))
 }
 function newPage(list){
  const s=data(),e=api.trial(s),k=route.kind;
  const opts=pack('Tabs',...api.types.filter(type=>api.canSubmit(s,type)).map(type=>{
   const b=act(names()[type],()=>{route.kind=type;paint()},'pill');b.setAttribute('aria-pressed',String(k===type));return b
  }));
  const dest=sim.active?(host()?l('סימולציה · פנייה מקומית של המנהל','Simulation · Local manager ticket'):l('אל תיבת המנהל · בסימולציה בלבד','To the manager inbox · Simulation only')):host()?l('פנייה מקומית בתוכנית שלך','Local ticket in your program'):l('בג׳יני ישיר אל ','Via Genie Direct to ')+person(s.members[0]);
  const sample=k==='idea'?l('הלוואי ש…','I wish…'):k==='help'?l('מה רצית לדעת?','What would you like to know?'):l('מה קרה ומה ציפית שיקרה?','What happened? What did you expect?');
  if(e?.arm==='B')list.append(caption(sample));
  const draftKey=route.imported?'from-'+route.imported:'new-'+k;
  list.append(opts,caption(dest),input(draftKey,e?.arm==='B'?l('כתבו כאן','Write here'):sample,host()?l('שמירה','Save'):sim.active?l('שליחה למנהל','Send to manager'):l('שליחה','Send'),text=>{
   let t;
   return mutate(d=>{t=api.submit(d,k,text);if(e)api.measure(d,e.run,true)},()=>{route=history.pop()||{};showTicket(t,true)})
  }),caption(l('הימנעו מסיסמאות ומידע אישי. רק מה שכתבתם ייכלל בפנייה.','Leave out passwords and private details. Only your text is included in the ticket.')),
  ...(sim.active?[]:[row(l('דיווח עם הקלטה','Report with recording'),l('מסלול נפרד במעבדה · בדיקת היעד לפני שליחה','Separate Lab route · review destination before sending'),lab.recording,'agents')]));
  const epoch=accountEpoch;
  if(e&&!e.seen)requestAnimationFrame(()=>{
   if(epoch===accountEpoch&&list.isConnected&&tab==='beta'&&!document.hidden&&api.trial(data())?.run===e.run&&list.getBoundingClientRect().height>0)
    mutate(d=>api.measure(d,e.run,false))
  })
 }

 function thread(list){
  const t=ticket();if(!t)return;
  const p=member(t.member),canEdit=api.enrolled(data())&&(!t.member||api.active(data(),p));
  const dkey=t.member+'-'+t.ref;
  const change=(fn,after)=>mutate(s=>fn(s,api.find(s,t.member,t.ref)),after);
  if(sim.active&&p&&canEdit){
   const toManager=!host(),label=toManager?(t.state==='closed'?l('פתיחה כמנהל','View as manager'):l('לענות כמנהל','Reply as manager')):l('לראות בתור ','View as ')+person(p);
   const sent=route.sent?(toManager?l('התקבל בתיבת המנהל','In the manager inbox'):l('התשובה הגיעה אל ','Delivered to ')+person(p)):
    (toManager?l('שיחה עם צוות הבטא','Chat with the Beta team'):person(p));
   const receipt=pack('Receipt',stack(node('strong','',sent),caption(l('אותה פנייה · ','Same ticket · ')+code(t))),
    act(label,()=>swap(toManager?'manager':p.key),'chosen'));
   receipt.setAttribute('role','status');list.append(receipt)
  }
  list.append(group(node('b','',code(t)+' · '+names()[t.type]),badge(delivery(t))),
   host()&&p?act(person(p)+' · '+short(p),()=>go({page:'member',key:p.key}),'plain','people'):caption(stamp(t.at)));
  if(host()&&canEdit)list.append(group(
   select(l('שלב הטיפול','Ticket stage'),api.states.map(k=>[k,names()[k]]),t.state,
    value=>change((s,x)=>api.status(s,x,value))),
   act(t.pinned?l('הסרת נעיצה','Unpin'):l('נעיצה','Pin'),()=>change((s,x)=>api.pin(s,x)),t.pinned?'chosen':'quiet')));
  const log=node('details','betaLog');
  const updates=t.changes||[{at:t.posts[0].at,state:'new',side:'me'}];
  log.append(node('summary','',l('היסטוריית טיפול','Status history')+' · '+stamp(t.at)));
  for(const event of updates)log.append(group(badge(names()[event.state]),caption((event.side==='me'?author(t):l('צוות הבטא','Beta team'))+' · '+stamp(event.at))));
  list.append(log);
  if(t.posts.length>(route.limit||20))list.append(act(l('הודעות קודמות','Earlier posts'),()=>{route.limit=(route.limit||20)+20;paint()}));
  let latestBubble;
  for(const post of t.posts.slice(-(route.limit||20))){
   const mine=post.side==='me';
   const pending=data().out.some(o=>o.id===post.delivery);
   const body=node('div','betaBody',post.text);body.dir='auto';
   latestBubble=pack('Bubble'+(mine?'':' team'),node('b','',mine?author(t):l('צוות הבטא','Beta team')),body,
    caption(stamp(post.at)+(pending?' · '+l('בתור לשליחה','Queued'):'')));list.append(latestBubble)
  }
  if(route.latest||t.posts.length>3&&!route.limit&&!route.note){
   route.latest=false;
   requestAnimationFrame(()=>{if(list.isConnected&&latestBubble)list.scrollTop=Math.max(0,latestBubble.offsetTop-list.clientHeight*.36)})
  }
  if(!canEdit){list.append(caption(l('החברות הסתיימה · קריאה בלבד','Membership ended · Read only')));return}
  if(host()){
   const note=!!route.note;
   list.append(grid(act(l('תשובה אישית','Reply'),()=>{route.note=false;paint(true)},note?'plain':'chosen'),
    act(l('פנימי','Internal')+' · '+t.notes.length,()=>{route.note=true;paint(true)},note?'chosen':'plain')));
   if(note){
    list.append(caption(l('נשמר רק במכשיר המנהל. לא מועבר לבודק או לסוכן.','Saved only on this manager device. Never sent to testers or agents.')));
    for(const n of t.notes)list.append(pack('Private',node('div','betaBody',n.text),caption(stamp(n.at))));
    list.append(input('note-'+dkey,l('הערת צוות','Private note'),l('שמירה פרטית','Save privately'),txt=>change((s,x)=>api.reply(s,x,txt,true))));
    return
   }
  }
  if(t.state!=='closed')list.append(input('reply-'+dkey,l('כתבו תשובה…','Write a reply…'),host()&&!t.member?l('שמירה','Save'):l('שליחה','Send'),txt=>change((s,x)=>api.reply(s,x,txt),()=>{if(ticket()?.ref===t.ref){route.sent=true;route.latest=true}})));
  if(!host()&&t.state==='ready'&&api.canResolve(data())){
   list.append(card(titleRow(l('איך עבד התיקון?','How did the fix work?')),
    caption(l('התוצאה תעדכן את הצוות באותה פנייה.','Your result updates the team on this ticket.')),
    grid(act(l('עובד עכשיו','Fixed'),()=>change((s,x)=>api.status(s,x,'closed')),'primary'),
     act(l('עדיין קורה','Still happens'),()=>change((s,x)=>api.status(s,x,'working')),'action'))))
  }else if(api.canResolve(data()))list.append(act(t.state==='closed'?l('פתיחה מחדש','Reopen'):l('סימון כנפתר','Mark resolved'),()=>change((s,x)=>api.status(s,x,t.state==='closed'?'working':'closed')),'plain'));
  if(host()){
   const key=reviewTools.area(t);
   list.append(row(t.topic||areaLabels()[key],l('שיוך פרטי · ','Private grouping · ')+(t.area?l('בחירת מנהל','Set by manager'):l('הצעה לפי הטקסט','Suggested from text')),()=>go({page:'classify',r:t.ref,m:t.member,area:t.area||'',topic:t.topic||''}),'layer'));
   if(t.state!=='closed'&&p){
    const hint=t.type==='idea'?l('אם זה היה קיים היום, מה הדבר הראשון שהיית עושה אחרת?','If this existed today, what would you do differently first?'):
     t.type==='help'?l('באיזה שלב נתקעת, ומה רצית שיקרה משם?','Where did you get stuck, and what would you like to do next?'):
     l('מה עשית ממש לפני שזה קרה, והאם זה קורה שוב באותם צעדים?','What did you do just before this happened? Does it repeat with the same steps?');
    const key=draftScope('reply-'+dkey);
    list.append(act(l('הצעת שאלת המשך','Suggest a follow-up'),()=>{
     if(drafts.has(key)){notice(l('יש לך כבר טיוטה','You already have a draft'));return}
     drafts.set(key,hint);paint(true);page.querySelector('textarea.betaInput')?.focus()
    },'plain','agents'))
   }
  }
  if(host()&&sim.active&&p&&t.state!=='closed')delegatePanel(t,list,dkey);
  if(host()&&!sim.active)list.append(row(l('הכנת תקציר למעבדה','Prepare a Lab brief'),l('נוסח נפרד לאישור ללא שמות או תכתובות','Separate review without names or messages'),()=>go({page:'brief',r:t.ref,m:t.member}),'agents'))
 }
 function brief(list){
  const t=ticket();
  list.append(caption(l('תארו את ההתנהגות הרצויה ומבחן קבלה בלי פרטי הבודק. לפני שליחה בדקו את היעד במעבדה.','Describe expected behavior and an acceptance test without tester details. Check the Lab destination before sending.')),
   input('brief-'+t.member+t.ref,l('מה צריך לקרות? איך נבדוק?','What should happen? How do we test it?'),l('לתצוגה לפני שליחה','Review draft'),async text=>{lab.reviewDraft(text);return false}))
 }
 function query(){
  const people=new Map();
  return api.review(data(),filter,(t,p)=>{
   if(!p)return author(t);
   if(!people.has(p))people.set(p,person(p));
   return people.get(p)
  })
 }
 function filters(list){
  const s=data();
  const counts=pack('Queue');
  for(const [key,label] of [['all',l('הכול','All')],['mine',l('לטיפולי','My turn')],['unread',l('לא נקראו','Unread')],['star',l('נעוצות','Pinned')]]){
   const n=key==='all'?s.tickets.length:api.review(s,{queue:key}).length;
   const b=act(label+' '+n,()=>{filter.queue=key;route.limit=20;paint()},'pill');
   b.setAttribute('aria-pressed',String(filter.queue===key));counts.append(b)
  }
  const search=node('input','betaInput betaSearch');search.type='search';search.dir='auto';search.maxLength=90;
  search.placeholder=l('חיפוש לפי שם, הודעה או מספר פנייה','Search name, text or ticket ID');search.setAttribute('aria-label',search.placeholder);search.value=filter.search;
  const active=filter.state!=='all'||filter.kind!=='all'||filter.arm!=='all'||!!filter.member;
  const control=act(l('סינון','Filter')+(active?' •':''),()=>{route.filters=!route.filters;paint(true)},route.filters||active?'chosen':'quiet');
  control.setAttribute('aria-expanded',String(!!route.filters));
  list.append(counts,pack('Find',search,control));
  if(route.filters){
   const picker=(key,all,keys)=>select(all,[['all',all],...keys],filter[key],v=>{filter[key]=v;route.limit=20;paint(true)});
   list.append(grid(picker('state',l('כל המצבים','Any status'),api.states.map(k=>[k,names()[k]])),
    picker('kind',l('כל הסוגים','All types'),api.types.map(k=>[k,names()[k]]))));
   if(s.experiment)list.append(picker('arm',l('כל הקהלים','All audiences'),[['A',l('קבוצה A','Group A')],['B',l('קבוצה B','Group B')]]))
  }
  if(active||filter.search||filter.queue!=='all')list.append(act(l('ניקוי סינון','Clear filters'),home,'plain'));
  return search
 }
 function inbox(list){
  const s=data();
  if(!s.tickets.length&&sim.active){
   const first=sim.list().find(p=>p.state==='tester');
   list.append(hero(l('סימולציה','Simulation'),l('מוכנים לפנייה הראשונה','Ready for the first ticket'),
    l('שלחו פנייה בתור בודק וחזרו לכאן כדי לענות.','Send a ticket as a tester, then come back here to answer.'),
    first?act(l('מעבר אל ','Switch to ')+first.name,()=>swap(first.id),'primary'):addProfile()))
  }else if(!s.tickets.length){
   list.append(hero(l('מנהל ראשי','Superadmin'),l('הבטא שלך פתוחה','Your beta is ready'),l('הזמינו בודקים דרך ג׳יני ישיר או נסו פנייה משלכם.','Invite testers via Genie Direct or try a ticket of your own.'),
    act(l('הזמנת בודקים','Invite testers'),()=>go({page:'invite'}),'primary','people')));
  }else{
   const search=filters(list),rows=pack('Tickets');
   list.append(rows);
   const draw=()=>{
    const items=query(),n=new Set(items.map(t=>t.member).filter(Boolean)).size;
    const targets=api.audience(s,items);
    rows.replaceChildren(titleRow(items.length+l(' פניות · ',' tickets · ')+n+l(' מדווחים',' reporters'),targets.length?act(l('עדכון קבוצה','Update group'),()=>{batch=targets;go({page:'batch'})},'plain'):node('span')));
    for(const t of items.slice(0,route.limit||20))rows.append(ticketRow(t));
    if(!items.length)rows.append(caption(l('אין פניות מתאימות לסינון הזה.','No tickets match these filters.')),act(l('הצגת כל הפניות','Show all tickets'),home,'chosen'));
    nextPage(rows,items.length)
   };
   search.oninput=()=>{if(!search.isConnected)return;filter.search=search.value;route.limit=20;draw()};
   draw()
  }
  list.append(grid(act(l('פנייה חדשה','New ticket'),()=>go({page:'new',kind:'bug'}),'primary','plus'),
   act(l('יש לי חלום','My wish'),()=>go({page:'new',kind:'idea'}),'action','agents')),
   ...(sim.active?[]:[row(l('מעבדת ג׳יני','Genie Lab'),l('הקלטות מסך, דיווחים ואישור לסוכן','Screen recordings, reports and agent review'),lab.open,'agents')]))
 }
 function batchView(list){
  const s=data(),eligible=api.audience(s,batch.map(v=>api.find(s,v.m,v.r)).filter(Boolean));
  list.append(titleRow(l('עדכון פרטי לכל אדם','A private update per person')),
   caption(l('פנייה פתוחה אחת לאדם. פניות סגורות וחברים שעזבו לא יקבלו הודעה.','One open ticket per person. Excludes closed tickets and former members.')));
  for(const v of eligible)list.append(group(node('b','',person(member(v.m))),caption(code(api.find(s,v.m,v.r)))));
  if(!eligible.length){list.append(caption(l('אין נמענים זמינים','No eligible recipients')));return}
  list.append(input('batch-'+eligible.map(v=>v.m+v.r).join(''),l('מה חדש?','What changed?'),l('שליחה פרטית ל־','Send privately to ')+eligible.length,txt=>mutate(d=>api.dispatch(d,eligible,txt),home)))
 }
 function classify(list){
  const t=ticket();if(!t)return;
  const labels=areaLabels(),field=node('input','betaInput betaName');
  field.maxLength=55;field.dir='auto';field.value=route.topic;
  field.placeholder=l('לדוגמה, חזרה לשיחה','For example, returning to a chat');field.setAttribute('aria-label',l('סיפור משתמש','User story'));
  field.oninput=()=>{if(field.isConnected)route.topic=field.value};
  const tags=[...new Set(data().tickets.map(v=>v.topic).filter(Boolean))].slice(0,12);
  const chips=pack('Queue',...tags.map(name=>act(name,()=>{field.value=route.topic=name},'pill')));
  list.append(titleRow(l('שיוך לפנייה','Organize ticket'),badge(code(t))),caption(title(t)),
   titleRow(l('אזור באפליקציה','App area')),select(l('רכיב','Component'),[['',l('הצעה · ','Suggestion · ')+labels[reviewTools.suggest(t)]],...reviewTools.areas.map(key=>[key,labels[key]])],route.area,v=>{route.area=v}),
   titleRow(l('מה האדם ניסה לעשות?','What was the person trying to do?')),field,chips,
   caption(l('פניות עם אותו שם יופיעו יחד בנושאים. השיוך פרטי וניתן לשינוי בכל עת.','Tickets with the same label appear together under Topics. Only you see this label. You can change it anytime.')),
   act(l('שמירת שיוך','Save grouping'),()=>{
    const {area,topic}=route;
    mutate(s=>reviewTools.classify(s,api.find(s,t.member,t.ref),area,topic),restorePrevious)
   },'primary'))
 }
 function topics(list){
  const s=data(),by=route.by||'area',items=query();
  const groups=reviewTools.groups(s,items,by);
  const labels={...names(),...areaLabels(),verified:l('הבודק אישר','Tester confirmed'),returned:l('חזר אחרי תיקון','Returned after a fix')};
  const describe=g=>by==='topic'?g.title||l('טרם שויך','Unassigned'):labels[g.key];
  if(route.page==='topic'){
   const group=groups.find(g=>g.key===route.key);
   if(!group){list.append(caption(l('אין עוד פניות בקבוצה הזאת','No tickets remain in this group')),act(l('לנושאים','Topics'),back));return}
   const targets=api.audience(s,group.items);
   list.append(titleRow(describe(group),badge(group.people.size+l(' אנשים',' people'))),
    caption(group.open+l(' פתוחות · ',' open · ')+group.verified+l(' אומתו על ידי הבודקים',' verified by testers')));
   if(targets.length)list.append(act(l('עדכון פרטי לבודקים','Private updates to testers'),()=>{batch=targets;go({page:'batch'})},'chosen'));
   for(const t of group.items.slice(0,route.limit||20))list.append(ticketRow(t));
   nextPage(list,group.items.length);return
  }
  const choices=[['area',l('רכיב','Area')],['topic',l('כוונה','Goal')],['type',l('סוג','Type')],['outcome',l('תוצאה','Outcome')]];
  const people=new Set(items.filter(t=>t.member).map(t=>t.member)).size;
  list.append(titleRow(l('תמונת מצב','Overview'),badge(items.length+l(' פניות · ',' tickets · ')+people+l(' אנשים',' people'))),
   pack('Queue',...choices.map(([id,label])=>{
    const button=act(label,()=>{route.by=id;route.limit=20;paint()},'pill');button.setAttribute('aria-pressed',String(by===id));return button
   })));
  if(items.length!==s.tickets.length)list.append(act(l('סינון פעיל · הצגת כל הפניות','Filtered · Show all tickets'),()=>{reset();route.section='topics';route.by=by;paint()},'plain'));
  if(by==='area'||by==='topic')list.append(caption(by==='area'?l('הצעה לפי מילות מפתח. אפשר לשנות את השיוך בכל פנייה.','Suggested by keywords. Adjust the grouping on any ticket.'):l('קבצו פניות לפי מה שאנשים ניסו לעשות באמצעות שיוך פרטי.','Use private labels to group tickets by what people wanted to do.')));
  if(!groups.length)list.append(caption(l('כאן יופיעו נושאים עם קבלת פניות.','Topics appear as tickets arrive.')));
  const max=groups.reduce((n,g)=>Math.max(n,g.people.size),1);
  for(const g of groups.slice(0,route.limit||20)){
   const b=act(null,()=>go({page:'topic',by,key:g.key}),'topic');
   const titleNode=node('strong','',describe(g));titleNode.dir='auto';
   const bar=pack('Meter',node('i'));bar.children[0].style.setProperty('width',100*g.people.size/max+'%');
   b.append(group(titleNode,badge(g.people.size+l(' אנשים',' people'))),bar,group(
    caption(g.items.length+l(' פניות · ',' tickets · ')+g.open+l(' פתוחות',' open')),
    g.late?badge(g.late+l(' ממתינות יומיים',' pending 2d'),true):g.returned?badge(g.returned+l(' חזרו',' reopened'),true):null));
   list.append(b)
  }
  nextPage(list,groups.length)
 }
 function people(list){
  const s=data(),n=s.members.filter(p=>p.state==='active').length;
  list.append(titleRow(n+l(' פעילים',' active'),sim.active?addProfile():act(l('הזמנה','Invite'),()=>go({page:'invite'}),'primary','plus')));
  if(!s.members.length){list.append(caption(l('כאן יופיעו ההזמנות שלך והפניות של כל בודק.','Invitations and each tester’s tickets appear here.')));return}
  const index=new Map(reviewTools.groups(s,sorted(),'person').map(g=>[g.key,g]));
  const people=s.members.map(p=>({p,label:person(p),stats:index.get(p.token)}))
   .sort((a,b)=>(b.stats?.unread||0)-(a.stats?.unread||0)||(b.stats?.items[0]?.at||0)-(a.stats?.items[0]?.at||0));
  const search=node('input','betaInput betaSearch'),rows=pack('Tickets');
  search.placeholder=l('שם או מזהה חבר','Name or member ID');search.setAttribute('aria-label',search.placeholder);search.type='search';search.dir='auto';
  search.value=route.term||'';
  const draw=()=>{
   const query=search.value.toLowerCase().trim(),matches=people.filter(x=>(x.label+' '+short(x.p)).toLowerCase().includes(query));
   rows.replaceChildren();
   for(const {p,label,stats} of matches.slice(0,route.limit||20)){
    const arm=p.opt&&p.run&&p.run===s.experiment?.run?' · '+p.arm:'';
    const text=short(p)+arm+' · '+(stats?.open||0)+l(' פתוחות',' open');
    rows.append(row(label,text,()=>go({page:'member',key:p.key}),'people',
     stats?.unread?badge(stats.unread+l(' חדשות',' unread'),true):badge(p.state==='invited'&&p.until<Date.now()?l('פג תוקף','Expired'):names()[p.state])))
   }
   if(!matches.length)rows.append(caption(l('לא נמצאו אנשים','No matching people')));
   nextPage(rows,matches.length)
  };
  search.oninput=()=>{if(search.isConnected){route.term=search.value;route.limit=20;draw()}};
  list.append(search,rows);draw()
 }
 function info(list){
  const p=api.user(data(),route.key);if(!p)return;
  const all=sorted().filter(t=>t.member===p.token);
  list.append(titleRow(person(p),badge(names()[p.state])),
   sim.active?act(l('מעבר לפרופיל','Switch profile'),()=>swap(p.key),'primary'):caption(short(p)+' · Genie Direct · '+p.key.slice(0,6)),
   caption(p.opt?l('הסכמה לניסוי פעילה','Opted into trial'):l('ללא ניסוי','No trial')),
   titleRow(l('כל הפניות','All tickets')+' · '+all.length));
  for(const t of all.slice(0,route.limit||20))list.append(ticketRow(t));
  nextPage(list,all.length);
  if(['invited','active'].includes(p.state))list.append(act(p.state==='invited'?l('ביטול ההזמנה','Revoke invitation'):l('סיום חברות','End membership'),
   ()=>go({page:'leave',key:p.key}),'plain'))
 }
 function experiment(list){
  const s=data(),e=s.experiment;
  list.append(titleRow(l('איך פותחים פנייה?','Starting a ticket')),
   caption(l('A מציגה את השאלה בתוך השדה. B משאירה אותה מעליו בזמן הכתיבה. כל בודק שהסכים מקבל חלופה יציבה בניסוי.','A shows a prompt inside the field. B keeps it visible above the text. Each opted-in membership gets one stable version.')));
  if(!e){
   list.append(caption(s.members.filter(p=>p.state==='active'&&p.opt).length+l(' בודקים זמינים לניסוי',' eligible testers')),
    act(l('פתיחת ניסוי לשבוע','Start a 7-day trial'),()=>mutate(d=>api.experiment(d,'start')),'primary'));return
  }
  const expired=e.until<=Date.now(),end=e.state==='ended';
  list.append(group(badge(end?l('הסתיים','Ended'):expired?l('פג תוקף','Expired'):e.state==='paused'?l('בהשהיה','Paused'):l('פעיל','Running')),caption(stamp(e.until))));
  const stats=['A','B'].map(arm=>{
   const group=s.members.filter(p=>p.run===e.run&&p.arm===arm);
   return card(badge(arm),node('strong','betaValue',group.filter(p=>p.done).length+' / '+group.filter(p=>p.seen).length),
    caption(l('השלימו / נחשפו','Completed / seen')),caption(group.length+l(' הוקצו',' assigned')))
  });
  list.append(grid(...stats),caption(l('מדידה לחברות אחת בכל חיבור. אין להסיק מנצח ממדגם קטן. עצירה תחול בקבלת העדכון או בתום השבוע.','One count per linked membership. Small samples are inconclusive. Changes apply upon receipt or expiry.')));
  if(!end){
   if(!expired)list.append(act(e.state==='running'?l('השהיה','Pause'):l('המשך','Resume'),()=>mutate(d=>api.experiment(d,e.state==='running'?'paused':'running'))));
   list.append(act(l('סיום והחזרה לבסיס','End and restore default'),()=>mutate(d=>api.experiment(d,'ended')),'plain'))
  }else list.append(act(l('ניסוי חדש','New trial'),()=>mutate(d=>api.experiment(d,'start'))))
 }
 function settings(list){
  const s=data(),p=s.members[0];
  list.append(card(titleRow(menuTitle(),badge(host()?l('מנהל ראשי','Superadmin'):l('בודק','Tester'))),
   caption('ID · '+s.program.slice(0,8).toUpperCase()),
   caption(sim.active?l('הפניות והניסוי נשמרים בסימולציה בלבד.','Tickets and experiments stay inside the simulation.'):host()?l('תוכנית זו מנוהלת במכשיר הזה. הודעות ותגובות נשלחות רק לחיבורים שתבחרו בג׳יני ישיר.','This device manages this program. Only selected Genie Direct contacts receive tickets and replies.'):person(p)+' · '+short(p))));
  if(host()&&!sim.active)list.append(practiceEntry());
  if(host())list.append(row(l('ניהול בודקים','Manage testers'),l('הזמנות, חברות ופניות אישיות','Invitations, memberships and tickets'),()=>go({page:'people'}),'people'));
  else list.append(toggle(l('השתתפות בניסוי פניות','Ticket layout trial'),p.opt,on=>mutate(d=>api.consent(d,on))),
   caption(l('מדווח על הצגת טופס וביצוע שליחה בלבד. אפשר להפסיק בכל עת.','Measures form exposure and submission only. You can opt out anytime.')));
  if(!sim.active)list.append(row(l('הגדרות המעבדה','Lab settings'),l('ניעור, יעד, גישת תורם לשעה','Shake, destination and one-hour contributor grants'),lab.settings,'settings'));
  if(!host())list.append(act(l('יציאה מהבטא','Leave beta'),()=>go({page:'leave',key:p.key}),'plain'))
 }
 // The real identity comes exclusively from the account bound by Genie
 // Direct. A local display name and practice profiles cannot change it.
 const nicknameKey=()=>'genie.beta.nickname.v1.'+lab.betaAccount();
 const nickname=()=>localRead(nicknameKey(),'')||l('הפרופיל שלי','My profile');
 const superadmin=()=>l('מנהל ראשי','Superadmin');
 const profilesLabel=()=>l('פרופילים','Profiles');
 const practiceLabel=()=>l('סימולציה','Simulation');
 function realProfile(list){
  const s=wire.data,connected=lab.betaAccount()!=='local';
  const role=host()?superadmin():api.enrolled(s)?l('בודק בטא','Beta tester'):l('ללא חברות בבטא','Not enrolled');
  const name=node('input','betaInput betaName');
  name.dir='auto';name.maxLength=36;name.autocomplete='off';name.placeholder=l('שם תצוגה מקומי','Local display name');
  name.setAttribute('aria-label',name.placeholder);name.value=localRead(nicknameKey(),'');
  const save=act(l('שמירה','Save'),()=>{
   try{localStorage.setItem(nicknameKey(),JSON.stringify(name.value.trim()));paint();notice(l('השם נשמר במכשיר','Saved on this device'))}
   catch{failed()}
  },'chosen');
  list.append(card(group(node('h3','betaTitle',nickname()),badge(role)),
   caption(connected?'Genie Direct · '+lab.betaAccount().slice(0,8).toUpperCase():l('פרופיל מקומי במכשיר הזה','Local profile on this device')),
   pack('NameRow',name,save)));
  if(canStart())list.append(practiceEntry());
  list.append(row(l('התאמה אישית','Personalize Genie'),l('בחירת טאבים ותצוגת A/B','Choose tabs and A/B layout'),()=>go({page:'layout',form:{...s.appProfile}}),'settings'),
   row(menuTitle(),role,home,'layer'),
   row(connected?l('ניהול חיבורים','Manage connections'):l('חיבור חשבון','Connect an account'),
    l('ערוצים וחיבורים · WhatsApp וג׳יני ישיר','Channels and connections · WhatsApp and Genie Direct'),
    ()=>{switchDock('chat');window.chatFeeds.sources()},'people'));
  if(s.role==='none')list.append(row(l('פתיחת תוכנית בניהולי','Create my own program'),
   l('כולל סימולציה מקומית של פרופילים','Includes local profile simulation'),()=>go({page:'create'}),'plus'))
 }
 const editions=()=>[['A',l('A · רגילה','A · Standard')],['B',l('B · קומפקטית וקיצורים','B · Compact with shortcuts')],['',l('ברירת מחדל','Default')]];
 function areaControls(list,grants,role){
  const writer=role!=='observer'&&role!=='helper';
  const option=(k,he,en)=>toggle(l(he,en),grants[k]!==false,v=>{grants[k]=v;paint(true)});
  list.append(titleRow(l('טאבים','Tabs')),option('wishes','משאלות','Wishes'),option('projects','פרויקטים','Projects'),option('calls','שיחות טלפון','Calls'));
  if(!sim.active||!writer)return;
  list.append(titleRow(l('הרשאות בסימולציה','Simulation permissions')),option('agents','שיחות עם סוכנים','Agent chats'),option('send','שליחת הודעות','Send messages'));
  if(grants.wishes!==false)list.append(option('wish','עריכת משאלות','Edit wishes'));
  if(grants.projects!==false)list.append(option('plan','עריכת פרויקטים','Edit projects'));
  if(grants.calls!==false)list.append(option('dial','חיוג מדומה','Simulate calls'))
 }
 function layoutSettings(list){
  const form=route.form,opts=editions();
  if(data().role==='tester')opts.push(['trial',l('לפי ניסוי הבטא שלי','Follow my Beta trial')]);
  list.append(titleRow(l('מראה ג׳יני','Genie layout')),
   select(l('תצוגה','Layout'),opts,form.edition||'',v=>{form.edition=v}),
   caption(l('תצוגה B מצופפת שורות ומוסיפה קיצורים. בחירת טאבים חלה רק על פרופיל זה במכשיר.','B uses compact rows and quick actions. Tab choices apply to this profile on this phone.')));
  areaControls(list,form);
  list.append(act(l('שמירה','Save'),()=>mutate(s=>{s.appProfile={...form}},restorePrevious),'primary'))
 }
 async function practiceAction(op,values,after){
  if(!sim.active||busy)return false;
  const epoch=accountEpoch;busy=true;
  try{
   const ok=await sim.perform(sim.id,op,values);
   if(ok&&epoch===accountEpoch){if(after)after();else paint(true);return true}
  }catch{if(epoch===accountEpoch)failed()}
  finally{busy=false}
  return false
 }
 // A portal, not a combined store. An exit never copies practice posts into Direct.
 const sandbox={role:'owner',program:'development-preview'};
 let overviewCache=new Map();
 function practiceEntry(){
  const holder=pack('Portals');
  const primary=api.own(wire.data)?wire.data:sandbox;
  const versions=dev&&primary!==sandbox?[primary,sandbox]:[primary];
  for(const program of versions){
   const panel=pack('Portal');
   const secondary=program!==primary,epoch=accountEpoch;
   const key=JSON.stringify([epoch,lab.betaAccount(),program.program]);
   const openAs=target=>()=>startPractice(program,target);
   const pick=()=>act(l('פרופילים','Profiles'),openAs('cast'),'quiet','people');
   if(!secondary)panel.append(row(l('סימולציית פרופילים','Simulate profiles'),
    l('לנסות שליחה ומענה בטלפון הזה','Try both sides on this phone'),openAs('cast'),'people'));
   else panel.hidden=true;
   holder.append(panel);
   if(!overviewCache.has(key))overviewCache.set(key,sim.overview(lab.betaAccount(),program));
   overviewCache.get(key).then(summary=>{
    if(!panel.isConnected||accountEpoch!==epoch||!canStart()||sim.active||!summary)return;
    const {latest:t,local,unread,total}=summary;
    if(secondary&&!total&&!local)return;
    panel.hidden=false;
    const inbox=act(l('תיבת המנהל','Manager inbox')+(unread?' · '+unread:''),openAs('inbox'),'quiet','bubble');
    panel.replaceChildren(group(badge(secondary?l('סימולציה קודמת','Earlier simulation'):l('סימולציה','Simulation')),
     caption(l('במכשיר הזה בלבד','Only on this phone'))));
    if(t){
     const name=node('strong','',t.name);name.dir='auto';
     const preview=node('div','betaSnippet',t.preview);preview.dir='auto';
     const open=act(null,openAs({...t,id:'manager'}),'latest');
     const state=t.verified?l('הבודק אישר','Tester confirmed'):t.reopened&&t.state==='working'?l('חזר לטיפול','Returned for review'):
      t.state==='ready'||t.state==='closed'?names()[t.state]:t.team?l('תשובת המנהל','Manager reply'):l('פנייה למנהל','Sent to manager');
     open.append(initial(t.name),stack(group(name,caption(displayTime(t.at))),preview,
      caption(state+' · #'+t.r.slice(0,6).toUpperCase())));
     panel.append(open);
     if(t.waiting&&t.state==='ready')panel.append(act(l('לבדוק את התיקון בתור ','Test the fix as ')+t.name,openAs(t),'primary'));
     else if(t.waiting&&t.team)panel.append(act(l('לראות את התשובה בתור ','Read reply as ')+t.name,openAs(t),'primary'));
     else panel.append(act(t.state==='closed'||t.team||!t.active?l('פתיחה כמנהל','View as manager'):l('לענות כמנהל','Reply as manager'),openAs({...t,id:'manager'}),'primary'));
    }
    if(local){
     panel.append(row(l('צ׳אט לדוגמה של ','Practice chat · ')+local.name,
      l('נשמר בפרופיל בלבד · פתיחה ושיתוף כפנייה','Saved to this profile · Open to share as a ticket'),openAs(local),'bubble'))
    }
    if(!t&&!local)panel.append(caption(l('בחרו בודק, שלחו פנייה וענו כמנהל.','Pick a tester, send a ticket and reply as manager.')));
    panel.append(grid(inbox,pick()))
   }).catch(()=>{overviewCache.delete(key);if(panel.isConnected&&!secondary)panel.append(caption(l('התצוגה המקדימה אינה זמינה','Preview unavailable')))})
  }
  return holder
 }
 function initial(text){
  const mark=node('span','betaAvatar',Array.from(text.trim())[0]||'•');
  mark.setAttribute('aria-hidden','true');return mark
 }
 async function startPractice(program,target){
  if(!canStart()||busy||sim.active||!(program===sandbox?dev:program.program===wire.data.program))return;
  const epoch=accountEpoch;busy=true;
  try{
   if(!await sim.start(lab.betaAccount(),program,[l('מאיה','Maya'),l('נועם','Noam')])||epoch!==accountEpoch)return;
   if(program===sandbox&&!dev){sim.close();return}
   accountEpoch++;overviewCache.clear();reset();
   if(target==='cast')route.page='cast';
   else if(target?.id&&target.id!=='manager'&&sim.list().some(p=>p.id===target.id))sim.select(target.id);
   if(target?.contact){
    route.space='chat';
    if(sim.workspace().messages.some(m=>m.contact===target.contact)){history.push({...route});route.contact=target.contact}
   }
   position();
   const t=target?.r&&api.find(data(),target.m,target.r);
   if(t){busy=false;showTicket(t);return}
   paint()
  }catch{if(epoch===accountEpoch)failed()}finally{busy=false}
 }
 function swap(id,keep=true){
  if(!sim.active||busy)return;
  const original=keep&&route.page==='thread'?ticket():null;
  const space=route.space;
  sim.select(id);accountEpoch++;reset();
  const policy=permissions();
  if(id!=='manager'&&space&&policy.can(space))route.space=space;
  else if(!policy.can('beta'))route.space='chat';
  position();
  const t=original&&api.find(data(),original.member,original.ref);
  if(t&&api.enrolled(data()))showTicket(t);
  else paint()
 }
 function endPractice(){
  if(!busy){leave();paint()}
 }
 function addProfile(){
  return act(l('פרופיל חדש','New profile'),()=>editProfile(),'primary','plus')
 }
 function simulationStrip(list){
  const manager=host(),p=sim.list().find(p=>p.id===sim.id);
  const title=manager?superadmin():p.name;
  const arm=permissions().variant;
  const name=node('b','',title);name.dir='auto';
  const picker=act(null,()=>route.page==='cast'?(history.length?back():home()):go({page:'cast',space:route.space}),'identity','people');
  picker.setAttribute('aria-label',profilesLabel()+' · '+title);
  picker.append(stack(node('small','',practiceLabel()+(arm?' · '+arm:'')),name));
  const peer=manager&&route.page==='thread'?member(ticket()?.member):null;
  const quick=manager?peer&&act(l('לתיבה','Inbox'),()=>navigate('beta'),'switchRole'):
   act(l('לתיבת המנהל','Manager inbox'),()=>swap('manager',false),'switchRole');
  list.append(pack('Switchbar',picker,quick,act(l('יציאה','Exit'),endPractice,'plain')))
 }
 const observerLabel=()=>l('צפייה בלבד','View only');
 function cast(list){
  list.append(titleRow(profilesLabel(),host()?addProfile():null),
   caption(l('עברו בין פרופילים בכל הטאבים. ההודעות והשיחות נשארות במכשיר. יציאה מחזירה לפרופיל האמיתי.','Switch profiles across every tab. Messages and calls stay on this phone. Exit returns to your real profile.')),
   row(superadmin(),l('מענה, סטטוסים וניהול הניסוי','Replies, status and trial management'),()=>swap('manager'),'settings',
    host()?badge(l('פעיל','Active')):null));
  for(const p of sim.list()){
   const read=p.role==='observer';
   const arm=p.arm?' · '+p.arm:'';
   const type=read?observerLabel():p.role==='helper'?helperLabel():p.role==='member'?l('משתמש רגיל','Standard user'):p.state==='offered'?l('הזמנה','Invited'):p.state==='left'?l('החברות הסתיימה','Inactive'):l('בודק בטא','Beta tester');
   const b=row(p.name,type+arm+(p.unread?' · '+p.unread+l(' חדשות',' new'):''),()=>swap(p.id),'people',
    p.id===sim.id?badge(l('פעיל','Active')):null);
   list.append(pack('Person',b,host()&&p.state!=='left'&&act(l('עריכה','Edit'),()=>editProfile(p),'plain')))
  }
  if(!host())list.append(caption(l('ליצירת פרופיל נוסף עברו למנהל.','Switch to manager to create another profile.')))
 }
 function editProfile(p,forTicket=false){
  go({page:'edit',forTicket,space:route.space,id:p?.id,form:{role:forTicket?'helper':p?.role||'tester',name:p?.name||'',arm:p?.arm??'A',
   grants:{...p?.grants},ideas:p?.permissions?.ideas??true,resolve:p?.permissions?.resolve??true,invitation:false}})
 }
 function editor(list){
  const f=route.form,old=route.id;
  const field=node('input','betaInput betaName');field.maxLength=36;field.dir='auto';field.autocomplete='off';
  field.placeholder=l('שם הפרופיל','Profile name');field.value=f.name;field.setAttribute('aria-label',field.placeholder);
  const prop=(k,v)=>{f[k]=v;paint(true)};
  const roles=[['tester',l('בודק בטא','Beta tester')],['observer',observerLabel()],['helper',helperLabel()],['member',l('משתמש רגיל','Standard user')]];
  list.append(titleRow(old?l('עריכת פרופיל','Edit profile'):l('פרופיל חדש','New profile')),field,
   old||route.forTicket?badge(roles.find(r=>r[0]===f.role)[1]):select(l('תפקיד','Role'),roles,f.role,v=>prop('role',v)));
  list.append(titleRow(l('תצוגה ופעולות','Layout and actions')),
   select(l('קבוצה','Cohort'),editions(),f.arm,v=>prop('arm',v)));
  areaControls(list,f.grants,f.role);
  if(f.role==='tester'){
   list.append(titleRow(menuTitle()),
    toggle(l('שליחת חלומות','Submit wishes'),f.ideas,v=>prop('ideas',v)),
    toggle(l('סגירה ופתיחה מחדש','Resolve and reopen'),f.resolve,v=>prop('resolve',v)));
   if(!old)list.append(toggle(l('התחלה מקבלת הזמנה','Start with an invitation'),f.invitation,v=>prop('invitation',v)))
  }else list.append(caption(f.role==='helper'?
   l('רק פניות שהמנהל הקצה לשעה. אפשר להציע תשובה, והמנהל מחליט אם לשלוח.','Only tickets assigned for one hour. Suggest a reply for the manager to review.'):f.role==='observer'?
   l('קריאה בלבד. בבטא ניתן לראות ספירות בלבד.','Read only. Only totals are visible in Beta.'):
   l('משתמש רגיל אינו חבר בבטא.','A standard user has no Beta tab.')));
  const issue=caption(l('כבר יש פרופיל בשם הזה','This name is already in use'));
  const save=act(route.forTicket?l('יצירה וחזרה לפנייה','Create and return to ticket'):old?l('שמירה','Save'):l('יצירה ומעבר לפרופיל','Create and switch'),async()=>{
   if(busy)return;
   busy=true;let id;
   const epoch=accountEpoch;
   try{id=await sim.save({...f},old)}
   catch{if(epoch===accountEpoch)failed()}
   finally{busy=false}
   if(id&&epoch===accountEpoch){
    if(route.forTicket&&history.length)history[history.length-1].showHelpers=true;
    if(old||route.forTicket)back();else swap(id)
   }
  },'primary');
  field.oninput=()=>{
   f.name=field.value;
   issue.hidden=!sim.list().some(p=>p.id!==old&&p.name.toLowerCase()===f.name.trim().toLowerCase());
   save.disabled=!f.name.trim()||!issue.hidden
  };
  field.oninput();list.append(issue,save)
 }
 const helperLabel=()=>l('שיתוף פעולה','Collaborator');
 async function localReview(fn,after){
  if(!sim.active||busy)return false;
  const epoch=accountEpoch;busy=true;
  try{
   const ok=await fn();
   if(!ok||epoch!==accountEpoch)return false;
   after?.();paint(true);return true
  }catch{if(epoch===accountEpoch){paint(true);notice(l('הפעולה לא נשמרה. בדקו את ההרשאה ואת האחסון.','Not saved. Check access and storage.'))}return false}
  finally{busy=false}
 }
 function expireView(until){
  clearTimeout(expires);
  expires=setTimeout(()=>{if(sim.active&&tab==='beta')paint(true)},Math.max(10,until-Date.now()+10))
 }
 function delegatePanel(t,list,dkey){
  const grant=t.delegation?.until>Date.now()?t.delegation:null;
  if(grant){
   const person=sim.name(grant.id);
   expireView(grant.until);
   const box=card(titleRow(person,badge(helperLabel())),caption(l('גישה עד ','Access until ')+displayTime(grant.until)));
   if(grant.proposal){
    box.append(caption(l('הצעה פרטית · ממתינה לאישור שלך','Private suggestion · Awaiting your review')),
     node('div','betaBody',grant.proposal),act(l('עריכה לפני מענה','Edit before replying'),()=>{
      const key=draftScope('reply-'+dkey);
      if(drafts.has(key)){notice(l('יש לך כבר טיוטה','You already have a draft'));return}
      drafts.set(key,grant.proposal);paint(true);page.querySelector('textarea.betaInput')?.focus()
     },'chosen'))
   }
   box.append(grid(act(l('מעבר לפרופיל','View as collaborator'),()=>swap(grant.id)),
    act(l('ביטול הגישה','Revoke access'),()=>localReview(()=>sim.assign(t.member,t.ref,null)),'plain')));
   list.append(box);return
  }
  const options=node('details','betaLog');
  options.append(node('summary','',l('קבלת עזרה בשיחה הזאת','Ask for help on this ticket')),
   caption(l('סימולציה · שיתוף ההודעות הקיימות לשעה, בלי הערות פנימיות או הודעות עתידיות. רק המנהל יכול לשלוח תשובה לבודק.','Simulation · Share current posts for one hour. Excludes internal notes and future messages. Only the manager can reply to the tester.')));
  const helpers=sim.list().filter(p=>p.role==='helper');
  for(const p of helpers)options.append(act(l('הקצאה לשעה · ','Assign for 1 h · ')+p.name,()=>localReview(()=>sim.assign(t.member,t.ref,p.id)),'chosen'));
  if(!helpers.length)options.append(act(l('יצירת פרופיל לשיתוף פעולה','Create collaborator'),()=>editProfile(null,true),'chosen','plus'));
  options.open=!!route.showHelpers;options.ontoggle=()=>{if(options.isConnected)route.showHelpers=options.open};
  list.append(options)
 }
 function helperQueue(list){
  const items=data().tickets;
  list.append(titleRow(l('הוקצו לי','Assigned to me'),badge(helperLabel())));
  if(!items.length){list.append(caption(l('אין כרגע פנייה שהוקצתה לך. ההרשאה לכל פנייה מסתיימת אחרי שעה.','No assignments right now. Each grant ends after an hour.')));return}
  expireView(items.reduce((n,t)=>Math.min(n,t.until),Infinity));
  const t=items.find(x=>x.grant===route.grant);
  if(!t){
   for(const item of items.slice(0,route.limit||20))list.append(row(item.posts[0].text.slice(0,72),
    names()[item.type]+' · '+displayTime(item.until),()=>go({page:'suggest',grant:item.grant}),'bubble',
    item.proposal?badge(l('הוצע מענה','Suggested')):null));
   nextPage(list,items.length);return
  }
  for(const post of t.posts.slice(-20))list.append(pack('Bubble'+(post.side==='me'?'':' team'),node('b','',post.side==='me'?l('בודק','Tester'):l('צוות הבטא','Beta team')),node('div','betaBody',post.text)));
  if(t.proposal)list.append(card(badge(l('ממתין למנהל','Awaiting manager')),node('div','betaBody',t.proposal),
   act(l('בדיקת ההצעה כמנהל','Review as manager'),()=>{
    if(busy||t.until<=Date.now())return;
    swap('manager',false);
    const target=data().tickets.find(x=>x.delegation?.grant===t.grant);
    if(target)showTicket(target)
   },'chosen')));
  list.append(input('proposal-'+t.grant,l('הצעה פרטית למנהל','Private suggestion for manager'),l('העברה למנהל','Send to manager'),txt=>localReview(()=>sim.propose(t.grant,txt))))
 }
 function observeOnly(list){
  const items=data().tickets;
  list.append(titleRow(l('פעילות בתוכנית','Program activity'),badge(observerLabel())),
   grid(card(node('strong','betaValue',String(items.length)),caption(l('כל הפניות','All tickets'))),
    card(node('strong','betaValue',String(items.filter(t=>t.state!=='closed').length)),caption(l('פתוחות','Open')))));
  for(const type of api.types)list.append(group(node('b','',names()[type]),badge(String(items.filter(t=>t.type===type).length))))
 }
 function fromWorkspace(kind,text,source){
  if(!sim.active||busy||!api.canSubmit(data(),kind))return;
  const key=draftScope('from-'+source);
  if(!drafts.has(key))drafts.set(key,text);
  go({page:'new',kind,imported:source})
 }
 function workspaceTeam(){
  if(!api.enrolled(data()))return null;
  const items=sorted(),recent=items.find(t=>t.unread)||items[0];
  const count=items.filter(t=>t.unread).length;
  const heading=host()?l('תיבת המנהל','Manager inbox'):l('צוות הבטא','Beta team');
  const open=row(heading,recent?recent.posts.at(-1).text.slice(0,84):l('פניות ותשובות · סימולציה','Feedback and replies · Simulation'),
   ()=>go({}),'bubble',count?badge(String(count),true):null);
  if(host())return open;
  return pack('Team',open,act(l('הודעה למנהל','Message manager'),()=>go({page:'new',kind:'help'}),'chosen','send'))
 }
 function render(){
  clearTimeout(expires);
  const s=data();
  if(sim.active&&route.space&&!['cast','edit'].includes(route.page)){
   if(s.experiment?.until>Date.now())expires=setTimeout(()=>paint(true),s.experiment.until-Date.now()+20);
   return geniePracticeScreen({l,policy:permissions(),space:route.space,route,
    content:sim.workspace(),simulationStrip,navigate,go,act,stack,card,grid,group,badge,caption,input,row,titleRow,paint,
    execute:practiceAction,team:workspaceTeam,share:!host()&&api.enrolled(s)?fromWorkspace:null,ideas:api.canSubmit(s,'idea')});
  }
  const bar=pageTitle(route.page==='profiles'?l('הפרופיל שלי','My profile'):menuTitle()),list=pageList();
  list.classList.add('betaPage');list.dir=stage.dir;
  if(!s){list.append(caption(broken?l('האחסון אינו זמין','Storage unavailable'):l('טוען…','Loading…')));return}
  if(sim.active){
   simulationStrip(list);
   if(route.page==='cast')return cast(list);
   if(s.role==='observer')return observeOnly(list);
   if(s.role==='helper')return helperQueue(list);
   if(route.page==='edit'&&host())return editor(list)
  }else if(route.page==='profiles')return realProfile(list);
  else if(route.page==='layout')return layoutSettings(list);
  if(api.enrolled(s)){
   if(permissions().quick&&!route.page&&api.canSubmit(s,'bug')){
    const quick=act(null,()=>go({page:'new',kind:'bug'}),'chosen','plus');
    quick.setAttribute('aria-label',l('פנייה חדשה','New ticket'));bar.append(quick)
   }
   bar.append(act(host()?l('ניהול','Settings'):l('העדפות','Profile'),()=>go({page:'settings'}),'plain','settings'));
   if(host()&&!route.page){
    const tabs=pack('Tabs');
    for(const [key,text] of [['inbox',l('פניות','Tickets')],['topics',l('נושאים','Topics')],['people',l('אנשים','People')],['experiment',l('ניסויים','Trials')]]){
     const b=act(text,()=>{route.section=key;route.limit=20;paint()},'pill');b.setAttribute('aria-pressed',String((route.section||'inbox')===key));tabs.append(b)
    }
    list.append(tabs);
    if(!sim.active&&(route.section||'inbox')==='inbox')list.append(practiceEntry())
   }
  }
  if(s.out.length)list.append(group(caption(s.out.length+l(' בהמתנה לג׳יני ישיר',' pending via Genie Direct')),act(l('ניסיון חוזר','Retry'),refresh,'plain')));
  if(route.page==='scan'&&s.role==='none'){
   list.append(titleRow(l('מי הזמין אותך?','Who invited you?')));
   choosePeer(list,key=>mutate(d=>api.scan(d,key),()=>{home();refresh()}));return
  }
  if(route.page==='create'&&s.role==='none'){
   if(lab.betaAccount()==='local')list.append(caption(l('כרגע אין חשבון מחובר. התוכנית המקומית תישאר נפרדת מחיבור עתידי. להזמנות, התחברו לג׳יני ישיר לפני פתיחת התוכנית.','No linked account. Local programs stay separate. Link Genie Direct before creating a program to invite others.')));
   list.append(hero(l('מנהל ראשי','Superadmin'),l('תוכנית עצמאית','Independent program'),
    l('הניהול וההיסטוריה נשמרים במכשיר הזה בחשבון הנוכחי. אין הרשאה לתוכניות של אחרים.','Management and history stay on this device under this account. Other programs remain private.')),
    act(l('פתיחת התוכנית שלי','Create my program'),()=>mutate(api.host,home),'primary'));return
  }
  if(s.role==='left'&&route.page==='thread')return thread(list);
  if(!api.enrolled(s))return welcome(list);
  if(s.experiment?.until>Date.now())expires=setTimeout(()=>{position();paint(true)},s.experiment.until-Date.now()+20);
  if(route.page==='thread')return thread(list);
  if(route.page==='new')return newPage(list);
  if(route.page==='settings')return settings(list);
  if(route.page==='leave'){
   const p=api.user(s,route.key);if(!p)return;
   list.append(titleRow(person(p)),caption(l('הודעות ממתינות לחיבור הזה יבוטלו. ההיסטוריה תישאר כאן והגישה לניסוי תסתיים.','Pending messages for this link will be cancelled. History remains available. Trial access ends.')),
    act(host()?l('סיום חברות','End membership'):l('יציאה מהתוכנית','Leave program'),()=>mutate(d=>api.leave(d,api.user(d,p.key)),home),'primary'),
    act(l('ביטול','Cancel'),back,'plain'));return
  }
  if(!host())return mine(list);
  if(route.page==='invite'&&!sim.active){
   list.append(titleRow(l('הזמנת בודקים','Invite testers')),caption(l('בחירה שולחת הזמנה אישית בג׳יני ישיר לשבוע. הבודק מאשר בתפריט ← תוכנית בטא.','Selecting a contact sends a seven-day invitation via Genie Direct. They accept in Menu → Beta program.')));
   choosePeer(list,key=>mutate(d=>api.invite(d,key),()=>{reset();route.section='people';paint()}),key=>{
    const p=api.user(s,key);return p&&(p.state==='active'||p.state==='invited'&&p.until>Date.now())
   });return
  }
  if(route.page==='brief'&&!sim.active)return brief(list);
  if(route.page==='batch')return batchView(list);
  if(route.page==='classify')return classify(list);
  if(route.page==='topic'||route.section==='topics')return topics(list);
  if(route.page==='member')return info(list);
  if(route.page==='people'||route.section==='people')return people(list);
  if(route.section==='experiment')return experiment(list);
  inbox(list)
 }
 reset();
 wire.account(lab.betaAccount());
 window.addEventListener('online',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateDevelopment();position();refresh();if(tab==='beta')paint(true)}});
 return {render,reset,leave,back,open,profiles,onDock,updateDevelopment,can:key=>permissions().can(key),refresh,account:wire.account,preview,
  filmRole:()=>!sim.active&&wire.data&&api.enrolled(wire.data)?wire.data.role:null,
  validEnvelope:text=>!!api.parse(text)}
}
