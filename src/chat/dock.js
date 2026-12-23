// Dock destinations share the phone's glass, voice strip and home gesture.
const dockKeys=[...by('appDock').querySelectorAll('[data-dock]')], page=by('dockPage');
// A shorter visual viewport while editing a dock page is the mobile web
// keyboard. Account for viewport panning, and ignore ordinary zoom/resize.
function syncDockKeyboard(){
 if(stage.deviceLayout)return;
 const v=window.visualViewport;
 const typing=innerWidth<=820&&v&&innerHeight-v.height*v.scale>50&&
  stage.classList.contains('in-chat')&&!glass.matches('.thread[data-page=chat]')&&
  document.activeElement?.matches('#glass :is(input,textarea)');
 if(typing){
  const r=stage.getBoundingClientRect(),ratio=r.width/W;
  const dock=keyboardDock(Math.min(r.height,v.offsetTop+v.height-r.top)/ratio);
  stage.style.setProperty('--dock-edge',dock*ratio+'px');
  stage.style.setProperty('--dock-list-height',(dock-threadGap)+'px')
 }else if(stage.hasAttribute('data-dock-ime')){
  stage.style.removeProperty('--dock-edge');
  stage.style.removeProperty('--dock-list-height')
 }
 stage.toggleAttribute('data-dock-ime',!!typing)
}
glass.addEventListener('focusin',syncDockKeyboard);
glass.addEventListener('focusout',syncDockKeyboard);
const pageTitles={chat:'צ׳אט',wishes:'משאלות',projects:'פרויקטים',calls:'שיחות',beta:'בטא'};
function syncDockLabels(){
 const english=stage.dir==='ltr';
 by('appDock').setAttribute('aria-label',english?'Main navigation':'ניווט ראשי');
 for(const button of dockKeys){
  const key=button.dataset.dock;
  button.querySelector('span').textContent=english?key[0].toUpperCase()+key.slice(1):pageTitles[key]
 }
}
syncDockLabels();
new MutationObserver(syncDockLabels).observe(stage,{attributes:true,attributeFilter:['dir']});
const opalColors=['#92f3e7','#cdb8ff','#ffccac','#91cfff'];
Object.assign(lineArt,{
 incoming:'M19 5 5 19m0-10v10h10',
 outgoing:'M5 19 19 5M9 5h10v10',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10v.4',
 missed:'M20 6 12 14 4 6m0 7V6h7'
});
const demoState={
 projects:[
  {title:'סוף שבוע בצפון',link:'trip',items:[['לבחור מסלול ליד הנחל',1],['לסגור מקום לינה',1],['לארגן רשימת ציוד',1],['לחלק רכבים',0],['לעדכן את כולם בקבוצה',0]]},
  {title:'עיצוב האפליקציה',link:'ella',items:[['לבחור צבעים',1],['להכין סקיצה למסך הבית',1],['לעבור על התנועה של הפס',1],['לשלוח ליעל לבדיקה',0]]},
  {title:'ארוחת שישי',link:'family',items:[['לתאם שעה עם המשפחה',1],['לקנות מצרכים',0],['להכין קינוח',0]]}
 ],
 wishes:null
};
const memoryKey='nima.dock.v1';
let desk=demoState,tab='chat',detail=null;
const scrollPlaces={},partialInputs=new Map();
try{
 const saved=JSON.parse(sessionStorage.getItem(memoryKey));
 if(saved&&Array.isArray(saved.projects)&&Array.isArray(saved.wishes))desk=saved
}catch{}
function rememberDesk(){try{sessionStorage.setItem(memoryKey,JSON.stringify(desk))}catch{}}
function dockBtn(icon,title,fn,cls=''){
 const b=btn(null,'icon '+cls,fn);b.setAttribute('aria-label',title);b.innerHTML=graphic(icon);return b
}
// The app owns these routes and capabilities. No names, chat identifiers,
// list records or user-authored keys can become a style namespace.
// Only a host adapter can grant a dimension. No selectors, arbitrary
// expressions, record keys, free text or per-instance names in this API.
const pageCollections=(()=>{
 // Only the static UI dictionary below is eligible for voice vocabulary.
 const create=(domain,dimensions)=>visualCollection({domain,dimensions,host:page,
  terms:Object.fromEntries(Object.entries(dimensions).map(([key,d])=>[key,
   Object.entries(d.labels).map(([value,labels])=>value+' = '+labels[0]).join(', ')])),
  local:(he,en)=>stage.dir==='ltr'?en:he})
 return {
  calls:create('calls',{
   direction:{title:['שיחות לפי סוג','Calls by direction'],labels:{
    incoming:['נכנסות','Incoming'],outgoing:['יוצאות','Outgoing'],
    missed:['לא נענו','Missed'],declined:['נדחו','Declined']},
    project:e=>e.direction},
   medium:{title:['אופן השיחה','Call format'],labels:{audio:['קול','Voice'],video:['וידאו','Video']},
    project:e=>e.video?'video':'audio'}
  }),
  wishes:create('work',{
   status:{title:['מצב הביצוע','Work status'],labels:{pending:['לביצוע','Pending'],done:['הושלמו','Done']},
    project:w=>w.done?'done':'pending'},
   category:{title:['לפי קטגוריה','By category'],labels:{
    booking:['הזמנות','Bookings'],art:['יצירה','Creative'],plan:['תכנון','Planning'],personal:['אישי','Personal']},
    project:w=>Object.hasOwn(families,w.group)?w.group:'personal'}
  }),
  projects:create('projects',{
   progress:{title:['מצב הפרויקטים','Project progress'],labels:{
    empty:['בלי משימות','Empty'],open:['בתהליך','Open'],complete:['הושלמו','Complete']},
    project:p=>!p.items.length?'empty':p.items.every(item=>item[1])?'complete':'open'}
  })
 }
})()
const localFilters=new WeakSet()
function localFilter(group,staticChoices){
 localFilters.add(group)
 if(staticChoices)visualStrips.declare(group,staticChoices)
 return group
}
// Only for host-owned choices whose effect is confined to the current page.
// Manual-only forms, destinations and data-driven rows use ordinary buttons.
function dockChoices(family,options,label,css,read,change,kind='filter'){
 const owner=tab;
 return localAppActions.picker({host:page,family,options,label,css,read,change,kind,
  allowed:()=>currentVisualPage()?.key===owner&&
   !page.querySelector('input:focus,textarea:focus,[contenteditable]:focus,audio,video')&&
   !(owner==='calls'&&(window.waChat?.live||typeof window.GenieHost?.callRec==='function'))})
}
function currentVisualPage(){
 if(page.hidden||!page.isConnected||detail!==null||tab==='chat'||glass.dataset.page!==tab||
    !Object.hasOwn(pageTitles,tab)||!dockKeys.some(b=>b.dataset.dock===tab))return null
 return {root:page,key:tab,collection:pageCollections[tab]}
}
function keepVisualPage(e){
 if(e.target===page.querySelector(':scope > form.newEntry input'))return true
 const b=e.target.closest?.('button[aria-pressed]')
 if(b&&b.parentElement?.parentElement===page&&(localFilters.has(b.parentElement)||localAppActions.owns(b.parentElement)))return true
 return e.type==='pointerdown'&&page.contains(e.target)&&!!e.target.closest?.('.pageList')
}
function pageTitle(title){
 const bar=node('div','titlebar'),head=node('h2','',title);
 bar.append(dockBtn('next',detail!==null?'חזרה לרשימה':'חזרה לצ׳אט',dockBack,'next'),head);
 bar.setAttribute('role','banner');page.append(bar);page.setAttribute('aria-label',title);return bar
}
function entryInput(title,key,submit){
 const form=node('form','newEntry'),input=node('input');
 input.placeholder=title;input.maxLength=85;input.autocomplete='off';input.dir='auto';input.value=partialInputs.get(key)||'';
 input.setAttribute('aria-label',title);
 const add=dockBtn('plus',title,null,'pearl');add.type='submit';
 input.oninput=()=>{partialInputs.set(key,input.value);add.disabled=!input.value.trim()};
 input.oninput();
 form.onsubmit=e=>{e.preventDefault();const v=input.value.trim();if(!v)return;partialInputs.delete(key);submit(v);rememberDesk();renderDock()};
 form.append(input,add);page.append(form);return input
}
function pageList(){const list=node('div','scroll pageList');list.setAttribute('data-visual-private','');page.append(list);return list}
function sectionTitle(text){return node('h3','pageSection',text)}
function checkpoint(item,kind){
 const b=btn(null,'entryRow'+(item[1]?' done':''),()=>{
  item[1]=+!item[1];rememberDesk();
  const y=page.querySelector('.pageList').scrollTop;
  renderDock();page.querySelector('.pageList').scrollTop=y;
  page.querySelector('[data-check="'+kind+'"]')?.focus({preventScroll:true})
 });
 b.dataset.check=kind;b.setAttribute('aria-pressed',!!item[1]);
 const check=node('span','checkMark');
 if(item[1])check.innerHTML=graphic('local');
 const text=node('span','entryText',item[0]);text.dir='auto';
 b.append(check,text);return b
}
function progressFor(p){
 const done=p.items.filter(a=>a[1]).length;
 const totals=node('div','projectState'),bar=node('div','projectBar'),fill=node('i');
 fill.style.width=(p.items.length?100*done/p.items.length:0)+'%';
 bar.append(fill);totals.append(bar,node('span','',p.items.length?done+' מתוך '+p.items.length:'עדיין אין משימות'));
 return totals
}
function jumpChat(id,match=null){
 const contact=chats.find(c=>c.id===id);
 if(!contact)return;
 switchDock('chat',true);setMode('inbox');openRoom(contact,match)
}
function jumpButton(id){
 const contact=chats.find(c=>c.id===id);
 const b=btn('לצ׳אט עם '+contact.name,'contactAction',()=>jumpChat(id));b.prepend(iconEl('bubble'));return b
}
ORBIT_PROJECT
function renderProjects(){
 if(detail===orbitProject){
  pageTitle('Genie Chat');
  orbitProject.start(pageList(),true);
  return
 }
 if(detail!==null){
  const p=desk.projects[detail];pageTitle(p.title);
  const bar=progressFor(p);bar.classList.add('projectForm');bar.style.margin='5px 0 14px';page.append(bar);
  entryInput('הוספת משימה',p,v=>p.items.push([v,0]));
  const list=pageList();p.items.forEach((item,i)=>list.append(checkpoint(item,i)));
  if(p.link)list.append(jumpButton(p.link));
  return
 }
 pageTitle('פרויקטים');
 entryInput('שם הפרויקט החדש','projects',title=>{desk.projects.unshift({title,items:[]});detail=0});
 const list=pageList();
 pageCollections.projects.publish(list,desk.projects);
 orbitProject.start(list,false);
 desk.projects.forEach((p,i)=>{
  list.append(projectCard(p,i,()=>{detail=i;renderDock()}));
  const next=p.items.findIndex(x=>!x[1]);
  if(glass.dataset.edition==='B'&&next>=0)list.append(checkpoint(p.items[next],i))
 })
}
function projectCard(p,i,show){
   const folder=by('appDock').querySelector('[data-dock=projects] svg');
   const item=btn(null,'projectBox',show);item.style.setProperty('--accent',opalColors[i%4]);
   item.setAttribute('data-rt-tile','');
   const label=node('div','projectLabel'),file=node('span','projectSymbol');
   const svg=folder.cloneNode(true);svg.classList.add('dockSymbol');file.append(svg);
   const left=iconEl('next','projectArrow');left.style.transform='scaleX(-1)';
   const title=node('strong','',p.title);title.dir='auto';
   label.append(file,title,left);item.append(label,progressFor(p));return item
}
WISH_UI
CALL_UI
function renderDock(){
 window.genieRealtime?.syncPage?.();
 orbitProject.stop();releaseCallAudio();page.replaceChildren();
 if(tab==='beta')return window.genieBeta?.render();
 if(tab==='projects')renderProjects();
 if(tab==='wishes')renderWishes();
 if(tab==='calls')renderCalls()
}
function dockBack(){
 if(tab==='projects'&&detail===orbitProject&&orbitProject.back())return true;
 if(tab==='calls'&&detail?.callRec)return callRec.back();
 if(tab==='chat')return false;
 if(tab==='beta'&&window.genieBeta?.back())return true;
 if(tab==='wishes'&&detail!==null){backWish();return true}
 if(detail!==null){detail=null;renderDock()}
 else switchDock('chat');
 return true
}
function switchDock(next,home=false){
 if(window.genieBeta?.onDock(next,home))return;
 window.chatSelection?.resetSwipe();
 if(!pageTitles[next]||(next==='beta'&&!window.genieBeta))return;
 if(next!=='chat')dismissChatExtras();
 if(!by('utilities').hidden&&by('floatPill').hidden)leaveWidgetInPlace();
 if(!by('dictationBar').hidden)endDictation();
 if(!home&&document.activeElement?.closest('#glass .glass-content'))document.activeElement.blur();
 const was=tab;
 if(was==='calls'&&(was!==next||detail!==null||home))releaseCallAudio();
 const list=page.querySelector('.pageList');
 if(list&&detail===null)scrollPlaces[tab]=list.scrollTop;
 if(was==='beta'){if(next==='beta'&&!home)window.genieBeta?.reset();else window.genieBeta?.leave()}
 if(was==='wishes'){stopMedia();wishTrail=[]}
 if(home&&active)leaveRoom();
 if(was===next&&!home){
  if(next==='beta'){renderDock();return}
  if(next==='chat'){if(active)leaveRoom();else if(mode!=='inbox')setMode('inbox');else box.scrollTop=0}
  else if(detail!==null){detail=null;renderDock()}
  else if(list)list.scrollTop=0;
  return
 }
 hideMenu();hideEmojis();by('picture').hidden=by('notice').hidden=true;
 if(was==='projects')orbitProject.stop();
 tab=next;detail=null;glass.dataset.page=tab;
 const chat=tab==='chat';
 by('inbox').hidden=by('room').hidden=!chat;page.hidden=chat;
 window.genieRealtime?.syncPage?.();
 by('inbox').inert=!chat||!!active;by('room').inert=!chat||!active;
 dockKeys.forEach(button=>{
  if(button.dataset.dock===next){
    button.setAttribute('aria-current','page');
  }else button.removeAttribute('aria-current')
 });
 if(!chat){
  renderDock();const area=page.querySelector('.pageList');if(area)area.scrollTop=scrollPlaces[tab]||0
 }else if(active){restoreNote(active);requestAnimationFrame(()=>{if(active&&tab==='chat')updateDraft()})}
}
for(const button of dockKeys)button.onclick=()=>switchDock(button.dataset.dock);
if(window.genieLab&&typeof createBetaHub==='function')window.genieBeta=createBetaHub();
