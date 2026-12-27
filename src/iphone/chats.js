// Runs in the shared Genie Chat closure in the installed web edition.
window.genieIphone=(()=>{
 const l=inboxLabel,deskKey='genie.iphone.desk.v1';
 const notes={id:'iphone-notes',personal:true,name:'',posts:[],unread:0};
 const pending=new Map();
 let writes=0;
 let started=false,db,ready,draftTimer,photo,priorMedia=new Set();
 const failed=()=>notice(l('לא ניתן לשמור במכשיר הזה','Couldn’t save on this device'));
 function saveDesk(){
  try{localStorage.setItem(deskKey,JSON.stringify(desk))}catch{failed()}
 }
 // WebKit can stall an IndexedDB transaction on temporary picker Files.
 // Resolve the bytes before starting the transaction and keep the media
 // and its timeline entry in the same commit.
 function keepFile(id,file){
  pending.set(id,null);
  file.arrayBuffer().then(bytes=>{
   pending.set(id,{bytes,type:file.type});saveNotes()
  }).catch(()=>{pending.delete(id);failed()})
 }
 function saveNotes(draftOnly=false){
  if(active===notes)window.genieWide?.refresh();
  // Hold the timeline until its files are ready. Text drafts are stored
  // separately and can still be committed while the picker is reading.
  if(!draftOnly&&[...pending.values()].some(item=>!item))return;
  clearTimeout(draftTimer);draftTimer=0;
  if(!db||!chats.includes(notes))return;
  const {posts,draft,draftAt,draftSentAt,fav,archived,unread}=notes;
  let tx;
  try{
   tx=db.transaction('journal','readwrite');
   const store=tx.objectStore('journal');
   writes++;
   for(const name of ['complete','abort'])tx.addEventListener(name,()=>writes--,{once:true});
   tx.onabort=failed;
   store.put({draft,draftAt,draftSentAt,fav,archived,unread},'state');
   if(draftOnly)return;
   // Edits, reactions and listen-once playback can all change the same
   // post in place. Only a draft-only write can omit the timeline.
   store.put(posts,'posts');
   const sent=new Set(pending.keys()),removed=new Set(),media=new Set();
   for(const post of posts){
    const id=post.upload||post.note;
    if(id&&!(post.played&&post.once))media.add(id)
   }
   // A post may have disappeared while its first transaction is still
   // committing. Its key won't be in priorMedia until that commit finishes.
   for(const id of sent){
    if(media.has(id))store.put(pending.get(id),id);
    else removed.add(id)
   }
   for(const id of priorMedia)if(!media.has(id))removed.add(id);
   for(const id of removed)store.delete(id);
   tx.oncomplete=()=>{
    for(const id of sent)pending.delete(id);
    for(const id of removed){
     const cache=recordings.has(id)?recordings:localPhotos;
     if(cache.has(id)){URL.revokeObjectURL(cache.get(id));cache.delete(id)}
    }
    priorMedia=media
   }
  }catch{
   // A synchronous clone failure won't abort earlier puts automatically.
   if(!tx)return failed();
   try{tx.abort()}catch{failed()}
  }
 }
 function draftChanged(flush){
  clearTimeout(draftTimer);
  if(flush)saveNotes(true);else draftTimer=setTimeout(()=>saveNotes(true),240)
 }
 function flushDraft(){if(draftTimer)saveNotes(true)}
 function journal(){
  return new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-iphone-notes-v1',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('journal');
   req.onerror=req.onblocked=reject;
   req.onsuccess=()=>{
    const database=req.result;
    database.onversionchange=()=>{database.close();db=null};
    const tx=database.transaction('journal'),store=tx.objectStore('journal');
    const state=store.get('state'),history=store.get('posts');
    tx.onabort=reject;
    history.onsuccess=()=>{
     for(const post of history.result||[]){
      const id=post.upload||post.note;
      if(!id||priorMedia.has(id)||post.once&&post.played)continue;
      priorMedia.add(id);
      const file=store.get(id);
      file.onsuccess=()=>{
       const data=file.result;
       if(data?.bytes instanceof ArrayBuffer){
        const blob=new Blob([data.bytes],{type:data.type});
        (post.note?recordings:localPhotos).set(id,URL.createObjectURL(blob))
       }
      }
     }
    };
    tx.oncomplete=()=>{
     db=database;
     if(state.result){
      Object.assign(notes,state.result,{posts:history.result||[]});
      chats.push(notes);if(!active)makeList()
     }
     resolve()
    }
   }
  })
 }
 async function openNotes(){
  await ready;
  if(!db)return failed();
  if(!chats.includes(notes))chats.push(notes);
  openRoom(notes)
 }
 function syncDirect(){
  const old=new Map(chats.filter(t=>t.direct).map(t=>[t.id,t]));
  const next=(window.genieDirect?.rows?.()||[]).map(row=>Object.assign(old.get(row.id)||{},row,{direct:true}));
  chats=[...chats.filter(t=>!t.direct),...next];
  if(!active||window.genieWide?.enabled())makeList()
 }
 function direct(){return window.genieDirect?.open}
 const connect=()=>window.agentPeer.connect();
 const channels=()=>window.chatFeeds.sources();
 function decorate(){
  if(!started)return;
  window.genieWide?.sync();
  if(active&&!window.genieWide?.enabled()||search.value.trim())return;
  const empty=chatRows.querySelector('.empty');
  if(mode==='new'){
   if(!inboxMain.allows('genie'))return;
   const add=(icon,title,handler)=>{
    const entry=btn(null,'contact feedConnect',handler);
    entry.append(iconEl(icon,'face'),node('strong','',title),iconEl('next','gcForward'));
    chatRows.append(entry)
   };
   empty?.remove();
   if(!inboxMain.composeSource&&chatKind!=='agents')add('people',l('אנשי קשר','Contacts'),()=>window.geniePeople.open());
   if(!inboxMain.composeSource&&chatKind!=='people')add('agents',window.genieLocalCodex.name,()=>window.genieLocalCodex.open());
   if(direct())add('bubble',l('מג׳יני לג׳יני','Genie to Genie'),()=>window.genieDirect.open());
   if(![...chatRows.children].some(row=>row.chatPerson===notes))add('write',notes.name,openNotes);
   if(!inboxMain.composeSource)add('sourceGear',l('ערוצים וחיבורים','Channels and connections'),channels);
   return
  }
  if(!empty||mode!=='inbox'||filter!=='all'||!['main','agents','genie'].includes(inboxMain.active))return;
  const agents=chatKind==='agents',people=chatKind==='people'||inboxMain.active==='genie';
  const welcome=node('div','iphoneWelcome');
  welcome.append(iconEl('bubble','iphoneMark'),node('strong','',l('השיחות שלך בג׳יני','Your chats in Genie')));
  function action(id,label,handler,primary=false){
   const b=btn(label,primary?'iphonePrimary':'',handler);
   b.dataset.action=id;welcome.append(b)
  }
  if(direct()&&!agents)action('bubble',l('מג׳יני לג׳יני','Genie to Genie'),()=>window.genieDirect.open(),true);
  if(!people)action('agents',l('חיבור לסוכן שלי','Connect an agent'),connect,agents||!direct());
  if(!agents)action('write',notes.name,openNotes);
  action('settings',l('התראות והרשאות','Notifications and permissions'),()=>window.geniePermissions.open());
  window.genieWide?.enhance(welcome);empty.replaceWith(welcome)
 }
 function calls(){
  if(window.waChat?.live)return window.waChat.callsPanel();
  pageTitle(l('שיחות','Calls'));
  const empty=node('div','empty');
  empty.append(iconEl('phone'),node('div','',l('חברו את WhatsApp כדי לראות את יומן השיחות','Connect WhatsApp to see your call history')),
   node('small','',l('שיחות קוליות אינן זמינות בגרסת הדפדפן','Voice calls are unavailable in the web edition')),
   btn(l('חיבור ל־WhatsApp','Connect WhatsApp'),'pearl',()=>{switchDock('chat',true);window.genieWelcome.open()}));
  pageList().append(empty)
 }
 function language(lang){
  const html=document.documentElement;
  html.lang=lang;
  stage.dir=html.dir=lang==='he'?'rtl':'ltr';
  Object.assign(wishTabs,{wishes:l('למעקב','Tracked'),tasks:l('משימות','Tasks')});
  Object.assign(families,{booking:l('הזמנות','Booking'),art:l('יצירה','Creative'),plan:l('תכנון','Plans'),personal:l('אישי','Personal')});
  notes.name=l('הפתקים שלי','Personal notes');
  window.genieWide?.labels();
  by('inboxMore').setAttribute('aria-label',l('אפשרויות נוספות','More options'));
  by('leaveRoom').setAttribute('aria-label',l('חזרה','Back'));
  by('roomMore').setAttribute('aria-label',l('אפשרויות נוספות','More options'))
 }
 function switchLanguage(){
  const lang=l('en','he');
  try{localStorage.setItem('genie.iphone.locale',lang)}catch{failed()}
  language(lang);setMode('inbox')
 }
 function options(){
  popMenu(by('inboxMore'),[
   ...iphoneAppearance.options(),
   ['settings',l('הרשאות והתראות','Permissions and notifications'),()=>window.geniePermissions.open()],
   ['updates',l('גרסאות ועדכונים','Releases'),()=>window.genieReleases.open()],
   ...(iphoneAppearance.inspect?[['layer',l('מצב פיתוח','Dev Mode'),iphoneDevView.show]]:[]),
   searchAppearanceItem(),
   ['people',l('בורר שיחות','Chat selector'),kindGlass.settings],
   ['photo',mediaStorage.name(),mediaStorage.open],
   realtimeOption(),
   ['people',l('אנשי קשר','Contacts'),()=>window.geniePeople.open()],
   ['bubble',l('ערוצים וחיבורים','Channels and connections'),channels],
   ...window.waChat.menuItems(),
   ...(direct()?[['bubble',l('מג׳יני לג׳יני','Genie to Genie'),()=>window.genieDirect.open()]]:[]),
   ['agents',window.genieLocalCodex.name,()=>window.genieLocalCodex.open()],
   ['agents',l('חיבור לסוכן שלי','Connect an agent'),connect],
   ['write',notes.name,openNotes],
   ['sourceGear',l('English','עברית'),switchLanguage],
   unifiedSwitch(),
   ...(superLists.canOpen()?[['layer','SuperLists',()=>superLists.open(by('inboxMore'))]]:[]),
   ...receiptPrivacy.controls(),...markReadItem(),
   ['archive',l('ארכיון','Archive'),()=>setMode('archive')]
  ])
 }
 function viewport(){
  const probe=node('div','iphoneInsets');document.body.append(probe);
  const v=window.visualViewport,ios='standalone' in navigator||/iPhone|iPad|iPod/.test(navigator.userAgent);
  let raf=0,last='',settle;
  function fit(){
   raf=0;
   // The app shell never scrolls. WebKit can still pan the document to
   // reveal a focused field after we've already lifted it above the IME.
   // Leave pinch zoom and the nested history, editor and list scrolls alone.
   const unzoomed=v&&Math.abs(v.scale-1)<.001;
   if(ios&&v&&!unzoomed&&last)return;
   if(ios&&unzoomed&&window.scrollY)window.scrollTo(0,0);
   const s=getComputedStyle(probe),inset=side=>parseFloat(s['padding'+side])||0;
   const left=inset('Left'),right=inset('Right'),top=inset('Top'),bottom=inset('Bottom');
   const wide=window.genieWide.enabled();
   // A Home Screen app can resume short by the safe insets, or resize
   // *all* three measurements when the keyboard opens. Keep the original
   // canvas and lift controls just once in either viewport model.
   const fixed=ios&&unzoomed?probe.getBoundingClientRect():null;
   const viewportHeight=Math.max(innerHeight,unzoomed?v.height:0,fixed?.height||0);
   const threshold=Math.max(55,top+bottom+1);
   let screenHeight=viewportHeight,fullPhone=false;
   const installed=fixed&&!wide&&window.genieInstall.standalone();
   const editing=document.activeElement?.matches('textarea:read-write,input:read-write,[contenteditable=true]');
   if(installed){
    const full=screen.width===innerWidth?screen.height:screen.height===innerWidth?screen.width:0;
    // Only infer a resized keyboard on a full-width phone. A short iPad
    // window may be intentional. Ignore stale portrait heights on rotation.
    fullPhone=full>0&&Math.min(innerWidth,full)<500&&(editing||full-viewportHeight<=threshold);
    if(fullPhone)screenHeight=full;
    else if(full>viewportHeight&&full-viewportHeight<=top+bottom+1)screenHeight=full
   }
   const width=innerWidth-left-right,landscape=!wide&&innerWidth>screenHeight;
   const ratio=wide?1:landscape?Math.min(1,width/W):Math.min(1.18,width/W);
   if(ratio<=0)return;
   const typing=!!unzoomed&&v.height>0&&screenHeight-v.height>threshold;
   // Measure the fixed origin independently of the stage's previous offset.
   const pan=typing?Math.max(0,Math.min(v.offsetTop,screenHeight-v.height)):0;
   const y=pan-(fixed?.top||0);
   // Size the root and the stage together before checking the touch surface.
   const root=document.documentElement,homeHeight=fullPhone?screenHeight+'px':'';
   if(root.style.getPropertyValue('--iphone-home-height')!==homeHeight)
    root.style.setProperty('--iphone-home-height',homeHeight);
   const layout=fixed&&!wide?Math.min(screenHeight,root.clientHeight||screenHeight):screenHeight;
   const visible=fixed&&!wide&&screenHeight===viewportHeight&&v.height>0?v.height+v.offsetTop:layout;
   // A cold portrait launch can exclude exactly the status bar from
   // visualViewport even with a full height layout. Rotation removes
   // this discrepancy. Do not treat a keyboard or overlay the same way.
   const statusGap=fullPhone&&!landscape&&!editing&&!typing&&top>0&&
    Math.abs(v.offsetTop)<1&&Math.abs(screenHeight-visible-top)<=1;
   // On Home Screen the root can report the screen minus the status bar
   // even when fixed controls reach the bottom. Keep genuinely short
   // windows inside their touch surface.
   function usableEdge(inset){
    if(typing)return v.height;
    const limit=screenHeight-inset;
    if(statusGap&&document.elementFromPoint(innerWidth/2,limit-1))return limit;
    if(!fullPhone||layout===screenHeight||screenHeight-layout>threshold)return Math.min(layout-inset,visible);
    const reachable=layout>=limit||document.elementFromPoint(innerWidth/2,limit-1);
    return Math.min(reachable?limit:layout,visible<layout?visible:limit)
   }
   const edge=usableEdge(bottom);
   // Only portrait tabs use the compact margin. The row adds 2px
   // below the labels. Editors keep the full safe inset.
   const tabs=installed&&!landscape&&innerWidth<500&&bottom>16?usableEdge(16):edge;
   const signature=[innerWidth,screenHeight,top,bottom,left,right,y,edge,tabs,typing,wide].join('/');
   if(signature===last)return;
   last=signature;
   const pinHistory=stream.scrollHeight-stream.scrollTop-stream.clientHeight<4;
   const height=screenHeight/ratio,head=top/ratio,foot=(screenHeight-edge)/ratio;
   const dock=wide?edge:typing?edge/ratio:tabs/ratio-(landscape?60:bottom?72:80);
   const values={
    '--iphone-screen':screenHeight,'--view-width':width/ratio,'--device-left':left,'--device-right':right,'--device-width':width,
    '--view-height':height,'--content-top':head+(landscape?3:7),'--safe-head':head,
    '--safe-end':foot,'--usable':height-foot-head,'--dock-space':height-dock,'--dock-y':dock*ratio,
    '--inbox-height':wide?edge:Math.max(0,dock-(landscape?9:threadGap)),'--iphone-y':y,'--center-y':(head+height-foot)/2
   };
   for(const [key,value] of Object.entries(values))stage.style.setProperty(key,value+'px');
   stage.style.setProperty('--ratio',ratio);
   stage.deviceLayout={height,head,foot,typing,dock,ratio,landscape,width:width/ratio,
    viewport:{y,height:typing?v.height:screenHeight,top,bottom:typing?0:screenHeight-edge,left,right}};
   window.genieWide.apply(wide);
   stage.classList.toggle('landscape',landscape);stage.toggleAttribute('data-ime',typing);
   stage.dispatchEvent(new CustomEvent('deviceviewport',{detail:{pinHistory}}))
  }
  const schedule=()=>{if(!raf)raf=requestAnimationFrame(fit)};
  // iOS can finish moving the visual viewport without a final resize.
  // Coalesce the animation into one trailing measurement.
  function refit(){
   schedule();
   if(ios){clearTimeout(settle);settle=setTimeout(schedule,400)}
  }
  for(const target of [window,v])target?.addEventListener('resize',refit);
  v?.addEventListener('scroll',refit);
  if(ios){
   window.addEventListener('scroll',refit,{passive:true});
   window.addEventListener('orientationchange',refit);
   window.addEventListener('focus',refit);
   document.addEventListener('focusin',refit);
   document.addEventListener('focusout',refit)
  }
  window.addEventListener('pageshow',refit);
  document.addEventListener('visibilitychange',refit);
  const insets=new ResizeObserver(schedule);
  insets.observe(probe);
  fit();
  // Startup metrics may settle after pageshow without a resize event.
  if(ios&&window.genieInstall.standalone()){
   refit();
   setTimeout(schedule,1400)
  }
 }
 function start(){
  if(started)return;
  started=true;
  language(document.documentElement.lang);window.genieWide.init();
  const stored=localRead(deskKey,null);
  if(Array.isArray(stored?.projects)&&Array.isArray(stored?.wishes))desk=stored;
  by('inboxMore').onclick=options;
  by('stripe').inert=true;
  viewport();openMessages();window.chatFeeds.start();defaultChatKind('both');setMode('inbox');
  window.addEventListener('geniedirectchange',syncDirect);
  window.addEventListener('pagehide',flushDraft);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraft()});
  syncDirect();
  ready=journal().catch(failed);
  window.agentPeer.resume()
 }
 function openAlert(kind,jid){
  // Keep unfinished work in place, including active media and modal editors.
  if(document.hidden||voiceNote||previewURL||replyTarget||dictate?.on||glass.dataset.picking||
   !chatInfo.hidden||glass.inert||stage.matches('[data-wa-screen],[data-peer],[data-setup],[data-ringing],[data-line-surface]')||
   document.querySelector('dialog[open]')||by('send').getAttribute('aria-busy')==='true'||
   ['waUpload','agentPanel','chatActions'].some(id=>by(id)?.hidden===false))return false;
  if(kind==='direct'){
   if(!window.genieDirect?.rows().some(t=>t.id===jid&&t.unread>0))return false;
   window.genieDirect.open(jid);return true
  }
  if(kind!=='telegram')return false;
  const matches=window.chatFeeds.rows(window.waChat).flatMap(t=>t.mainMembers||[t])
   .filter(t=>t.feed==='telegram'&&t.sourceID===jid);
  if(matches.length!==1)return false;
  const target=matches[0];
  if(inboxArchive.archived(target))return false;
  if(window.chatFeeds.mediaRooms().includes(target)&&window.chatFeeds.shows('telegram'))return true;
  window.chatSelection?.close();openMessages();switchDock('chat',true);setMode('inbox');
  openRoom(target);return true
 }
 // Reuse the inbox parser. Detached text only, no links or remote images.
 function plainPreview(text){
  const el=node('span');
  return formatLinkedPreview(el,text)?el.textContent:text
 }
 function messageLinks(text){
  const probe=node('span');
  formatLinkedText(probe,text,null,null,true);
  return [...new Set([...probe.querySelectorAll('.waTextLink')].map(link=>link.textContent))]
 }
 return {start,decorate,calls,saveDesk,saveNotes,draftChanged,openAlert,plainPreview,formatLinkedPreview,messageLinks,
  readyToUpdate:()=>!stage.hasAttribute('data-line-surface')&&!draftTimer&&!pending.size&&!writes&&window.GenieWhatsApp?.readyToUpdate?.()!==false,
  keepFile,pickPhoto:(url,file)=>{photo=file?{url,file}:null},
  keepPhoto(id,url){if(photo?.url===url)keepFile(id,photo.file);photo=null}
 }
})();
