// Local history search shares the profile surface and the thread renderer.
 lineArt.findDate='M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2';
 lineArt.findUp='M5 15l7-7 7 7';
 lineArt.findDown='M5 9l7 7 7-7';
 const findLabel=(he,en)=>stage.dir==='ltr'?en:he;
 const latest=button(findLabel('להודעות האחרונות','Latest messages'),()=>{
  if(active?.historical)openLinked(active)
 },'waLatest');
 latest.hidden=true;stream.before(latest);
 latest.addEventListener('pointerdown',e=>{
  if(document.activeElement===draft)e.preventDefault()
 });
 // Literal, bounded highlighting. Keep links, formatting and the raw message intact.
 function markFind(root,q,limit){
  if(!q||!root)return;
  const pattern=new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  let current=walker.nextNode();
  while(current&&limit){
   const next=walker.nextNode(),s=current.data;
   let start=0,part;
   for(const m of s.matchAll(pattern)){
    part??=document.createDocumentFragment();
    part.append(s.slice(start,m.index),node('mark','waHit',m[0]));
    start=m.index+m[0].length;
    if(!--limit)break
   }
   if(part){part.append(s.slice(start));current.replaceWith(part)}
   current=next
  }
 }
 function clearFind(row){
  if(!row)return;
  row.removeAttribute('data-jump');
  for(const mark of row.querySelectorAll('mark.waHit'))mark.replaceWith(mark.textContent);
  row.querySelector('.caption')?.normalize()
 }
 function focusFind(row,q){
  window.revealAlbumItem(row);
  row.dataset.jump='';
  markFind(row.querySelector('.caption'),q,64);
  requestAnimationFrame(()=>{
   if(!row.isConnected||!row.hasAttribute('data-jump'))return;
   const box=stream.getBoundingClientRect(),target=row.querySelector('.waHit')||row;
   if(box.height)stream.scrollTop+=(target.getBoundingClientRect().top-box.top)*stream.clientHeight/box.height-stream.clientHeight*.34
  })
 }
 // Every jump rechecks the target against the linked account. Keep the open
 // composer (including reply and mention state) when navigating within a room.
 async function findTarget(t,id,valid){
  const ticket=opening,r=await readWindow('around',{jid:t.jid,id});
  if(!valid()||ticket!==opening)return;
  const batch=(r.messages||[]).filter(m=>!t.hiddenHere?.has(m.id)).reverse().map(m=>({...m,wa:true,jid:t.jid}));
  const anchor=batch.find(m=>m.id===id);
  if(!anchor||['deleted','ephemeral','masked','once','unavailable','notice'].includes(anchor.kind)){
   notice(findLabel('ההודעה כבר אינה זמינה','Message unavailable'));return null
  }
  return {batch,anchor,r}
 }
 function showFind(t,{batch,anchor,r},previous=null){
  // Nearby matches often share a window. Reuse the validated row without
  // reconstructing every bubble, restarting thumbnails or rebinding the room.
  if(previous){
   const existing=[...stream.querySelectorAll('.post')].find(el=>el.chatPost?.id===anchor.id);
   if(existing&&JSON.stringify(existing.chatPost)===JSON.stringify(anchor)){
    clearFind(previous);return existing
   }
  }
  ++opening;
  latest.textContent=findLabel('להודעות האחרונות','Latest messages');
  closeChatInfo();
  t.posts=batch;t.more=!!r.more;t.historical=!!r.historical;
  if(active!==t){
   t.lastInbound=r.lastInbound||0;restoreDraft(t,r);openRoom(t,anchor,true);messagePins.show(t,r.pins);
   return stream.querySelector('[data-jump]')
  }
  const history=document.createDocumentFragment();
  let row;
  for(const post of batch){
   const item=addPost(post,history);
   if(post===anchor)row=item
  }
  window.groupAlbums(history);stream.replaceChildren(history);bind(t);messagePins.show(t,r.pins);
  return row
 }
 // Only IDs and current filters survive the result sheet. Discard them when
 // the anchor is replaced, the user leaves or a new sheet takes over.
 function findSteps(t,row,args,ids,hasMore){
  const l=findLabel,rail=node('div','waFindSteps'),count=node('bdi'),term=node('bdi','waTerm',args.text);
  let index=ids.indexOf(row.chatPost.id),offset=ids.length,busy=false;
  const current=()=>live&&active===t&&rail.isConnected&&row.isConnected&&chatInfo.hidden&&!glass.dataset.picking&&!voiceNote;
  const observer=new MutationObserver(()=>{if(!current())close()});
  function close(){
   observer.disconnect();rail.remove();clearFind(row)
  }
  function paint(){
   count.textContent=(index+1)+' / '+ids.length+(hasMore?'+':'');
   up.disabled=busy||(!hasMore&&index===ids.length-1);down.disabled=busy||!index;
   rail.setAttribute('aria-busy',String(busy))
  }
  async function step(dir){
   if(busy||!current())return;
   const ticket=opening,valid=()=>current()&&ticket===opening;
   busy=true;paint();
   try{
    if(index+dir===ids.length&&hasMore){
     const r=await readWindow('findPosts',{...args,offset});
     if(!valid())return;
     if(!r.matches)return notice(l('לא ניתן לטעון תוצאות','Could not load matches'));
     offset+=r.matches.length;hasMore=!!r.more&&!!r.matches.length;
     const seen=new Set(ids);
     for(const p of r.matches)if(p.jid===t.jid&&!seen.has(p.id))ids.push(p.id)
    }
    const id=ids[index+dir];if(!id)return;
    const next=await findTarget(t,id,valid);
    if(!valid())return;
    if(next===null){
     ids.splice(index+dir,1);if(dir<0)index--
    }else if(next){
     index+=dir;row=showFind(t,next,row);focusFind(row,args.text)
    }
   }finally{busy=false;paint()}
  }
  const up=dockBtn('findUp',l('תוצאה ישנה יותר','Older match'),()=>step(1),'waFindOlder');
  const down=dockBtn('findDown',l('תוצאה חדשה יותר','Newer match'),()=>step(-1),'waFindNewer');
  const exit=dockBtn('x',l('סיום החיפוש','Close search'),()=>{close();who.focus({preventScroll:true})},'waFindExit');
  rail.setAttribute('role','group');rail.setAttribute('aria-label',l('תוצאות חיפוש','Search matches'));
  count.dir='ltr';count.setAttribute('role','status');
  rail.append(iconEl('search'),term,count,up,down,exit);latest.before(rail);paint();
  observer.observe(stream,{childList:true});
  observer.observe(glass,{attributes:true,attributeFilter:['data-wa-thread','data-picking']});
  observer.observe(by('room'),{attributes:true,attributeFilter:['inert','data-recording']});
  rail.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();exit.click()}};
  exit.focus({preventScroll:true})
 }
 function findLibrary(person=null,category='all',fromProfile=false,resume=null){
  if(!live||voiceNote||resume&&resume.account!==attempt)return;
  hideMenu();hideEmojis();stopNotePlayback();
  const l=findLabel,scope=person?.name||l('כל השיחות','All chats'),title=()=> (category==='media'?l('מדיה','Media'):l('חיפוש','Search'))+' · '+scope;
  let seq=0,wait,jumping=false,ids=[],hasMore=false;
  const head=node('div','infoBar'),controls=node('div','waFind'),body=node('div','infoBody scroll waResults');
  const valid=()=>live&&body.isConnected&&chatInfo.contains(body)&&(!person||active===person);
  function close(){
   clearTimeout(wait);seq++;
   closeChatInfo();
   if(fromProfile&&person===active)openChatInfo()
  }
  head.append(dockBtn('next',l('חזרה','Back'),close,'infoBack'),node('h2','',title()));
  function field(label,type='search'){
   const el=node('input');el.type=type;el.placeholder=label;el.setAttribute('aria-label',label);el.dir='auto';
   el.autocomplete='off';el.spellcheck=false;
   el.oninput=()=>refresh(160);return el
  }
  const text=field(l('חיפוש בהודעות','Search messages')),author=field(l('שם השולח','Sender')),date=field(l('תאריך','Date'),'date');
  const lookup=node('label','lookup');lookup.append(iconEl('search'),text);
  const chips=node('div','waCategories'),filters=node('div','waFindFields');
  const advanced=dockBtn('findDate',l('סינון לפי שולח ותאריך','Filter by sender and date'),()=>{
   filters.hidden=!filters.hidden;advanced.setAttribute('aria-expanded',String(!filters.hidden))
  },'waAdvanced');
  advanced.setAttribute('aria-expanded','false');
  const top=node('div','waFindTop');top.append(lookup,advanced);
  for(const [key,label] of Object.entries({all:l('הכול','All'),media:l('מדיה','Media'),links:l('קישורים','Links'),file:l('מסמכים','Documents'),audio:l('שמע','Audio'),star:l('כוכבים','Starred')})){
   const chip=button(label,()=>{
    category=key;for(const c of chips.children)c.setAttribute('aria-pressed',String(c===chip));
    head.lastChild.textContent=title();chatInfo.setAttribute('aria-label',title());refresh()
   },'waChip');chip.setAttribute('aria-pressed',String(category===key));chips.append(chip)
  }
  const me=button(l('אני','Me'),()=>{
   author.disabled=!author.disabled;me.setAttribute('aria-pressed',String(author.disabled));refresh()
  },'waChip');
  me.setAttribute('aria-pressed','false');
  const reset=dockBtn('x',l('ניקוי מסננים','Clear filters'),()=>{
   author.value=date.value='';author.disabled=false;me.setAttribute('aria-pressed','false');refresh()
  },'waReset');
  filters.append(author,me,date,reset);filters.hidden=true;
  if(resume){
   text.value=resume.text;author.value=resume.author;date.value=resume.date;
   author.disabled=resume.mine;me.setAttribute('aria-pressed',String(resume.mine));
   filters.hidden=!resume.advanced;advanced.setAttribute('aria-expanded',String(resume.advanced))
  }
  controls.append(top,chips,filters);
  if(chatInfo.hidden)chatInfo.restoreTo=person?who:by('inboxMore');
  chatInfo.replaceChildren(head,controls,body);chatInfo.hidden=false;chatInfo.back=close;chatInfo.setAttribute('aria-label',title());
  by('room').inert=by('inbox').inert=true;
  async function jump(p,args){
   if(jumping||!valid())return;
   jumping=true;
   const id=seq,t=person||rows.find(t=>t.jid===p.jid)||{id:'wa-'+p.jid,jid:p.jid,wa:true,name:p.name,group:p.group?l('WhatsApp · קבוצה','WhatsApp · Group'):''};
   const target=await findTarget(t,p.id,()=>valid()&&id===seq);
   if(id!==seq||!valid())return;
   jumping=false;
   if(target===null){refresh();return}
   if(!target)return;
   // Keep just the navigation state. Back re-queries the original result
   // page so a revoked message or a different account can't reappear.
   const returnTo=!person&&{account:attempt,category,text:text.value,author:author.value,
    date:date.value,mine:author.disabled,advanced:!filters.hidden,offset:args.offset,
    scroll:body.scrollTop,id:p.id,jid:p.jid};
   const row=showFind(t,target);
   if(returnTo)inboxFindReturn=returnTo;
   focusFind(row,args.text);
   if(person&&args.text)findSteps(t,row,args,ids,hasMore);
   else setTimeout(()=>clearFind(row),2300)
  }
  function result(p,args){
   const sender=p.mine?l('אני','Me'):p.sender||p.name,who=person?sender:p.group?p.name+' · '+sender:p.name;
   const stamp=dayLabel(p.at)+' · '+displayTime(p.at);
   if(category==='media'){
    const tile=button('',()=>jump(p,args),'waPreview waTile');
    tile.classList.toggle('waMovie',p.kind==='video');
    tile.setAttribute('aria-label',[who,p.text,stamp].join(' · '));
    tile.append(iconEl(p.kind==='video'?'notePlay':'photo'),node('small','',displayTime(p.at)));
    lazyImage(tile,'preview',{jid:p.jid,id:p.id});return tile
   }
   const row=button('',()=>jump(p,args),'waFound'),label=node('strong','',who),caption=node('span','',p.text);
   label.dir=caption.dir='auto';markFind(caption,args.text,16);
   row.append(label,node('time','',stamp),caption);
   if(p.star)label.prepend('★ ');return row
  }
  async function load(id,offset=0,restore=null){
   if(id!==seq||!valid())return;
   const args={category,offset,text:text.value.trim(),author:author.disabled?'@me':author.value.trim()};
   if(person)args.jid=person.jid;
   if(date.value){
    const day=new Date(date.value+'T00:00:00');args.fromMS=day.getTime();args.untilMS=day.setDate(day.getDate()+1)
   }
   advanced.classList.toggle('on',!!args.author||!!args.fromMS);
   const r=await ask('findPosts',args);
   if(!valid()||id!==seq)return;
   body.querySelector('.waFindState')?.remove();body.removeAttribute('aria-busy');
   if(r.error||!r.matches)return body.append(button(l('טעינה מחדש','Retry'),()=>refresh(),'waLoad'));
   if(restore&&offset&&!r.matches.length)return refresh();
   if(!offset&&!r.matches.length)return body.append(node('p','waFindState',l('לא נמצאו הודעות בהיסטוריה המסונכרנת','No matches in synced messages')));
   const page=document.createDocumentFragment();
   let selected;
   if(restore&&offset)page.append(button(l('לתחילת התוצאות','First results'),()=>refresh(),'waLoad'));
   for(const p of r.matches){
    if(person&&p.jid!==person.jid)continue;
    if(person&&args.text)ids.push(p.id);
    const item=result(p,args);page.append(item);
    if(restore&&restore.id===p.id&&restore.jid===p.jid)selected=item
   }
   hasMore=!!r.more&&!!r.matches.length;
   if(hasMore){
    const more=button(l('תוצאות נוספות','More results'),()=>{more.remove();load(id,offset+r.matches.length)},'waLoad');page.append(more)
   }
   body.append(page);
   if(restore){
    body.scrollTop=restore.scroll;
    selected?.focus({preventScroll:true});selected?.scrollIntoView({block:'nearest',behavior:'instant'})
   }
  }
  function refresh(delay=0,restore=null){
   clearTimeout(wait);const id=++seq;
   jumping=false;ids=[];hasMore=false;
   body.classList.toggle('waGrid',category==='media');body.setAttribute('aria-busy','true');
   body.replaceChildren(node('p','waFindState',l('מחפש…','Searching…')));body.scrollTop=0;
   wait=setTimeout(()=>load(id,restore?.offset||0,restore),delay)
  }
  body.addEventListener('restrictions',()=>refresh());
  refresh(0,resume);
  if(category==='all'&&!resume)text.focus({preventScroll:true});
 }
