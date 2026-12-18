// Only the linked account's New Chat screen holds the synced address book.
 let book=null;
 const drafts=new Map();
 const draftWrites=new Map();
 function forgetContacts(){
  book=null;sending=null;drafts.clear();tagging.forget();
  for(const state of draftWrites.values())clearTimeout(state.timer);
  draftWrites.clear()
 }
 // At most one local write per thread in flight. Clearing a sent draft
 // cannot be overtaken by a slow write of the last keystroke.
 async function flushDraft(jid,state){
  clearTimeout(state.timer);
  if(!live||draftWrites.get(jid)!==state||state.writing)return;
  const text=drafts.get(jid),tags=tagging.get(jid,text);
  state.writing=true;
  const result=await ask('saveDraft',{jid,text,...(tags.length?{tags}:{})});
  if(!live||draftWrites.get(jid)!==state)return;
  state.writing=false;
  if(text!==drafts.get(jid)||JSON.stringify(tags)!==JSON.stringify(tagging.get(jid,text)))return flushDraft(jid,state);
  if(result.error){
   if(!state.warned)notice(stage.dir==='ltr'?'Draft kept in memory only':'הטיוטה נשמרה בזיכרון בלבד');
   state.warned=true;return
  }
  draftWrites.delete(jid)
 }
 function restoreDraft(t,result){
  t.draft=drafts.get(t.jid)??result.draft??t.draft??'';
  if(!drafts.has(t.jid))tagging.restore(t,result.draftTags);
  if(t.draft)drafts.set(t.jid,t.draft)
 }
 // Editing and then typing the same text again is a new draft. A delayed
 // confirmation can clear only the exact revision submitted in this session.
 draft.addEventListener('input',()=>{
  if(sending&&active?.wa&&sending.jid===active.jid)sending.edited=true
 });
 function clearSentDraft(t,submission,reply){
  const {jid,original,edited}=submission;
  const current=active?.wa&&active.jid===jid&&!window.chatFeeds?.external()?active:null;
  if(edited||drafts.get(jid)!==original||(current&&draft.value!==original))return;
  t.draft='';rememberDraft(t,true);
  const listed=rows.find(row=>row.jid===jid);
  if(listed)listed.draft=listed.draftPreview='';
  if(current){
   if(!by('dictationBar').hidden)endDictation();
   current.draft=current.draftPreview=draft.value='';
   if(replyTarget===reply)clearAttachment();
   hideEmojis();updateDraft()
  }else if(!active)makeList()
 }
 function rememberDraft(t,now=false,force=false){
  if(!t?.wa||!live)return;
  const jid=t.jid,text=t.draft||'';
  if(sending&&sending.jid===jid&&text!==sending.original)sending.edited=true;
  const changed=tagging.reconcile(t,text)||force||(drafts.get(jid)??'')!==text;
  t.draftPreview=text;
  if(!changed&&!draftWrites.has(jid))return;
  drafts.set(jid,text);
  const state=draftWrites.get(jid)||{};
  draftWrites.set(jid,state);clearTimeout(state.timer);
  if(now||!text)flushDraft(jid,state);
  else state.timer=setTimeout(()=>flushDraft(jid,state),240)
 }
 function flushDrafts(){for(const [jid,state] of draftWrites)flushDraft(jid,state)}
 window.addEventListener('pagehide',flushDrafts);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDrafts()});
 async function selectContact(row,params,fromThread=null){
  const generation=book,q=search.value,ticket=++opening;
  row.disabled=true;row.setAttribute('aria-busy','true');
  const r=await ask('startContact',params);
  row.disabled=false;row.removeAttribute('aria-busy');
  if(!live||generation!==book||(fromThread?active!==fromThread||!row.isConnected:mode!=='new')||ticket!==opening||q!==search.value)return;
  if(r.error||!r.jid){
   notice(({missing:'המספר לא נמצא ב־WhatsApp',changed:'איש הקשר השתנה. יש לבחור אותו שוב',mismatch:'המספר לא תואם. יש לבדוק את קידומת המדינה'})[r.error]||'לא ניתן לפתוח שיחה כרגע. נסו שוב');
   return
  }
  const t=rows.find(t=>t.jid===r.jid)||{wa:true,id:'wa-'+r.jid,jid:r.jid,name:r.name,posts:[],draft:drafts.get(r.jid)};
  if(fromThread){if(active.jid===t.jid)return;rememberDraft(fromThread)}
  messages(t,'open')
 }
 function populateContacts(){
  if(mode!=='new'||!live||chatKind==='agents'){book=null;return}
  if(!book){
   const slot=book={entries:[],limit:50};
   ask('addressBook').then(r=>{
    if(!live||slot!==book||mode!=='new')return;
    slot.entries=(r.contacts||[]).sort((a,b)=>a.name.localeCompare(b.name,'he'));
    slot.self=r.self;slot.error=r.error;
    const y=box.scrollTop;makeList();box.scrollTop=y
   })
  }
  const q=search.value.trim(),fold=s=>s.toLocaleLowerCase().replace(/[׳’']/g,'');
  if(q!==book.query){book.query=q;book.limit=50}
  const digits=q.replace(/[\s().\-]/g,''),match=fold(q);
  const people=new Set([...chatRows.children].map(b=>b.chatPerson?.jid));
  const newItems=document.createDocumentFragment();
  function entry(title,note,icon,run){
   const row=button('',()=>run(row),'contact waStart');
   const info=node('div','about'),name=node('div','meta'),desc=node('div','summary');
   const label=node('strong','',title);label.dir='auto';name.append(label);
   const detail=node('small','',note);detail.dir='auto';desc.append(detail);info.append(name,desc);
   row.append(icon?iconEl(icon,'face'):node('span','face',Array.from(title)[0]),info);newItems.append(row)
  }
  if(!q){
   entry('קבוצה חדשה','בחירת משתתפים','people',()=>{search.blur();setMode('inbox');openGroupCreator()});
   if(book.self)entry('הודעות לעצמי','שמירה ב־WhatsApp','write',row=>selectContact(row,{jid:book.self}))
  }else if(/^\+?[1-9]\d{6,14}$/.test(digits)){
   const phone='+'+digits.replace(/^\+/,'');
   if(!people.has(phone.slice(1)+'@s.whatsapp.net'))entry(phone,'פתיחת שיחה ב־WhatsApp','bubble',row=>selectContact(row,{phone}))
  }
  const matches=book.entries.filter(c=>!people.has(c.jid)&&(!q||fold(c.name).includes(match)||/^\+?\d+$/.test(digits)&&('+'+c.jid.split('@')[0]).includes(digits)));
  for(const c of matches.slice(0,book.limit))entry(c.name,'+'+c.jid.split('@')[0],null,row=>selectContact(row,{jid:c.jid}));
  if(matches.length>book.limit)newItems.append(button('אנשי קשר נוספים',()=>{book.limit+=50;makeList()},'waLoad'));
  if(book.error)newItems.append(button('טעינה חוזרת של אנשי הקשר',()=>{book=null;makeList()},'waLoad'));
  if(newItems.childNodes.length)chatRows.querySelector('.empty')?.remove();
  chatRows.prepend(newItems)
 }
