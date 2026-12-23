// Controls are mounted only for protocol 2. All visible data and drafts are
// discarded with the paired stream. No browser storage, deep links or auto-send.
let orbitSerial=0;
function createOrbitDesk({t,ui,target,icon,stamp,render,evidence}){
 const trail=[],drafts=new Map(),pending=new Map(),quotes=new Map();
 const home=node('div','odNav'),shell=node('div','odShell');
 const bar=ui.find.parentElement,title=bar.querySelector('h2');
 const words={
  sessions:['Sessions','שיחות וסוכנים'],aspects:['Aspects','אספקטים'],features:['Features','פיצ׳רים'],
  stack:['Stack','סטאק'],room:['Conversation','שיחה'],maps:['Surface maps','מפות שימוש'],
  requests:['Requests','בקשות'],request:['Request','בקשה'],source:['Source','מקור'],Coverage:['Coverage','כיסוי'],
  'All':['All','הכול'],Active:['Active','פעילים'],Overlap:['Overlap','חפיפות'],'Set aside':['Set aside','בצד'],
  Tabs:['Open tabs','לשוניות'],'Side chat':['Side chat','שיחת צד'],Agent:['Agent','סוכן'],'Main session':['Main session','שיחה ראשית'],
  Current:['Current','נוכחיים'],Starred:['Starred','מועדפים'],'Needs proof':['Needs proof','ממתינים להוכחה'],
  Issues:['Issues','בעיות'],Future:['Future','עתידיים'],'My features':['My features','שלי'],Verified:['Verified','אומתו'],
  'Active links':['Active links','קישורים פעילים'],Unlinked:['Unlinked','ללא קישור'],
  'Queued in Codex':['Queued in Codex','בתור בקודקס'],'Accepted by Codex':['Accepted by Codex','התקבל בקודקס'],
  'Queued · waiting for Codex':['Queued · waiting for Codex','בתור · ממתין לקודקס'],
  'Not sent':['Not sent','לא נשלח'],'Local Codex unavailable':['Codex unavailable','קודקס לא זמין'],
  stale:['The session changed. Refresh before acting.','המצב השתנה. יש לבדוק שוב לפני הפעולה.'],
  denied:['Not sent. Check access and the selected session.','הפעולה לא נשלחה. יש לבדוק הרשאה ויעד.'],
  unavailable:['The connection is busy. Try again.','החיבור עסוק. אפשר לנסות שוב.'],
  desktop:['Only the owning Codex window can stop this turn.','יש לעצור את הסבב בחלון קודקס שמנהל אותו.'],
  size:['Response too large. Narrow the search.','התוצאה גדולה מדי. אפשר למקד את החיפוש.'],
  unknown:['Check Codex before retrying. Delivery is uncertain.','המסירה לא אושרה. יש לבדוק בקודקס לפני ניסיון נוסף.']
 };
 const heLabels={'File changes':'עריכת קבצים','File change':'עדכון קובץ','Agent activity':'תיאום סוכנים','Running command':'הרצת פקודה','Writing':'כותב','Responded':'השיב','Completed':'הסתיים','Working':'בעבודה','Quiet':'ללא פעילות','Failed':'נכשל','Stopped':'נעצר','Review':'לבדיקה','Reported':'דווח שהושלם','Needs you':'דורש תשומת לב',Command:'פקודה',Search:'חיפוש','Agent event':'פעילות סוכן','Tool call':'פעולת כלי',Features:'פיצ׳רים',Surfaces:'ממשקים',Modules:'מודולים',Languages:'שפות',Packages:'ספריות',Imports:'ייבוא',Models:'מודלים',Hosts:'שרתים',Files:'קבצים','In progress':'בתהליך','Known issue':'תקלה ידועה','Tracker verified':'אומת במעקב','Accepted by me':'אושר על ידי','Reopened':'נפתח מחדש','Needs proof':'דרושה הוכחה','Local request':'בקשה מקומית','Main session':'שיחה ראשית','Side chat':'שיחת צד',Agent:'סוכן'};
 const say=s=>Object.hasOwn(words,s)?t(...words[s]):Object.hasOwn(heLabels,s)?t(s,heLabels[s]):s;
 const localMeta=s=>stage.dir==='ltr'?s:s.split(' · ').map(x=>say(x).replace(/^(\d+) sessions$/,'$1 שיחות').replace(/^(\d+) active$/,'$1 פעילות')).join(' · ');
 const normal=node('div','odNavLinks');
 for(const id of ['sessions','aspects','features','stack']){
  const b=btn(say(id),'',()=>open(id));b.dataset.desk=id;normal.append(b)
 }
 home.append(normal);target.insertBefore(home,ui.tabs);
 target.append(shell);shell.hidden=true;target.classList.add('odEnabled');
 let cur,job,dead=false,timer,debounce,historyTop=0,wasSearch=false;
 const readable=(s,cls='odText')=>{const el=node('div',cls,s);el.dir='auto';return el};
 const button=(text,fn,cls='')=>btn(text,'odBtn '+cls,fn);
 const textSize=s=>new TextEncoder().encode(s).length;
 const input=(hint,value='',multi=false,max=150)=>{
  const el=node(multi?'textarea':'input','odInput');el.dir='auto';el.maxLength=max;el.placeholder=hint;
  el.setAttribute('aria-label',hint);el.autocomplete='off';el.spellcheck=false;el.value=value;return el
 };
 function cancel(){
  clearInterval(timer);clearTimeout(debounce);clearTimeout(job?.timeout);job=null
 }
 function exit(){
  cancel();cur=null;target.classList.remove('odInside','odThread');shell.replaceChildren();shell.hidden=true;
  home.hidden=wasSearch;ui.body.hidden=false;title.textContent='Orbit';ui.queryMode(wasSearch);
  render();target.scrollTop=historyTop
 }
 function back(){
  if(!cur)return false;
  if(cur.form){cur.form.remove();cur.form=null;return true}
  if(job?.write)return true;
  if(trail.length)mount(trail.pop());else exit();
  return true
 }
 function open(view,key='',options={}){
  if(dead||job?.write)return;
  if(!cur){wasSearch=!ui.search.hidden;historyTop=target.scrollTop}
  else{
   if(cur.form){cur.form.remove();cur.form=null}
   trail.push({view:cur.view,key:cur.key,target:cur.target,mode:cur.mode,query:cur.query,filter:cur.filter,page:cur.page,pos:cur.body.scrollTop,handoff:cur.handoff});
   if(trail.length>24)trail.shift()
  }
  mount({view,key,page:0,query:'',filter:'',...options})
 }
 function mount(s){
  cancel();cur=s;
  ui.queryMode(false);ui.find.hidden=ui.hero.hidden=ui.tabs.hidden=ui.body.hidden=home.hidden=true;
  title.textContent='Orbit';target.classList.add('odInside');target.classList.toggle('odThread',s.view==='room'||s.view==='source');target.scrollTop=0;shell.hidden=false;
  const h=node('div','odHead'),label=node('h3','',say(s.view)||'Orbit'),sub=node('div','odSub'),copy=node('div','odHeading');
  label.dir='auto';copy.append(label,sub);h.append(copy);
  const actions=node('div','odActions'),tools=node('div','odTools'),status=node('div','odNotice'),body=node('div','odBody');
  status.setAttribute('role','status');body.setAttribute('data-visual-private','');
  const room=s.view==='room',source=s.view==='source';
  Object.assign(s,{h,label,sub,tools,actions,status,body,modal:null,form:null,raw:null,data:null,room,source});
  shell.replaceChildren(h,tools,actions,status,body);
  if(!room&&!source&&!['feature','request'].includes(s.view)){
   const search=input(t('Search','חיפוש'),s.query,false,180);
   search.type='search';search.oninput=()=>{
    s.query=search.value.trim();s.page=0;s.pos=0;s.raw=null;clearTimeout(debounce);
    debounce=setTimeout(()=>refresh(),240)
   };
   tools.append(search);
   const filter=!s.target&&({
    sessions:['All','Active','Side chat','Agent','Tabs','Overlap','Needs you','Review','Reported','Set aside'],
    aspect:['All','Active','Overlap','Needs you','Set aside'],
    features:['Current','Active links','Starred','My features','Issues','Needs proof','Verified','Future'],
    requests:['All','Unlinked','Set aside']
   })[s.view];
   if(filter){
    const e=node('select','odFilter');
    e.setAttribute('aria-label',t('Filter','סינון'));
    for(const name of filter){const o=node('option','',say(name));o.value=name;e.append(o)}
    e.value=s.filter||filter[0];e.onchange=()=>{s.filter=e.value;s.page=0;s.pos=0;s.raw=null;refresh()};tools.append(e)
   }
  }
  if(room||source){
   const b=button('•••',()=>showActions(s),'odMenu');b.setAttribute('aria-label',t('Session actions','פעולות שיחה'));h.append(b)
  }
  s.status.textContent=t('Loading…','טוען…');
  refresh();
  timer=setInterval(()=>{if(!s.form&&!s.page)refresh()},room?1350:s.view==='stack'||s.view==='map'||s.view==='part'?6000:3250)
 }
 function refresh(){
  if(!cur||job||dead||document.hidden)return;
  const {view,key,target='',filter,query,page,mode=''}=cur;
  request({op:'read',view,key,target,filter,query,page,mode},false)
 }
 function request(data,write,after){
  if(!cur||dead||document.hidden||job?.write||(!write&&job))return;
  if(write){
   if(textSize(JSON.stringify(data))>31000){cur.status.textContent=say('size');return}
   data.ticket=crypto.randomUUID();
   cur.status.textContent=t('Working…','מבצע…')
  }
  clearTimeout(job?.timeout);
  const serial=++orbitSerial,s=cur;
  const timeout=setTimeout(()=>finish(serial,{error:write?'unknown':'unavailable'}),20500);
  job={s,serial,write,timeout,after,data};
  try{window.GenieHost.orbitDesk(serial,JSON.stringify(data))}catch{finish(serial,{error:'unavailable'})}
 }
 window.genieOrbitReply=(serial,raw)=>{
  if(dead||document.hidden||serial!==job?.serial)return;
  let result;try{result=JSON.parse(raw)}catch{result={error:'unknown'}}
  finish(serial,result)
 };
 function finish(serial,data){
  if(dead||!job||serial!==job.serial)return;
  const {s,write,timeout,after,data:q}=job;clearTimeout(timeout);job=null;
  if(cur!==s)return;
  if(!write&&(s.query!==q.query||s.filter!==q.filter||s.page!==q.page)){refresh();return}
  if(write){
   if(s.form&&!data.error){s.form.remove();s.form=null}
   if(s.form&&data.error){const msg=s.form.querySelector('.odWarn');if(msg)msg.textContent=say(data.error)}
   const msg=data.error?say(data.error):data.stage?say(data.stage):t('Saved','נשמר');
   s.message=msg;s.status.textContent=msg;
   if(after&&(!data.error||q.op==='send'))after(data);
   if(cur===s){s.raw=null;refresh()}return
  }
  if(s.mode==='refresh')s.mode='';
  if(data.error){
   s.status.textContent=data.error==='unknown'?t('Couldn’t load this view.','לא ניתן לטעון את התצוגה.'):say(data.error);
   if(data.error==='stale'||data.error==='denied'){s.body.replaceChildren();s.data=null;s.raw=null;s.actions.replaceChildren();s.composer?.remove();s.composer=null}
   return
  }
  if(s.room&&data.key!==s.key)return;
  const raw=JSON.stringify(data);
  s.status.textContent=s.message||'';
  if(raw===s.raw)return;
  const first=!s.data;
  s.raw=raw;s.data=data;
  const list=s.body,top=list.scrollTop,near=list.scrollHeight-list.clientHeight-top<76;
  s.label.textContent=['room','source','aspect','feature','part','map'].includes(s.view)?data.title:say(data.title);
  s.sub.textContent=s.room?say(data.kind)+' · '+say(data.step)+(data.queued?t(' · '+data.queued+' queued',' · '+data.queued+' בתור'):''):s.source?t('Source turn','סבב מקור'):data.meta||t((data.total||0)+' results',(data.total||0)+' תוצאות');
  const frag=document.createDocumentFragment();s.actions.replaceChildren();
  if(s.room||s.source)transcript(s,frag,data);
  else collection(s,frag,data);
  list.replaceChildren(frag);
  if(s.pos!=null){list.scrollTop=s.pos;s.pos=null}
  else if((s.room||s.source)&&!s.page&&(first||near))list.scrollTop=list.scrollHeight;
  else list.scrollTop=top
 }
 function sheet(s,heading){
  if(!s.data||s.form||job?.write)return;
  const cover=node('div','odCover'),box=node('div','odSheet');
  s.form=cover;cover.append(box);shell.append(cover);
  box.setAttribute('role','dialog');box.setAttribute('aria-label',heading);
  const head=node('div','odSheetHead');
  const close=()=>{if(!job?.write){cover.remove();s.form=null}};
  const x=button('×',close,'odClose');x.setAttribute('aria-label',t('Close','סגירה'));
  head.append(readable(heading,'odTitle'),x);box.append(head);
  return {box,close}
 }
 function form(s,heading,fields,send,submit,danger=false){
  if(s.form){s.form.remove();s.form=null}
  const modal=sheet(s,heading);if(!modal)return;
  const {box}=modal,values={};
  for(const [key,label,value,multi,max] of fields){
   const el=input(label,value,multi,max);
   const wrap=node('label','odField',label);wrap.append(el);box.append(wrap);values[key]=el
  }
  const error=node('div','odWarn');
  box.append(error,button(send,()=>{
   const record=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.value]));
   if(Object.entries(record).some(([k,v])=>!['note','terms'].includes(k)&&!v.trim())){error.textContent=t('Fill in the required fields.','יש למלא את השדות הנדרשים.');return}
   if(textSize(record.text||'')>24576||textSize(record.note||'')>2400||textSize(record.terms||'')>1024||textSize(record.title||'')>150){
    error.textContent=t('Shorten the text and try again.','יש לקצר את הטקסט ולנסות שוב.');return
   }
   submit(record)
  },danger?'odDanger':'odPrimary'))
 }
 function compose(s,d){
  if(s.composer||s.page)return;
  const wrap=node('div','odCompose');
  if(d.kind==='Agent'){
   if(d.owner)wrap.append(button(t('Write to ','כתיבה אל ')+d.ownerName,()=>open('room',d.owner),'odOwner'))
  }else{
   const box=input(t('Message ','הודעה אל ')+d.title,drafts.get(s.key)||'',true,24576);
   box.rows=1;box.dir='auto';const send=button('',()=>{
    const value=box.value;if(!value.trim()||job?.write)return;
    if(textSize(value)>24576){s.status.textContent=say('size');return}
    const entry={value,stage:t('Sending…','שולח…')};
    const queue=pending.get(s.key)||[];queue.push(entry);pending.set(s.key,queue);
    box.value='';box.dispatchEvent(new Event('input'));
    paintPending(s,s.data);s.body.scrollTop=s.body.scrollHeight;box.focus({preventScroll:true});
    request({op:'send',key:s.key,text:value},true,res=>{
     entry.client=res.client;entry.stage=s.message;
     const refused=['Not sent','Local Codex unavailable'].includes(res.stage)||['denied','unavailable','stale'].includes(res.error);
     if(refused){
      queue.splice(queue.indexOf(entry),1);
      box.value=value+(box.value?'\n'+box.value:'');box.dispatchEvent(new Event('input'))
     }
     paintPending(s,s.data)
    })
   },'odSend');
   send.setAttribute('aria-label',t('Send to ','שליחה אל ')+d.title);
   send.append(iconEl('send'));
   box.oninput=()=>{
    send.disabled=!box.value.trim();drafts.set(s.key,box.value);
    box.style.height='auto';box.style.height=Math.min(106,box.scrollHeight)+'px'
   };
   box.onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&!e.isComposing){e.preventDefault();send.click()}};
   wrap.append(box,send);send.disabled=!box.value.trim()
  }
  s.composer=wrap;shell.append(wrap)
 }
 function paintPending(s,data){
  if(s!==cur)return;
  s.body.querySelectorAll('.odPending').forEach(el=>el.remove());
  const q=pending.get(s.key)||[];
  for(let i=q.length-1;i>=0;i--)if(q[i].client&&data.items.some(a=>a.client===q[i].client))q.splice(i,1);
  if(!s.page)for(const msg of q){
   const el=node('div','odBubble odMine odPending');el.append(readable(msg.value),readable(msg.stage,'odMeta'));s.body.append(el)
  }
  if(q.length&&job?.write)s.body.scrollTop=s.body.scrollHeight
 }
 function transcript(s,frag,d){
  const previous=s.page;
  if(previous)frag.append(button(t('Back to live messages','חזרה להודעות בזמן אמת'),()=>{s.page=0;s.raw=null;s.pos=1e9;refresh()}));
  if(d.more&&d.items[0]?.id>0)frag.append(button(t('Earlier messages','הודעות קודמות'),()=>{
   s.page=d.items[0].id;s.pos=1e9;s.raw=null;s.composer?.remove();s.composer=null;refresh()
  }));
  if(!d.items.length)frag.append(readable(t('No visible messages yet.','עדיין אין הודעות להצגה.'),'odEmpty'));
  for(const line of d.items){
   const action=line.role==='Action';
   if(action){
    const last=frag.lastElementChild;
    if(last?.dataset.opLabel===line.text){
     last.dataset.n=String(Number(last.dataset.n)+1);
     last.textContent=say(line.text)+' × '+last.dataset.n
    }else{
     const label=readable(say(line.text),'odEvent');label.dataset.opLabel=line.text;label.dataset.n='1';frag.append(label)
    }
    continue
   }
   const mine=line.role==='You',bubble=node('div','odBubble'+(mine?' odMine':''));
   const meta=node('div','odMeta');meta.append(node('strong','',mine?t('You','אני'):'Codex'),stamp(line.at));
   bubble.append(meta,readable(line.text));
   const id=s.key+'/'+line.id;
   const choose=button(quotes.has(id)?t('Selected','נבחר'):t('Select','בחירה'),()=>{
    if(quotes.has(id))quotes.delete(id);
    else if(quotes.size<8)quotes.set(id,slimQuote(d.title+' · '+line.role+'\n'+line.text));
    else{s.status.textContent=t('Select up to 8 messages.','אפשר לבחור עד 8 הודעות.');return}
    choose.textContent=quotes.has(id)?t('Selected','נבחר'):t('Select','בחירה');
    choose.setAttribute('aria-pressed',String(quotes.has(id)));
    showSelection(s)
   },'odPick');
   choose.setAttribute('aria-pressed',String(quotes.has(id)));meta.append(choose);frag.append(bubble)
  }
  showSelection(s);
  if(s.room)compose(s,d);
  queueMicrotask(()=>{if(s.room&&s===cur&&s.data===d)paintPending(s,d)})
 }
 function showSelection(s){
  s.actions.replaceChildren();
  if(quotes.size){
   s.actions.append(button(t('Prepare handoff','הכנת העברה')+' · '+quotes.size,()=>handoff(s)),button(t('Clear','ניקוי'),()=>{quotes.clear();s.raw=null;refresh()}))
  }
 }
 const slimQuote=text=>text.length>1600?text.slice(0,1600)+'…':text;
 function showActions(s){
  const d=s.data,modal=sheet(s,d?.title);if(!modal)return;
  const {box,close}=modal;
  const add=(label,fn,cls)=>box.append(button(label,()=>{close();fn()},cls));
  if(s.source){
   add(t('Open conversation','פתיחת השיחה'),()=>open('room',d.owner));
  }else{
   box.append(readable(t('Genie Chat · ','Genie Chat · ')+say(d.kind)+' · #'+s.key.slice(0,5),'odMeta'));
   const details=evidence(s.key);
   if(details)box.append(readable(details,'odNote'));
   add(t('Manage aspects','ניהול אספקטים'),()=>open('aspects','',{target:s.key}));
   if(!d.active){
    add(d.parked?t('Restore to work','החזרה לעבודה'):t('Set aside until the next turn','לשים בצד עד הסבב הבא'),()=>{
     request({op:'park',key:s.key,turn:d.turn,mode:d.parked?'restore':'park'},true)
    })
   }
   if(d.active)add(t('Stop this turn…','עצירת הסבב הזה…'),()=>{
    form(s,t('Stop only this turn in ','לעצור רק את הסבב הנוכחי של ')+d.title+' · #'+s.key.slice(0,5)+'?',[],t('Stop this turn','עצירת הסבב'),()=>{
     request({op:'stop',key:s.key,turn:d.turn},true)
    },true)
   },'odRed')
  }
  if(quotes.size)add(t('Prepare handoff','הכנת העברה')+' · '+quotes.size,()=>handoff(s));
  add(t('All sessions','כל השיחות'),()=>open('sessions'))
 }
 function handoff(s,seed=''){
  const modal=sheet(s,t('Prepare a handoff','הכנת העברת הקשר'));if(!modal)return;
  const {box,close}=modal;
  const source=seed||Array.from(quotes.values()).map((v,i)=>(i+1)+'. '+v).join('\n\n');
  const note=input(t('Review and edit exactly what to send','בדיקה ועריכה של התוכן שיישלח'),source,true,24576);
  box.append(readable(t('Only this text will be shared. Choose a destination next.','רק הטקסט הזה ישותף. בשלב הבא בוחרים יעד.'),'odNote'),note);
  box.append(button(t('Choose an existing conversation','בחירת שיחה קיימת'),()=>{
   if(!note.value.trim())return;
   close();open('sessions','',{handoff:note.value})
  }));
  for(const mode of ['review','implement']){
   const label=mode==='review'?t('New read-only review','בדיקה חדשה לקריאה בלבד'):t('New task with project permissions','משימה חדשה בהרשאות הפרויקט');
   box.append(button(label,()=>{
    form(s,label,[['title',t('Task name','שם המשימה'),'',false,72],['text',t('Message','הודעה'),note.value,true,24576]],
     t('Create and send','יצירה ושליחה'),values=>request({op:'create',mode,...values},true,r=>{if(r.ok)quotes.clear()}))
   }))
  }
 }
 function collection(s,frag,d){
  const add=(title,fn)=>s.actions.append(button(title,fn));
  const post=(op,extra={})=>request({op,key:s.key,...extra},true);
  const save=t('Save','שמירה'),name=t('Name','שם'),terms=t('Terms, separated by commas','מונחים מופרדים בפסיקים');
  if(s.view==='stack'){
   add(say('maps'),()=>open('maps'));
   add(t('Rescan','סריקה חוזרת'),()=>{s.mode='refresh';s.raw=null;refresh()})
  }
  if(s.view==='part')add(t('Link features','קישור פיצ׳רים'),()=>open('features','',{target:s.key,mode:'stack'}));
  if(s.view==='sessions'&&!s.handoff)add(t('New task','משימה חדשה'),()=>handoff(s));
  if(s.handoff)frag.append(readable(t('Choose a destination. You will review the draft before sending.','בחירת שיחת יעד. הטיוטה תיפתח לעריכה לפני השליחה.'),'odNote'));
  if(s.view==='features'&&!s.target){
   add(say('requests')+' · '+(d.unlinked||0),()=>open('requests'));
   add(t('New feature','פיצ׳ר חדש'),()=>featureEdit(s))
  }
  if(s.view==='aspects'&&!s.target)add(t('New aspect','אספקט חדש'),()=>editAspect(s));
  if(s.view==='aspect'){
   add(say('features'),()=>open('features','',{target:s.key}));
   if(d.custom){
    add(t('Edit','עריכה'),()=>editAspect(s,d));
    add(t('Remove','הסרה'),()=>form(s,d.title,[],t('Remove aspect','הסרת אספקט'),()=>request({op:'aspectRemove',key:s.key},true,()=>back()),true))
   }
  }
  if(s.view==='maps')add(t('New map','מפה חדשה'),()=>form(s,t('New map','מפה חדשה'),[['title',name],['terms',terms,'',true,700]],save,v=>post('mapSave',v)));
  if(s.view==='map'&&d.custom)add(t('Remove map','הסרת מפה'),()=>form(s,d.title,[],t('Remove map','הסרת מפה'),()=>request({op:'mapRemove',key:s.key},true,()=>back()),true));
  if(s.view==='feature'&&s.mode!=='choose'){
   add(d.star?t('Unstar','הסרה ממועדפים'):t('Star','הוספה למועדפים'),()=>post('star',{mode:d.star?'off':'on'}));
   add(t('My verdict','ההחלטה שלי'),()=>{
    const {box}=sheet(s,d.title);
    for(const [mode,label] of [['Accepted by me',t('Accept','אישור')],['Reopened',t('Reopen','פתיחה מחדש')],['Not reviewed',t('Clear verdict','הסרת החלטה')]]){
     box.append(button(label,()=>form(s,label,[['note',t('Review note','הערה'),d.review,true,1200]],save,v=>post('review',{mode,version:d.version,...v}))))
    }
   });
   add(t('Criteria','קריטריונים'),()=>form(s,d.title,[['note',t('Acceptance criteria','תנאי קבלה'),d.criteria,true,1200]],save,v=>post('criteria',v)));
   add(say('aspects'),()=>open('feature',s.key,{mode:'choose'}));
   add(t('Ask for proof','בקשת הוכחה'),()=>handoff(s,[t('Please verify this outcome and show evidence.','נא לאמת את התוצאה ולהציג ראיות.'),d.body,d.criteria,d.note].filter(Boolean).join('\n\n')));
   if(d.local)add(t('Edit','עריכה'),()=>featureEdit(s,d))
  }
  if(s.view==='request'){
   add(t('Link features','קישור פיצ׳רים'),()=>open('features','',{target:s.key,mode:'request'}));
   add(t('Create feature','יצירת פיצ׳ר'),()=>featureEdit(s,{body:d.body},s.key));
   add(d.ignored?t('Restore','החזרה'):t('Set aside','לשים בצד'),()=>post('ignore',{mode:d.ignored?'show':'hide'}))
  }
  if(d.warning)frag.append(readable(d.warning,'odWarn'));
  for(const value of [d.body,d.note,d.criteria,d.review])if(value)frag.append(readable(value,'odNote'));
  for(const item of d.items||[]){
   const toggle=typeof item.linked==='boolean';
   const targetItem=!!item.view;
   if(s.handoff&&item.view==='room'&&item.meta.startsWith('Agent'))continue;
   const el=targetItem?btn(null,'odRow',()=>{
    if(toggle){
     const mode=item.linked?'off':'on';
     if(s.view==='feature')post('associate',{target:item.key,mode});
     if(s.view==='features')request({op:s.mode==='stack'?'connect':'link',key:item.key,target:s.target,mode},true);
     if(s.view==='aspects')request({op:'assign',key:s.target,target:item.key,mode},true);
    }else if(item.view==='stack')open('stack','',{filter:item.title});
    else if(s.handoff){
     const prior=drafts.get(item.key)||'';
     drafts.set(item.key,prior+(prior?'\n\n':'')+s.handoff);
     s.handoff='';quotes.clear();open('room',item.key)
    }else open(item.view,item.key)
   }):node('div','odRow');
   const copy=node('div','odRowText');copy.append(readable(item.view==='stack'?say(item.title):item.title,'odTitle'));
   if(item.meta)copy.append(readable(localMeta(item.meta),'odMeta'));
   if(item.text)copy.append(readable(item.text,'odCaption'));
   if(item.overlap)copy.append(readable(t('Possible overlap','חפיפה אפשרית'),'odWarn'));
   el.append(copy);
   if(toggle){el.setAttribute('aria-pressed',String(item.linked));el.append(icon(item.linked?'check':'next'))}
   else if(targetItem)el.append(icon('next'));
   frag.append(el);
   if(item.manual)frag.append(button(t('Restore automatic matching','החזרה לזיהוי אוטומטי'),()=>request({op:'assign',key:s.target,target:item.key,mode:'auto'},true)));
   if(item.source&&!s.handoff)frag.append(button(t('See source turn','הצגת הסבב המקורי'),()=>open('source',item.source)))
  }
  if(!d.items?.length&&!d.body)frag.append(readable(t('No results','אין תוצאות'),'odEmpty'));
  if(s.page||d.more){
   const pager=node('div','odPager');
   for(const delta of [-1,1])if(delta===-1?s.page:d.more)pager.append(button(delta===-1?t('Previous','הקודם'):t('Next','הבא'),()=>{
    s.page+=delta;s.pos=0;s.raw=null;refresh()
   }));
   frag.append(pager)
  }
 }
 function editAspect(s,d){
  const fields=[['title',t('Name','שם'),d?.title||''],['terms',t('Terms, separated by commas','מונחים מופרדים בפסיקים'),d?.terms||'',true,700]];
  form(s,t('Aspect','אספקט'),fields,t('Save','שמירה'),v=>request({op:'aspectSave',key:s.key,...v},true))
 }
 function featureEdit(s,d,target=''){
  const fields=[['title',t('Feature name','שם הפיצ׳ר'),d?.title||''],['text',t('What should happen?','מה צריך לקרות?'),d?.body||'',true,10000]];
  form(s,t('Feature','פיצ׳ר'),fields,t('Save','שמירה'),v=>request({op:'featureSave',key:d?.local?s.key:'',target,...v},true))
 }
 function destroy(){
  dead=true;cancel();trail.length=0;drafts.clear();pending.clear();quotes.clear();home.remove();shell.remove();
  target.classList.remove('odEnabled','odInside','odThread');title.textContent='Orbit';ui.body.hidden=false;
  delete window.genieOrbitReply
 }
 return {open,back,active:()=>!!cur,destroy,searching:on=>{home.hidden=!!cur||on}}
}
