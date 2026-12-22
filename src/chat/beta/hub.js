function createBetaHub(){
 const l=inboxLabel,lab=window.genieLab;
 const api=betaProgram(()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''));
 const contacts=()=>window.genieFriends?.labContacts?.()||[];
 const wire=betaTransport(api,{store:betaStore(),contacts,request:(...args)=>window.genieFriends.labRequest(...args),
  changed,fail:failed,paused:()=>document.hidden||navigator.onLine===false});
 const drafts=new Map(),history=[];
 let route={},filter={},batch=[],busy=false,broken=false,expires,accountEpoch=0;
 const host=()=>api.own(wire.data),data=()=>wire.data;
 const heading=()=>l('בטא','Beta'),menuTitle=()=>l('תוכנית בטא','Beta program');
 const names=()=>({idea:l('חלום','Wish'),help:l('שאלה','Question'),bug:l('תקלה','Bug'),
  new:l('התקבלה','Received'),working:l('בטיפול','In progress'),ready:l('מוכן לבדיקה','Ready to try'),
  closed:l('נפתרה','Resolved'),waiting:host()?l('מחכה לתשובה','Awaiting reply'):l('מחכה לך','Your turn'),
  invited:l('הוזמן','Invited'),active:l('פעיל','Active'),removed:l('הוסר','Removed'),left:l('עזב','Left')});
 const member=(token,s=data())=>s.members.find(p=>p.token===token);
 const person=p=>contacts().find(c=>c.key===p.key)?.name||l('חיבור','Link')+' · '+p.token.slice(0,6);
 const author=t=>!t.member||!host()?l('אני','Me'):member(t.member)?person(member(t.member)):l('חברות קודמת','Past membership');
 const ticket=(s=data())=>api.find(s,route.m,route.r);
 const stamp=at=>new Date(at).toLocaleString(stage.dir==='rtl'?'he-IL':'en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
 const title=t=>Array.from(t.posts[0].text).slice(0,76).join('')+(Array.from(t.posts[0].text).length>76?'…':'');
 const delivery=t=>data().out.some(o=>o.ref===t.ref&&o.token===t.member)?l('בתור','Queued'):names()[t.state];
 const code=t=>'#'+t.ref.slice(0,6).toUpperCase();
 const short=p=>'M-'+p.token.slice(0,8).toUpperCase();
 const icon=(name)=>iconEl(name,'betaIcon');
 const act=(title,fn,cls='action',glyph)=>{
  const b=btn(title,'betaBtn '+cls,fn);if(glyph)b.prepend(icon(glyph));return b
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
  el.value=selected;el.onchange=()=>change(el.value);return el
 }
 function toggle(label,on,handle){
  const b=act(label,()=>handle(!on),'toggle');b.setAttribute('role','switch');
  b.setAttribute('aria-checked',String(on));b.append(node('span','betaSwitch'));return b
 }
 function input(key,placeholder,label,send){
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
 // The dock only contains the destination for an enrolled account. Setup
 // and invitations are always available from the inbox menu.
 const tabs=by('appDock').querySelector('.dockTabs'),calls=tabs.querySelector('[data-dock=calls]');
 const entry=btn(null,'',()=>switchDock('beta'));
 entry.dataset.dock='beta';entry.setAttribute('aria-controls','dockPage');
 const path='M9 3h10m-8 0v8L4.7 21.3A2.4 2.4 0 0 0 7 25h14a2.4 2.4 0 0 0 2.3-3.7L17 11V3M8 16q3-1.7 6 0t6 0';
 entry.innerHTML='<svg viewBox="0 0 28 28" aria-hidden="true"><path d="'+path+'"/></svg><svg class="dockFilled" viewBox="0 0 28 28" aria-hidden="true"><path d="'+path+'"/><path fill="currentColor" d="M8 16q3-1.7 6 0t6 0l4 7-2 2H6l-2-2Z"/></svg>';
 entry.append(node('span','',heading()),node('span','dockLens'));
 function position(){
  if(!data()||!api.enrolled(data())){
   entry.remove();const ix=dockKeys.indexOf(entry);if(ix>=0)dockKeys.splice(ix,1);
   tabs.classList.remove('withBeta');return
  }
  if(!dockKeys.includes(entry))dockKeys.push(entry);
  if(stage.dir==='ltr'){if(entry.nextSibling!==calls)calls.before(entry)}
  else if(tabs.lastElementChild!==entry)tabs.append(entry);
  tabs.classList.add('withBeta');entry.querySelector('span').textContent=heading();
  entry.toggleAttribute('data-unread',data().tickets.some(t=>t.unread));
  if(tab==='beta')entry.setAttribute('aria-current','page');else entry.removeAttribute('aria-current')
 }
 new MutationObserver(()=>{position();paint()}).observe(stage,{attributes:true,attributeFilter:['dir']});
 const currentScroll=()=>page.querySelector('.betaPage')?.scrollTop||0;
 function reset(){
  route={};filter={state:'open',kind:'all',arm:'all'};batch=[];history.length=0;clearTimeout(expires)
 }
 function changed(rebind=false){
  if(rebind){
   accountEpoch++;broken=false;drafts.clear();reset();
   if(tab==='beta')switchDock('chat')
  }
  position();
  if(tab==='beta'){
   const edit=page.querySelector('.betaInput:focus');
   if(!edit||!data()||!api.enrolled(data())||route.page==='thread'&&ticket()?.member&&member(ticket().member)?.state!=='active')paint(true)
  }
 }
 function failed(){broken=!data();notice(l('השינוי לא נשמר. בדקו את האחסון או את החיבור.','Change not saved. Check storage or connection.'));paint()}
 function paint(keep=false){
  if(tab!=='beta')return;
  const y=keep?currentScroll():0;renderDock();
  const el=page.querySelector('.betaPage');if(el)el.scrollTop=y
 }
 function go(next){
  history.push({...route,y:currentScroll()});route=next;paint()
 }
 function back(){
  if(!history.length)return false;
  route=history.pop();paint();
  const el=page.querySelector('.betaPage');if(el)el.scrollTop=route.y||0;
  return true
 }
 function home(){reset();paint()}
 function open(){reset();switchDock('beta',true);wire.refresh()}
 function refresh(){wire.refresh()}
 async function mutate(fn,after){
  if(busy)return false;
  const epoch=accountEpoch;busy=true;
  try{
   const ok=await wire.change(fn);
   if(ok&&epoch===accountEpoch)after?.();
   return ok&&epoch===accountEpoch
  }finally{busy=false}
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
   list.append(hero('Genie Beta',l('בונים יחד את ג׳יני','Shape Genie together'),
    l('כבר קיבלת הזמנה? בחרו את איש הקשר ששלח אותה דרך ג׳יני ישיר.','Already invited? Choose the person who invited you via Genie Direct.'),
    act(l('למציאת הזמנה','Find an invitation'),()=>go({page:'scan'}),'primary','people')),
    row(l('פתיחת תוכנית בניהולי','Create my own program'),l('מנהל ראשי במכשיר הזה','Superadmin on this device'),()=>go({page:'create'}),'agents'),
    row(l('מעבדת ג׳יני','Genie Lab'),l('דיווחים והקלטות','Reports and recordings'),lab.open,'bubble'));return
  }
  if(s.role==='left'){
   list.append(titleRow(l('החברות הסתיימה','Membership ended')),caption(l('הפניות הקודמות זמינות לקריאה במכשיר.','Past tickets are available on this device.')));
   for(const t of sorted())list.append(ticketRow(t));
   if(!s.out.length)list.append(act(l('חיפוש הזמנה חדשה','Find a new invitation'),()=>mutate(d=>{d.role='none';d.members=[];d.program='';d.experiment=null},home)));
   return
  }
  const invalid=s.role!=='scan'&&p.until<Date.now();
  const waiting=s.role==='joining';
  const label=invalid?l('תוקף ההזמנה עבר','Invitation expired'):s.role==='offered'?l('הזמנה לתוכנית','Program invitation'):waiting?l('ממתינים לאישור','Awaiting approval'):l('חיפוש הזמנה','Checking for an invitation');
  list.append(hero(label,person(p),l('גישה רק לדיווחי בטא מול איש הקשר שנבחר.','Only beta reports with the selected contact.')));
  if(s.role==='offered'&&!invalid){
   list.append(caption(l('הצטרפות מקשרת את החיבור המאומת לחברות בתוכנית. הפניות והתשובות מועברות דרך ג׳יני ישיר.','Joining associates this verified link with your membership. Tickets and replies travel via Genie Direct.')),
   toggle(l('ניסוי פתיחת פנייה ומדידת השלמה','Try ticket layouts and measure completion'),!!route.opt,on=>{route.opt=on;paint()}),
   act(l('להצטרף לבטא','Join beta'),()=>mutate(d=>api.join(d,route.opt)),'primary'))
  }else if(!invalid)list.append(caption(l('שני הצדדים צריכים חיבור פעיל. אפשר לחזור לכאן מהתפריט.','Both devices need a connection. Return here from the menu.')),act(l('בדיקה חוזרת','Check again'),refresh));
  list.append(act(l('ביטול','Cancel'),()=>mutate(d=>{
   if(d.role==='joining')api.leave(d,d.members[0]);
   else{d.cursors={};d.members=[];d.role='none';d.program=''}
  },home),'plain'))
 }
 function sorted(){return [...data().tickets].sort((a,b)=>b.at-a.at)}
 function ticketRow(t){
  const status=delivery(t);
  return row(title(t),[code(t),author(t),stamp(t.at)].join(' · '),()=>showTicket(t),t.type==='idea'?'agents':'bubble',badge((t.unread?'● ':'')+status,t.unread))
 }
 function showTicket(t){
  if(t.unread)mutate(s=>{api.find(s,t.member,t.ref).unread=false});
  go({page:'thread',r:t.ref,m:t.member})
 }
 function mine(list){
  const s=data(),items=sorted(),first=items.find(t=>t.unread)||items.find(t=>t.state!=='closed');
  if(first)list.append(hero(delivery(first)+' · '+code(first),title(first),stamp(first.at),
    act(l('לפתוח את הפנייה','View ticket'),()=>showTicket(first),'primary')));
  else list.append(hero('Genie Beta',l('מה היית רוצה לשפר?','What should we improve?'),l('לכל פנייה יש שיחה אישית עם הצוות.','Every ticket has a private thread with the team.')));
  list.append(grid(act(l('פנייה חדשה','New ticket'),()=>go({page:'new',kind:'bug'}),'primary','plus'),act(l('יש לי חלום','My wish'),()=>go({page:'new',kind:'idea'}),'action','agents')),
   titleRow(l('הפניות שלי','My tickets')+' · '+items.length));
  for(const t of items.filter(t=>t!==first).slice(0,route.limit||20))list.append(ticketRow(t));
  nextPage(list,items.length-(first?1:0));
  list.append(row(l('מעבדת ג׳יני','Genie Lab'),l('הקלטות, ניעור ובחירת יעד','Recordings, shake and destination'),lab.open,'agents'))
 }
 function nextPage(list,total){
  if(total>(route.limit||20))list.append(act(l('עוד פניות','More tickets'),()=>{route.limit=(route.limit||20)+20;paint(true)}))
 }
 function newPage(list){
  const s=data(),e=api.trial(s),k=route.kind;
  const opts=pack('Tabs',...api.types.map(type=>{
   const b=act(names()[type],()=>{route.kind=type;paint()},'pill');b.setAttribute('aria-pressed',String(k===type));return b
  }));
  const dest=host()?l('פנייה מקומית בתוכנית שלך','Local ticket in your program'):l('בג׳יני ישיר אל ','Via Genie Direct to ')+person(s.members[0]);
  const sample=k==='idea'?l('הלוואי ש…','I wish…'):k==='help'?l('מה רצית לדעת?','What would you like to know?'):l('מה קרה ומה ציפית שיקרה?','What happened? What did you expect?');
  if(e?.arm==='B')list.append(caption(sample));
  const draftKey='new-'+k;
  list.append(opts,input(draftKey,e?.arm==='B'?l('כתבו כאן','Write here'):sample,host()?l('שמירה','Save'):l('שליחה','Send'),text=>{
   let t;
   return mutate(d=>{t=api.submit(d,k,text);if(e)api.measure(d,e.run,true)},()=>{if(history.length)history.pop();showTicket(t)})
  }),caption(dest),caption(l('הימנעו מסיסמאות ומידע אישי. רק מה שכתבתם ייכלל בפנייה.','Leave out passwords and private details. Only your text is included in the ticket.')),
  row(l('דיווח עם הקלטה','Report with recording'),l('מסלול נפרד במעבדה · בדיקת היעד לפני שליחה','Separate Lab route · review destination before sending'),lab.recording,'agents'));
  if(e&&!e.seen)requestAnimationFrame(()=>{
   if(list.isConnected&&tab==='beta'&&!document.hidden&&api.trial(data())?.run===e.run&&list.getBoundingClientRect().height>0)
    wire.change(d=>api.measure(d,e.run,false))
  })
 }

 function thread(list){
  const t=ticket();if(!t)return;
  const p=member(t.member),canEdit=api.enrolled(data())&&(!t.member||api.active(data(),p));
  const dkey=t.member+'-'+t.ref;
  const change=fn=>mutate(s=>fn(s,api.find(s,t.member,t.ref)));
  list.append(group(node('b','',code(t)+' · '+names()[t.type]),badge(delivery(t))),
   host()&&p?act(person(p)+' · '+short(p),()=>go({page:'member',key:p.key}),'plain','people'):caption(stamp(t.at)));
  if(host()&&canEdit)list.append(select(l('שלב הטיפול','Ticket stage'),api.states.map(k=>[k,names()[k]]),t.state,
    value=>change((s,x)=>api.status(s,x,value))));
  if(t.posts.length>(route.limit||20))list.append(act(l('הודעות קודמות','Earlier posts'),()=>{route.limit=(route.limit||20)+20;paint()}));
  for(const post of t.posts.slice(-(route.limit||20))){
   const mine=post.side==='me';
   const pending=data().out.some(o=>o.id===post.delivery);
   const body=node('div','betaBody',post.text);body.dir='auto';
   list.append(pack('Bubble'+(mine?'':' team'),node('b','',mine?author(t):l('צוות הבטא','Beta team')),body,
    caption(stamp(post.at)+(pending?' · '+l('בתור לשליחה','Queued'):''))))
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
  if(t.state!=='closed')list.append(input('reply-'+dkey,l('כתבו תשובה…','Write a reply…'),host()&&!t.member?l('שמירה','Save'):l('שליחה','Send'),txt=>change((s,x)=>api.reply(s,x,txt))));
  list.append(act(t.state==='closed'?l('פתיחה מחדש','Reopen'):l('סימון כנפתר','Mark resolved'),()=>change((s,x)=>api.status(s,x,t.state==='closed'?'working':'closed')),'plain'));
  if(host())list.append(row(l('הכנת תקציר למעבדה','Prepare a Lab brief'),l('נוסח נפרד לאישור ללא שמות או תכתובות','Separate review without names or messages'),()=>go({page:'brief',r:t.ref,m:t.member}),'agents'))
 }
 function brief(list){
  const t=ticket();
  list.append(caption(l('תארו את ההתנהגות הרצויה ומבחן קבלה בלי פרטי הבודק. לפני שליחה בדקו את היעד במעבדה.','Describe expected behavior and an acceptance test without tester details. Check the Lab destination before sending.')),
   input('brief-'+t.member+t.ref,l('מה צריך לקרות? איך נבדוק?','What should happen? How do we test it?'),l('לתצוגה לפני שליחה','Review draft'),async text=>{lab.reviewDraft(text);return false}))
 }
 function query(){
  return sorted().filter(t=>(filter.state==='all'||(filter.state==='open'?t.state!=='closed':t.state===filter.state))&&
   (filter.kind==='all'||filter.kind===t.type)&&(filter.arm==='all'||member(t.member)?.opt&&member(t.member)?.arm===filter.arm&&member(t.member).run===data().experiment?.run))
 }
 function inbox(list){
  const s=data(),items=query(),n=new Set(items.map(t=>t.member)).size;
  if(!s.tickets.length){
   list.append(hero(l('מנהל ראשי','Superadmin'),l('הבטא שלך פתוחה','Your beta is ready'),l('הזמינו בודקים דרך ג׳יני ישיר או נסו פנייה משלכם.','Invite testers via Genie Direct or try a ticket of your own.'),
    act(l('הזמנת בודקים','Invite testers'),()=>go({page:'invite'}),'primary','people')));
  }else{
   function picker(key,all,keys){
    return select(all,[['all',all],...keys],filter[key],v=>{filter[key]=v;route.limit=20;paint()})
   }
   list.append(grid(picker('state',l('כל הפניות','Any status'),[['open',l('כל הפתוחות','Open tickets')],...api.states.map(k=>[k,names()[k]])]),
    picker('kind',l('כל הסוגים','All types'),api.types.map(k=>[k,names()[k]]))));
   if(s.experiment)list.append(picker('arm',l('כל הקהלים','All audiences'),[['A',l('קבוצה A','Group A')],['B',l('קבוצה B','Group B')]]));
   const targets=api.audience(s,items);
   list.append(titleRow(items.length+l(' פניות · ',' tickets · ')+n+l(' מדווחים',' reporters'),targets.length?act(l('עדכון קבוצה','Update group'),()=>{batch=targets;go({page:'batch'})},'plain'):null));
   for(const t of items.slice(0,route.limit||20))list.append(ticketRow(t));
   if(!items.length)list.append(caption(l('אין פניות מתאימות לסינון הזה.','No tickets match these filters.')));
   nextPage(list,items.length)
  }
  list.append(grid(act(l('פנייה חדשה','New ticket'),()=>go({page:'new',kind:'bug'}),'primary','plus'),
   act(l('יש לי חלום','My wish'),()=>go({page:'new',kind:'idea'}),'action','agents')),
   row(l('מעבדת ג׳יני','Genie Lab'),l('הקלטות מסך, דיווחים ואישור לסוכן','Screen recordings, reports and agent review'),lab.open,'agents'))
 }
 function batchView(list){
  const s=data(),eligible=api.audience(s,batch.map(v=>api.find(s,v.m,v.r)).filter(Boolean));
  list.append(titleRow(l('עדכון פרטי לכל אדם','A private update per person')),
   caption(l('פנייה פתוחה אחת לאדם. פניות סגורות וחברים שעזבו לא יקבלו הודעה.','One open ticket per person. Excludes closed tickets and former members.')));
  for(const v of eligible)list.append(group(node('b','',person(member(v.m))),caption(code(api.find(s,v.m,v.r)))));
  if(!eligible.length){list.append(caption(l('אין נמענים זמינים','No eligible recipients')));return}
  list.append(input('batch-'+eligible.map(v=>v.m+v.r).join(''),l('מה חדש?','What changed?'),l('שליחה פרטית ל־','Send privately to ')+eligible.length,txt=>mutate(d=>api.dispatch(d,eligible,txt),home)))
 }
 function people(list){
  const s=data(),n=s.members.filter(p=>p.state==='active').length;
  list.append(titleRow(n+l(' פעילים',' active'),act(l('הזמנה','Invite'),()=>go({page:'invite'}),'primary','plus')));
  if(!s.members.length)list.append(caption(l('כאן יופיעו ההזמנות שלך והפניות של כל בודק.','Invitations and each tester’s tickets appear here.')));
  for(const p of s.members){
   const listFor=s.tickets.filter(t=>t.member===p.token);
   list.append(row(person(p),short(p)+' · '+listFor.length+l(' פניות',' tickets'),()=>go({page:'member',key:p.key}),'people',
    badge(p.state==='invited'&&p.until<Date.now()?l('פג תוקף','Expired'):names()[p.state])))
  }
 }
 function info(list){
  const p=api.user(data(),route.key);if(!p)return;
  const all=sorted().filter(t=>t.member===p.token);
  list.append(titleRow(person(p),badge(names()[p.state])),
   caption(short(p)+' · Genie Direct · '+p.key.slice(0,6)),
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
   caption(host()?l('תוכנית זו מנוהלת במכשיר הזה. הודעות ותגובות נשלחות רק לחיבורים שתבחרו בג׳יני ישיר.','This device manages this program. Only selected Genie Direct contacts receive tickets and replies.'):person(p)+' · '+short(p))));
  if(host())list.append(row(l('ניהול בודקים','Manage testers'),l('הזמנות, חברות ופניות אישיות','Invitations, memberships and tickets'),()=>go({page:'people'}),'people'));
  else list.append(toggle(l('השתתפות בניסוי פניות','Ticket layout trial'),p.opt,on=>mutate(d=>api.consent(d,on))),
   caption(l('מדווח על הצגת טופס וביצוע שליחה בלבד. אפשר להפסיק בכל עת.','Measures form exposure and submission only. You can opt out anytime.')));
  list.append(row(l('הגדרות המעבדה','Lab settings'),l('ניעור, יעד, גישת תורם לשעה','Shake, destination and one-hour contributor grants'),lab.settings,'settings'));
  if(!host())list.append(act(l('יציאה מהבטא','Leave beta'),()=>go({page:'leave',key:p.key}),'plain'))
 }
 function render(){
  clearTimeout(expires);
  const s=data(),bar=pageTitle(menuTitle()),list=pageList();
  list.classList.add('betaPage');list.dir=stage.dir;
  if(!s){list.append(caption(broken?l('האחסון אינו זמין','Storage unavailable'):l('טוען…','Loading…')));return}
  if(api.enrolled(s)){
   bar.append(act(host()?l('ניהול','Settings'):l('העדפות','Profile'),()=>go({page:'settings'}),'plain','settings'));
   if(host()&&!route.page){
    const tabs=pack('Tabs');
    for(const [key,text] of [['inbox',l('פניות','Tickets')],['people',l('אנשים','People')],['experiment',l('ניסויים','Trials')]]){
     const b=act(text,()=>{route.section=key;paint()},'pill');b.setAttribute('aria-pressed',String((route.section||'inbox')===key));tabs.append(b)
    }
    list.append(tabs)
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
  if(s.experiment?.until>Date.now())expires=setTimeout(()=>paint(true),s.experiment.until-Date.now()+20);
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
  if(route.page==='invite'){
   list.append(titleRow(l('הזמנת בודקים','Invite testers')),caption(l('בחירה שולחת הזמנה אישית בג׳יני ישיר לשבוע. הבודק מאשר בתפריט ← תוכנית בטא.','Selecting a contact sends a seven-day invitation via Genie Direct. They accept in Menu → Beta program.')));
   choosePeer(list,key=>mutate(d=>api.invite(d,key),()=>{reset();route.section='people';paint()}),key=>{
    const p=api.user(s,key);return p&&(p.state==='active'||p.state==='invited'&&p.until>Date.now())
   });return
  }
  if(route.page==='brief')return brief(list);
  if(route.page==='batch')return batchView(list);
  if(route.page==='member')return info(list);
  if(route.page==='people'||route.section==='people')return people(list);
  if(route.section==='experiment')return experiment(list);
  inbox(list)
 }
 reset();
 wire.account(lab.betaAccount());
 window.addEventListener('online',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh();if(tab==='beta')paint(true)}});
 return {render,reset,back,open,refresh,account:wire.account,preview,validEnvelope:text=>!!api.parse(text)}
}
