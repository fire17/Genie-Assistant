// Lives inside the chat closure. Only the active panel owns its results.
function createWebWorkspace({authorize}){
 const scopes=new Map([
  ['calendar','https://www.googleapis.com/auth/calendar.events.readonly'],
  ['drive','https://www.googleapis.com/auth/drive.metadata.readonly']
 ]);
 const l=inboxLabel;
 const locationOf=(item,calendar)=>{
  // Use canonical Google routes. Never follow an arbitrary URL in an event or file.
  if(calendar){
   try{
    const u=new URL(item.htmlLink),eid=u.searchParams.get('eid');
    if(['https://www.google.com','https://calendar.google.com'].includes(u.origin)&&
     /^\/calendar\/(?:u\/\d+\/)?event\/?$/.test(u.pathname)&&/^[a-zA-Z0-9_+/-]+=*$/.test(eid||''))
     return 'https://calendar.google.com/calendar/event?eid='+encodeURIComponent(eid)
   }catch{}
   return null
  }
  if(typeof item.id!=='string'||!/^[\w-]+$/.test(item.id))return null;
  const u=new URL('https://drive.google.com/open');
  u.searchParams.set('id',item.id);
  if(typeof item.resourceKey==='string'&&/^[\w-]+$/.test(item.resourceKey))u.searchParams.set('resourcekey',item.resourceKey);
  return u.href
 };
 function endpoint(calendar,week,query,token){
  const u=new URL(calendar?'https://www.googleapis.com/calendar/v3/calendars/primary/events':'https://www.googleapis.com/drive/v3/files');
  if(calendar){
   const end=new Date(week);end.setDate(end.getDate()+7);
   u.search=new URLSearchParams({timeMin:week.toISOString(),timeMax:end.toISOString(),
    singleEvents:'true',orderBy:'startTime',maxResults:'35',
    fields:'nextPageToken,items(id,status,summary,start(date,dateTime),end(date,dateTime),htmlLink)'})
  }else{
   const escaped=query.replace(/['\\]/g,"\\$&");
   u.search=new URLSearchParams({spaces:'drive',q:'trashed = false'+(query?" and name contains '"+escaped+"'":''),
    orderBy:'modifiedTime desc',pageSize:'30',supportsAllDrives:'true',includeItemsFromAllDrives:'true',
    fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,resourceKey)'})
  }
  if(token)u.searchParams.set('pageToken',token);
  return u.href
 }
 let opening=false;
 async function open(type,back=closeChatInfo){
  const scope=scopes.get(type);
  if(!scope||opening||document.hidden)return;
  const prior=chatInfo.firstElementChild;
  opening=true;
  let grant;
  try{grant=await authorize(scope)}
  catch(err){
   if(err.message!=='cancelled')notice(err.message==='connection'?l('אין חיבור ל־Google','Couldn’t reach Google'):
    err.message==='unsupported'?l('חיבור Google לא זמין כאן','Google sign-in isn’t available here'):l('יש לאשר גישה ב־Google','Google access required'));
   return
  }finally{opening=false}
  if(!grant?.accessToken||grant.signal.aborted||chatInfo.firstElementChild!==prior)return;
  render(type==='calendar',scope,grant,back)
 }
 function render(calendar,scope,grant,back){
  const {signal}=grant;
  const title=calendar?l('יומן Google','Google Calendar'):'Google Drive';
  const locale=stage.dir==='rtl'?'he-IL':'en-US';
  const fmt=options=>new Intl.DateTimeFormat(locale,options).format;
  const day=fmt({weekday:'long',month:'short',day:'numeric'}),short=fmt({month:'short',day:'numeric'}),
   stamp=fmt({dateStyle:'medium'}),time=fmt({hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const week=new Date();week.setHours(0,0,0,0);
  const bar=node('div','infoBar gwBar'),body=node('div','infoBody scroll gwBody');
  const controls=node('div','gwControls'),results=node('div','gwResults');
  const state=node('p','gwState'),action=node('div','gwAction');
  state.setAttribute('role','status');
  const seen=new Set();
  let pending,query='',lastDay='',closed=false,partial=false;
  const current=()=>!closed&&!chatInfo.hidden&&body.parentNode===chatInfo;
  const watch=new MutationObserver(()=>{if(!current())cleanup()});
  function cleanup(){
   if(closed)return;
   closed=true;
   watch.disconnect();
   signal.removeEventListener('abort',expire);
   window.removeEventListener('pagehide',leave);
   pending?.abort();
   body.replaceChildren();seen.clear();grant=null
  }
  function leave(){
   const active=current();
   cleanup();
   if(active)back()
  }
  function expire(){
   if(current())notice(l('החיבור הסתיים. יש להתחבר שוב.','Session ended. Connect again to continue.'));
   leave()
  }
  function trusted(fn){return event=>{if(event.isTrusted&&current()&&!signal.aborted&&!document.hidden)fn()}}
  const close=dockBtn('next',l('חזרה','Back'),leave,'next');
  const disconnect=btn(l('ניתוק','Disconnect'),'gwDisconnect',trusted(()=>{
   leave();authorize.disconnect(scope)
  }));
  bar.append(close,node('h2','',title),disconnect);
  const intro=node('p','gwIntro',calendar?l('היומן הראשי · צפייה בלבד','Primary calendar · View only'):
   l('לפי עדכון אחרון · צפייה בלבד','Recently modified · View only'));
  body.append(controls,intro,results,state,action);
  let updateRange;
  if(calendar){
   const range=node('strong','gwRange');
   const shift=n=>()=>{week.setDate(week.getDate()+n);load()};
   const prev=dockBtn('next',l('שבוע קודם','Previous week'),trusted(shift(-7)),'next gwPrev');
   const next=dockBtn('next',l('שבוע הבא','Next week'),trusted(shift(7)),'next gwNext');
   const today=btn(l('היום','Today'),'gwToday',trusted(()=>{week.setTime(Date.now());week.setHours(0,0,0,0);load()}));
   controls.append(prev,range,next,today);
   updateRange=()=>{
    const end=new Date(week);end.setDate(end.getDate()+6);
    range.textContent=short(week)+' – '+short(end);
    range.title=stamp(week)+' – '+stamp(end)
   }
  }else{
   const input=node('input');
   input.type='search';input.enterKeyHint='search';input.autocomplete='off';input.spellcheck=false;input.maxLength=240;
   input.placeholder=l('חיפוש לפי שם קובץ','Search by file name');
   input.setAttribute('aria-label',input.placeholder);
   const search=()=>{query=input.value.trim();input.blur();load()};
   const clear=dockBtn('x',l('ניקוי חיפוש','Clear search'),trusted(()=>{input.value='';clear.hidden=true;search()}),'gwClear');
   clear.hidden=true;
   input.oninput=()=>{clear.hidden=!input.value&&!query};
   input.onkeydown=event=>{
    if(!event.isComposing&&event.key==='Enter'){event.preventDefault();trusted(search)(event)}
   };
   controls.append(input,clear,dockBtn('search',l('חיפוש','Search'),trusted(search),'gwSearch'))
  }
  function append(item){
   if(!item?.id||seen.has(item.id)||item.status==='cancelled')return;
   let label,detail,icon,clockOnly=false;
   if(calendar){
    // Parse date-only events in local time. Calendar's all-day end is exclusive.
    const allDay=!!item.start?.date;
    const start=new Date(allDay?item.start.date+'T00:00:00':item.start?.dateTime);
    const end=new Date(allDay?item.end?.date+'T00:00:00':item.end?.dateTime);
    if(!Number.isFinite(+start)||!Number.isFinite(+end))return;
    if(allDay)end.setDate(end.getDate()-1);
    const group=day(start<week?week:start);
    if(group!==lastDay){lastDay=group;results.append(node('h3','gwDay',group))}
    const cross=start.toDateString()!==end.toDateString();
    clockOnly=!allDay&&!cross;
    label=item.summary||l('ללא כותרת','Untitled event');
    detail=allDay?l('כל היום','All day')+(cross?' · '+short(start)+' – '+short(end):''):
     (cross?short(start)+' ':'')+time(start)+' – '+(cross?short(end)+' ':'')+time(end);
    icon=node('span','gwDate',start.getDate())
   }else{
    label=item.name||l('ללא שם','Untitled');
    const when=new Date(item.modifiedTime),mime=item.mimeType||'';
    detail=mime==='application/vnd.google-apps.folder'?l('תיקייה','Folder'):l('קובץ','File');
    if(Number.isFinite(+when))detail+=' · '+stamp(when);
    icon=iconEl(mime.startsWith('image/')?'previewPhoto':mime.startsWith('video/')?'previewVideo':
     mime.startsWith('audio/')?'previewMusic':mime.endsWith('.folder')?'archive':'previewFile','gwFile')
   }
   seen.add(item.id);
   const url=locationOf(item,calendar);
   const row=url?btn(null,'gwRow',trusted(()=>window.open(url,'_blank','noopener,noreferrer'))):node('div','gwRow');
   const content=node('span','gwContent'),name=node('bdi','',label),sub=node('small','',detail);
   if(clockOnly)sub.dir='ltr';
   content.append(name,sub);row.append(icon,content);
   if(url){
    const arrow=node('span','gwArrow','↗');arrow.setAttribute('aria-hidden','true');
    row.title=l('פתיחה ב־','Open in ')+title;
    row.append(arrow)
   }
   results.append(row)
  }
  async function load(token=''){
   pending?.abort();
   const request=pending=new AbortController();
   const timer=setTimeout(()=>request.abort(),15000);
   if(!token){
    seen.clear();lastDay='';partial=false;results.replaceChildren();body.scrollTop=0;updateRange?.()
   }
   results.setAttribute('aria-busy','true');
   action.replaceChildren();
   state.textContent=l('בטעינה…','Loading…');
   try{
    const response=await fetch(endpoint(calendar,week,query,token),{
     headers:{Authorization:'Bearer '+grant.accessToken},signal:request.signal,
     credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'
    });
    if(!response.ok)throw Object.assign(new Error(),{status:response.status});
    const data=await response.json();
    if(!current()||request!==pending||signal.aborted)return;
    if(request.signal.aborted)throw new Error();
    for(const item of (calendar?data.items:data.files)||[])append(item);
    partial||=!!data.incompleteSearch;
    const next=data.nextPageToken;
    state.textContent=partial?l('ייתכן שחלק מהקבצים חסרים','Some files may be missing'):
     seen.size||next?'':calendar?l('אין אירועים השבוע','No events this week'):
      query?l('לא נמצאו קבצים תואמים','No matching files'):l('אין קבצים להצגה','No files to show');
    if(next&&next!==token)action.append(btn(l('הצגת עוד','Show more'),'gwMore',trusted(()=>load(next))));
    else action.append(btn(l('רענון','Refresh'),'gwMore',trusted(()=>load())))
   }catch(err){
    if(!current()||request!==pending||signal.aborted)return;
    if(err.status===401){leave();authorize.disconnect(scope);notice(l('יש להתחבר מחדש','Please reconnect'));return}
    state.textContent=err.status===403?l('אין גישה לשירות בחשבון הזה','Access unavailable for this account'):
     err.status===429?l('נא לנסות שוב בעוד רגע','Please try again shortly'):l('לא ניתן לטעון. בדקו את החיבור.','Couldn’t load. Check your connection.');
    action.append(btn(l('ניסיון נוסף','Retry'),'gwMore',trusted(()=>load(err.status===400?'':token))))
   }finally{
    clearTimeout(timer);
    if(pending===request){results.removeAttribute('aria-busy');pending=null}
   }
  }
  hideMenu();hideEmojis();document.activeElement?.blur();
  chatInfo.back=leave;chatInfo.setAttribute('aria-label',title);
  by('room').inert=by('inbox').inert=true;
  chatInfo.replaceChildren(bar,body);chatInfo.hidden=false;
  signal.addEventListener('abort',expire,{once:true});
  window.addEventListener('pagehide',leave,{once:true});
  watch.observe(chatInfo,{childList:true,attributes:true,attributeFilter:['hidden']});
  close.focus({preventScroll:true});
  load()
 }
 return {open}
}
