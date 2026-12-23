// A single record connects a request, the originating chat and every output.
// Quick tasks and tracked wishes are separate views; moving one keeps all links.
const wishMedia=WISH_MEDIA;
const wishTabs={wishes:'למעקב',tasks:'משימות',apps:'אפליקציות',library:'ספרייה'};
const families={booking:'הזמנות',art:'יצירה',plan:'תכנון',personal:'אישי'};
const agentCategory={genie:'personal',studio:'art',planner:'plan',concierge:'booking'};
Object.assign(lineArt,{
 booking:'M4 4v5q0 3 3 3t3-3V4M7 4v17m12 0V3q-5 4-5 11h5',
 plan:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16',
 art:'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2Zm0 11 5-5 5 6 3-3 5 5M16 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3',
 personal:'M12 21 4 13C-2 6 6-1 12 6c6-7 14 0 8 7Z',
 watchTime:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
 saveFile:'M12 3v12m-5-5 5 5 5-5M4 15v3q0 3 3 3h10q3 0 3-3v-3',
 playFilm:'M7 4l13 8-13 8Z',
 checklist:'M4 5l1.6 1.6L9 3M12 5h8M4 12l1.6 1.6L9 10m3 2h8M4 19l1.6 1.6L9 17m3 2h8',
 bag:'M4 20V10C4 1 20 1 20 10v10q0 1-2 1H6q-2 0-2-1Zm5-15c0-4 6-4 6 0m-9 7h12M8 12v3M10 8h4',
 divide:'M12 3a9 9 0 1 0 9 9h-9Zm4-1v6h6q-1-5-6-6Z',
 moveWish:'M3 7h17l-4-4m5 14H4l4 4'
});
const creations=[
 {id:'pack',wish:'trip-kit',title:'אורזים לצפון',summary:'רשימת ציוד לטיול',type:'app',icon:'bag'},
 {id:'share',wish:'bill',title:'חצי חצי',summary:'פיצול חשבון וטיפ',type:'app',icon:'divide'},
 {id:'pearl',wish:'opal',title:'פנינה',file:'opal2.jpg',type:'image'},
 {id:'film',wish:'opal',title:'אופל בתנועה',file:'opal.mp4',type:'video'},
 {id:'bloom',wish:'opal',title:'פריחה',file:'opal3.jpg',type:'image'},
 {id:'night',wish:'opal',title:'גלי לילה',file:'opal1.jpg',type:'image'}
];
const seedWork=[
 {id:'table',title:'שינוי ההזמנה במסעדה',agent:'concierge',group:'booking',sub:'הערב ב־20:30 · 4 סועדים',note:'ביקשנו להזיז את ההזמנה להערב בשמונה וחצי. אפשר לסמן שהשינוי אושר אחרי שמתקבל אישור מהמסעדה.'},
 {id:'album',title:'להכין אלבום תמונות להורים',group:'personal',sub:'בחירת תמונות לאלבום'},
 {id:'opal',title:'רקעים למסך הבית',group:'art',agent:'studio',done:true,sub:'3 תמונות וסרטון'},
 {id:'trip-kit',title:'רשימת ציוד לטיול בצפון',group:'plan',agent:'planner',done:true,sub:'אפליקציה'},
 {id:'bill',title:'מחשבון לחלוקת החשבון',group:'art',agent:'genie',done:true,sub:'אפליקציה'},
 {id:'silent',title:'מצב שקט לשעה',group:'personal',agent:'genie',task:true,done:true,sub:'שינוי בהגדרות הטלפון'},
 {id:'next',title:'בדיקת מועד הפגישה הבאה',group:'plan',agent:'genie',task:true,done:true,sub:'הפגישה עם צוות העיצוב'}
];
if(!desk.wishes||desk.wishes.every(w=>Array.isArray(w))){
 // Keep personal additions and completion state from the previous list.
 const old=desk.wishes||[];
 const album=seedWork.find(w=>w.id==='album');
 album.done=!!old.find(([name])=>name===album.title)?.[1];
 desk.wishes=seedWork.concat(old.filter(([title])=>title!==album.title).map(([title,done],i)=>({id:'legacy'+i,title,done:!!done,group:'personal'})));
}
desk.pack??={items:[['בקבוק מים',1],['נעלי הליכה',1],['כובע וקרם הגנה',0],['פנס ראש',0],['בגדים להחלפה',0],['מטען לטלפון',0]]};
desk.bill??={total:'320',people:'4',tip:'12'};
let wishTab='wishes',wishType='all',mediaType='all',wishTrail=[];
const workFor=id=>desk.wishes.find(w=>w.id===id);
const workFiles=w=>creations.filter(a=>a.wish===w.id);
function stopMedia(){page.querySelectorAll('video').forEach(v=>v.pause())}
function presentWishView(target,fromChat=false){
 const y=page.querySelector('.pageList')?.scrollTop||0;
 wishTrail.push({detail,y,fromChat});stopMedia();detail=target;renderDock();
 page.querySelector('.titlebar button')?.focus({preventScroll:true})
}
function backWish(){
 const from=wishTrail.pop();stopMedia();
 if(from?.fromChat){switchDock('chat');return}
 detail=from?.detail??null;
 renderDock();const list=page.querySelector('.pageList');if(list)list.scrollTop=from?.y||0
}
function openWish(w,fromChat=false){presentWishView({view:'record',w},fromChat)}
function openAsset(asset){presentWishView({view:'asset',asset})}
function openWishFromChat(id){
 if(window.genieBeta?.can('wishes')===false)return;
 const w=workFor(id);if(!w){notice('הפריט לא נמצא');return}
 wishTab=w.task?'tasks':'wishes';wishType='all';switchDock('wishes');openWish(w,true)
}
function saveChatAsWish(t,post){
 if(window.genieBeta?.can('wishes')===false)return;
 if(post.wishId)return openWishFromChat(post.wishId);
 const w={id:crypto.randomUUID(),agent:t.id,title:post.text.length>100?post.text.slice(0,99)+'…':post.text,group:agentCategory[t.id],note:post.text.length>100?post.text:''};
 desk.wishes.unshift(w);post.wishId=w.id;rememberDesk();saveChat();refreshWishLink(post);openWishFromChat(w.id);notice('נוסף למעקב')
}
function changeWishTab(key){
 stopMedia();wishTrail=[];wishTab=key;detail=null;scrollPlaces.wishes=0;renderDock()
}
function actionButton(text,icon,fn,css='wishAction'){
 const b=btn(text,css,fn);b.prepend(iconEl(icon));return b
}
function wishHeader(){
 const head=pageTitle('משאלות');
 const add=dockBtn('plus','הוספה למשאלות או למשימות',()=>presentWishView({view:'new'}),'pearl');
 head.append(add);
 page.append(dockChoices('wishPage',wishTabs,'תצוגת משאלות','wishSwitch',()=>wishTab,changeWishTab,'view'))
}
function workStatus(w){
 if(w.done)return w.id==='table'?'השינוי אושר':w.task?'בוצעה':'הושלמה';
 return w.id==='table'?'ממתינה לאישור המסעדה':w.task?'לביצוע':'במעקב'
}
function markWork(w){
 w.done=!w.done;updateLinkedWork(w);renderDock();
 notice(w.done?w.id==='table'?'סימנת שהשינוי אושר':'סומן כהושלם':w.task?'חזרה לביצוע':'חזרה למעקב')
}
function wishCheck(w,full=false,change){
 const label=w.done?'ביטול סימון':w.id==='table'?'קיבלתי אישור':'סימון כהושלם';
 const b=btn(null,full?'wishAction positive':'wishCheck',change||(()=>markWork(w)));
 b.setAttribute('aria-pressed',!!w.done);b.setAttribute('aria-label',label+' · '+w.title);
 if(full||w.done)b.append(iconEl(w.done&&full?'restore':'local'));
 if(full)b.append(label);b.dataset.check=w.id;return b
}
function wishThumb(w){
 const files=workFiles(w),thumb=node('span','wishThumb '+w.group);
 if(w.id==='opal'){const img=new Image();img.src=wishMedia['opal1.jpg'];img.alt='';thumb.append(img)}
 else if(w.task&&w.agent)thumb.append(avatar(chats.find(t=>t.id===w.agent)));
 else thumb.append(iconEl(files[0]?.icon||w.group));
 return thumb
}
function wishRow(w,handlers){
 const row=node('div','wishRow'+(w.done?' completed':''));
 row.setAttribute('data-rt-tile','');
 const b=btn(null,'wishOpen',handlers?.open||(()=>openWish(w)));b.dataset.wish=w.id;
 const info=node('span','wishLines'),name=node('strong','',w.title);name.dir='auto';
 const sub=[w.agent?agentProfiles[w.agent]?.name:'',w.id==='table'&&w.done?'השינוי אושר':w.sub||families[w.group]].filter(Boolean).join(' · ');
 info.append(name,node('small','',sub));b.append(wishThumb(w),info);
 row.append(b);if(!handlers||handlers.change)row.append(wishCheck(w,false,handlers?.change));return row
}
function dinnerCard(w){
 const box=node('div','dinnerCard');
 const art=node('div','dinnerArt');art.innerHTML=`DINNER_ART`;
 const b=btn(null,'dinnerOpen',()=>openWish(w));b.dir='auto';b.dataset.wish=w.id;
 const status=node('span','dinnerState',workStatus(w));status.prepend(iconEl('watchTime'));
 b.append(art,status,node('strong','',w.title),node('span','dinnerSub',w.sub));
 const more=node('span','dinnerMore','פרטי ההזמנה');more.prepend(iconEl('next'));b.append(more);
 box.append(b);return box
}
function workList(){
 const isTask=wishTab==='tasks';
 if(!isTask)page.append(dockChoices('wishes',{all:'הכול',...families},'סוג המשאלה','wishFilters',()=>wishType,value=>{wishType=value;renderDock()}));
 const list=pageList();
 const entries=desk.wishes.filter(w=>!!w.task===isTask&&(isTask||wishType==='all'||w.group===wishType));
 pageCollections.wishes.publish(list,entries);
 const table=entries.find(w=>w.id==='table'&&!w.done);
 if(table)list.append(dinnerCard(table));
 for(const finished of [false,true]){
  const items=entries.filter(w=>w!==table&&!!w.done===finished);
  if(!items.length)continue;
  const group=sectionTitle(finished?(isTask?'היסטוריית משימות':'הושלמו'):(isTask?'לביצוע':table?'עוד במעקב':'במעקב'));
  group.append(node('span','totalWishes',items.length));list.append(group);
  for(const w of items)list.append(wishRow(w))
 }
 if(!entries.length){
  const empty=node('div','empty');
  empty.append(iconEl('agents'),node('div','','אין משאלות מהסוג הזה'),btn('הוספת משאלה','',()=>presentWishView({view:'new'})));list.append(empty)
 }
 if(isTask)list.append(node('p','taskNote','משימה שדורשת אישור אפשר להעביר למעקב דרך פרטי המשימה.'))
}
function sourceChat(w){
 const t=chats.find(c=>c.id===w.agent);if(!t)return null;
 const post=t.posts.find(m=>m.wishId===w.id);
 return actionButton('לצ׳אט עם '+t.name,'bubble',()=>jumpChat(t.id,post),'wishAction')
}
function updateLinkedWork(w){
 rememberDesk();
 const post=active?.posts.find(p=>p.wishId===w.id);
 if(post)refreshWishLink(post)
}
function changeWorkKind(w){
 w.task=!w.task;updateLinkedWork(w);wishType='all';
 changeWishTab(w.task?'tasks':'wishes');notice(w.task?'הועבר למשימות':'נוסף למעקב')
}
function workDetail(w){
 const head=pageTitle(w.task?'פרטי המשימה':'פרטי המשאלה');
 if(wishTrail.at(-1)?.fromChat)head.querySelector('button').setAttribute('aria-label','חזרה לצ׳אט');
 const list=pageList(),top=node('div','wishDetail');
 const title=node('h3','',w.title);title.dir='auto';
 const status=node('span','workState'+(w.done?' ready':''),workStatus(w));status.prepend(iconEl(w.done?'local':'watchTime'));
 const meta=node('div','workMeta');meta.append(status,node('span','',families[w.group]));
 top.append(meta,title);
 if(w.sub)top.append(node('p','',w.sub));
 if(w.note&&!(w.done&&w.id==='table'))top.append(node('p','workNote',w.note));
 list.append(top);
 const files=workFiles(w);
 if(files.length){
  list.append(sectionTitle('מה נוצר'));
  if(files[0].type==='app')list.append(appTile(files[0]));
  else list.append(mediaGrid(files,true));
 }
 const actions=node('div','workActions');
 if(!w.done)actions.append(wishCheck(w,true));
 const chat=sourceChat(w);if(chat)actions.append(chat);
 if(w.done)actions.append(wishCheck(w,true));
 actions.append(actionButton(w.task?'העברה למעקב':'העברה למשימות','moveWish',()=>changeWorkKind(w),'wishAction plain'));
 list.append(actions);
 if(w.id==='table')list.append(node('p','taskNote','הזמנה לדוגמה. הסימון נשמר כאן בלבד.'))
}
function newWork(){
 pageTitle('הוספה');
 const list=pageList(),form=node('form','workForm');
 const title=node('input');title.maxLength=100;title.required=true;title.placeholder='מה לעשות בשבילך?';title.dir='auto';
 let kind=wishTab==='tasks'?'tasks':'wishes';
 const help=node('p','taskNote');
 function choose(next){
  kind=next;
  help.textContent=kind==='tasks'?'פעולה קצרה שתישמר ברשימת המשימות.':'נשארת במעקב עד לסימון ההשלמה.';
  form.querySelectorAll('.workKind button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.choice===kind))
 }
 // This selector changes a draft. Keep it outside the local view port.
 const kinds=node('div','workKind');
 kinds.setAttribute('role','group');kinds.setAttribute('aria-label','אופן המעקב');
 for(const [key,text] of [['wishes','משאלה למעקב'],['tasks','משימה מהירה']]){
  const option=btn(text,'',()=>{choose(key);option.focus({preventScroll:true})});
  option.dataset.choice=key;option.setAttribute('aria-pressed',kind===key);kinds.append(option)
 }
 const label=(caption,input)=>{const el=node('label','',caption);el.append(input);return el};
 const select=options=>{
  const s=node('select');
  for(const [k,text] of Object.entries(options))s.add(new Option(text,k));
  return s
 };
 const group=select(families),agent=select({none:'ללא סוכן',...Object.fromEntries(Object.entries(agentProfiles).map(([k,v])=>[k,v.name]))});
 group.value=wishType==='all'||kind==='tasks'?'personal':wishType;
 const add=actionButton('שמירה','local',null,'wishAction positive');add.type='submit';add.disabled=true;
 title.oninput=()=>add.disabled=!title.value.trim();
 form.append(kinds,help,label('בקשה',title),label('סוג',group),label('שיוך לסוכן',agent),add,node('p','taskNote','הדגמה מקומית. השיוך יוסיף את הבקשה לצ׳אט לדוגמה בלבד.'));
 list.append(form);choose(kind);
 form.onsubmit=e=>{
  e.preventDefault();if(!title.value.trim())return;
  const w={title:title.value.trim(),id:crypto.randomUUID(),group:group.value,task:kind==='tasks'};
  desk.wishes.unshift(w);
  const t=chats.find(c=>c.agent&&c.id===agent.value);
  if(t){
   w.agent=t.id;
   const msg={mine:true,local:true,text:w.title,at:Date.now(),wishId:w.id};
   t.posts.push(msg);t.archived=false;chats.splice(chats.indexOf(t),1);chats.unshift(t);
   if(active===t){addPost(msg);stream.scrollTop=stream.scrollHeight}
   saveChat();makeList()
  }
  rememberDesk();wishType='all';changeWishTab(kind);
  notice(kind==='tasks'?'המשימה נוספה':'המשאלה נוספה למעקב')
 }
}
function appTile(a){
 const tile=btn(null,'appTile '+a.id,()=>openAsset(a));tile.dataset.asset=a.id;
 const text=node('span','wishLines');text.append(node('strong','',a.title),node('small','',a.summary));
 const open=node('span','openMini','פתיחה');
 tile.append(iconEl(a.icon,'tileIcon'),text,open);return tile
}
function appsList(){
 const list=pageList();
 list.append(sectionTitle('האפליקציות שלי'));
 for(const a of creations)if(a.type==='app')list.append(appTile(a))
}
function mediaGrid(files,mini=false){
 const grid=node('div','mediaGrid'+(mini?' miniGrid':''));
 for(const a of files){
  const video=a.type==='video',card=btn(null,'artTile',()=>openAsset(a));card.dataset.asset=a.id;
  card.setAttribute('aria-label',(video?'סרטון':'תמונה')+' · '+a.title);
  const img=new Image();img.alt='';img.src=wishMedia[video?'poster.jpg':a.file];card.append(img);
  if(video){
   const duration=node('span','playTime','0:06');duration.prepend(iconEl('playFilm'));card.append(duration)
  }
  if(!mini)card.append(node('span','mediaCaption',a.title));
  grid.append(card)
 }
 return grid
}
function galleryList(){
 page.append(dockChoices('media',{all:'הכול',image:'תמונות',video:'סרטונים'},'סוג המדיה','wishFilters',()=>mediaType,value=>{mediaType=value;renderDock()}));
 const list=pageList(),files=creations.filter(a=>a.type!=='app'&&(mediaType==='all'||a.type===mediaType));
 list.append(mediaGrid(files))
}
function showSource(list,a){
 const w=workFor(a.wish),b=actionButton((w.task?'למשימה':'למשאלה')+' · '+w.title,'agents',()=>openWish(w),'wishAction originWork');
 list.append(b)
}
function viewFile(a){
 const header=pageTitle(a.title);
 const download=node('a','icon mini');download.href=wishMedia[a.file];download.download='Ginie-'+a.file;
 download.setAttribute('aria-label','הורדה למכשיר');download.append(iconEl('saveFile'));header.append(download);
 const list=pageList(),isVideo=a.type==='video',file=node(isVideo?'video':'img','wishPreview');
 if(isVideo){
  file.controls=true;file.muted=true;file.loop=true;file.playsInline=true;file.poster=wishMedia['poster.jpg'];
  file.setAttribute('aria-label',a.title);
 }else file.alt=a.title;
 file.src=wishMedia[a.file];list.append(file);showSource(list,a);
 if(isVideo&&!reduced.matches)file.play().catch(()=>{})
}
function packingApp(a){
 pageTitle(a.title);
 const bar=progressFor(desk.pack);bar.classList.add('packState');page.append(bar);
 entryInput('הוספת פריט לתיק','packing',v=>desk.pack.items.unshift([v,0]));
 const list=pageList();desk.pack.items.forEach((item,i)=>list.append(checkpoint(item,i)));showSource(list,a)
}
function billApp(a){
 pageTitle(a.title);
 const list=pageList(),form=node('div','workForm billForm'),out=node('output','billOut'),small=node('small');
 const fields=[];
 for(const [key,label,min,max] of [['total','חשבון בשקלים',0,1000000],['tip','טיפ באחוזים',0,100],['people','סועדים',1,999]]){
  const field=node('input');field.type='number';field.min=min;field.max=max;field.step=key==='people'?1:'0.01';field.required=true;
  field.inputMode=key==='people'?'numeric':'decimal';field.value=desk.bill[key];
  field.name=key;field.oninput=updateBill;fields.push(field);
  const l=node('label','',label);l.append(field);form.append(l)
 }
 const money=n=>n.toLocaleString('he-IL',{style:'currency',currency:'ILS'});
 function updateBill(){
  if(!fields.every(f=>f.validity.valid)){out.textContent='—';small.textContent='צריך למלא סכום, אחוז טיפ ומספר סועדים תקינים.';return}
  const [total,tip,people]=fields.map(f=>Number(f.value));
  const final=total*(1+tip/100);
  out.textContent=money(final/people);small.textContent='סה״כ כולל טיפ · '+money(final);
  for(const field of fields)desk.bill[field.name]=field.value;
  rememberDesk()
 }
 const total=node('div','perPerson');total.append(node('span','','לכל סועד'),out,small);
 list.append(total,form);showSource(list,a);updateBill()
}
function renderWishes(){
 if(detail){
  if(detail.view==='new')return newWork();
  if(detail.view==='record')return workDetail(detail.w);
  const a=detail.asset;
  return a.id==='pack'?packingApp(a):a.id==='share'?billApp(a):viewFile(a)
 }
 wishHeader();
 if(wishTab==='apps')return appsList();
 if(wishTab==='library')return galleryList();
 workList()
}
