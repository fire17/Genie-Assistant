// Local history search shares the profile surface and the thread renderer.
 lineArt.findDate='M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4M17 3v4M3 10h18M8 15h2M14 15h2';
 const latest=button('להודעות האחרונות',()=>{
  if(active?.historical)messages(active,'open')
 },'waLatest');
 latest.hidden=true;stream.before(latest);
 function findLibrary(person=null,category='all',fromProfile=false){
  if(!live||voiceNote)return;
  hideMenu();hideEmojis();stopNotePlayback();
  const scope=person?.name||'כל השיחות',title='חיפוש · '+scope;
  let seq=0,wait;
  const head=node('div','infoBar'),controls=node('div','waFind'),body=node('div','infoBody scroll waResults');
  const valid=()=>live&&body.isConnected&&chatInfo.contains(body);
  function close(){
   clearTimeout(wait);seq++;
   closeChatInfo();
   if(fromProfile&&person===active)openChatInfo()
  }
  head.append(dockBtn('next','חזרה',close,'infoBack'),node('h2','',category==='media'?'מדיה · '+scope:title));
  function field(label,type='search'){
   const el=node('input');el.type=type;el.placeholder=label;el.setAttribute('aria-label',label);el.dir='auto';
   el.oninput=()=>refresh(160);return el
  }
  const text=field('חיפוש בהודעות'),author=field('שם השולח'),date=field('תאריך','date');
  const lookup=node('label','lookup');lookup.append(iconEl('search'),text);
  const chips=node('div','waCategories'),filters=node('div','waFindFields');
  const advanced=dockBtn('findDate','סינון לפי שולח ותאריך',()=>{
   filters.hidden=!filters.hidden;advanced.setAttribute('aria-expanded',String(!filters.hidden))
  },'waAdvanced');
  advanced.setAttribute('aria-expanded','false');
  const top=node('div','waFindTop');top.append(lookup,advanced);
  for(const [key,label] of Object.entries({all:'הכול',media:'מדיה',links:'קישורים',file:'מסמכים',audio:'שמע',star:'כוכבים'})){
   const chip=button(label,()=>{
    category=key;for(const c of chips.children)c.setAttribute('aria-pressed',String(c===chip));
    head.lastChild.textContent=category==='media'?'מדיה · '+scope:title;refresh()
   },'waChip');chip.setAttribute('aria-pressed',String(category===key));chips.append(chip)
  }
  const me=button('אני',()=>{
   author.disabled=!author.disabled;me.setAttribute('aria-pressed',String(author.disabled));refresh()
  },'waChip');
  const reset=dockBtn('x','ניקוי מסננים',()=>{
   author.value=date.value='';author.disabled=false;me.setAttribute('aria-pressed','false');refresh()
  },'waReset');
  filters.append(author,me,date,reset);filters.hidden=true;
  controls.append(top,chips,filters);
  if(chatInfo.hidden)chatInfo.restoreTo=person?who:by('inboxMore');
  chatInfo.replaceChildren(head,controls,body);chatInfo.hidden=false;chatInfo.back=close;chatInfo.setAttribute('aria-label',title);
  by('room').inert=by('inbox').inert=true;
  async function jump(p){
   const ticket=++opening,id=++seq;
   const r=await readWindow('around',{jid:p.jid,id:p.id});
   if(!valid()||ticket!==opening||seq!==id)return;
   const t=person||rows.find(t=>t.jid===p.jid)||{id:'wa-'+p.jid,jid:p.jid,wa:true,name:p.name,group:p.group?'WhatsApp · קבוצה':''};
   const batch=(r.messages||[]).filter(m=>!t.hiddenHere?.has(m.id)).reverse().map(m=>({...m,wa:true,jid:t.jid}));
   const anchor=batch.find(m=>m.id===p.id);
   if(!anchor){notice('ההודעה כבר אינה זמינה');refresh();return}
   restoreDraft(t,r);
   t.posts=batch;t.more=!!r.more;t.historical=!!r.historical;
   closeChatInfo();openRoom(t,anchor,true);
   const el=stream.querySelector('[data-jump]');
   if(el){
    requestAnimationFrame(()=>{if(el.isConnected)stream.scrollTop+=el.getBoundingClientRect().top-stream.getBoundingClientRect().top-stream.clientHeight*.34});
    setTimeout(()=>el.removeAttribute('data-jump'),2300)
   }
  }
  function result(p){
   const sender=p.mine?'אני':p.sender||p.name,who=person?sender:p.group?p.name+' · '+sender:p.name;
   const stamp=dayLabel(p.at)+' · '+displayTime(p.at);
   if(category==='media'){
    const tile=button('',()=>jump(p),'waPreview waTile');
    tile.classList.toggle('waMovie',p.kind==='video');
    tile.setAttribute('aria-label',[who,p.text,stamp].join(' · '));
    tile.append(iconEl(p.kind==='video'?'notePlay':'photo'),node('small','',displayTime(p.at)));
    lazyImage(tile,'preview',{jid:p.jid,id:p.id});return tile
   }
   const row=button('',()=>jump(p),'waFound'),label=node('strong','',who),caption=node('span');
   label.dir=caption.dir='auto';
   const q=text.value.trim(),s=p.text||'',i=s.toLowerCase().indexOf(q.toLowerCase());
   if(q&&i>=0)caption.append(s.slice(Math.max(0,i-32),i),node('mark','',s.slice(i,i+q.length)),s.slice(i+q.length));
   else caption.textContent=s;
   row.append(label,node('time','',stamp),caption);
   if(p.star)label.prepend('★ ');return row
  }
  async function load(id,offset=0){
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
   if(r.error)return body.append(button('טעינה מחדש',()=>refresh(),'waLoad'));
   if(!offset&&!r.matches.length)return body.append(node('p','waFindState','לא נמצאו הודעות בהיסטוריה המסונכרנת'));
   for(const p of r.matches)body.append(result(p));
   if(r.more){
    const more=button('תוצאות נוספות',()=>{more.remove();load(id,offset+r.matches.length)},'waLoad');body.append(more)
   }
  }
  function refresh(delay=0){
   clearTimeout(wait);const id=++seq;
   body.classList.toggle('waGrid',category==='media');body.setAttribute('aria-busy','true');
   body.replaceChildren(node('p','waFindState','מחפש…'));body.scrollTop=0;
   wait=setTimeout(()=>load(id),delay)
  }
  body.addEventListener('restrictions',()=>refresh());
  refresh();
  if(category==='all')text.focus({preventScroll:true});
 }
