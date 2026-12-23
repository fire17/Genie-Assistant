// Only the linked account's New Chat screen holds the synced address book.
 let book=null,contactRev=0;
 const drafts=new Map(),draftTimes=new Map();
 // Keep a submitted draft privately recoverable while the editor is free.
 // Distinct revisions stay distinct even when their text is identical.
 const submissions=new Set();
 function pendingText(t){
  if(t?.wa)for(const s of submissions)if(!s.edited&&s.jid===t.jid)return s
 }
 function resetSubmissions(){
  submissions.clear();sending=null;window.outgoingUI.clear()
 }
 function holdSubmittedDraft(t,flush){
  if(draft.value||!pendingText(t))return false;
  if(flush&&draftWrites.has(t.jid))flushDraft(t.jid,draftWrites.get(t.jid));
  return true
 }
 const draftWrites=new Map();
 const interruptedDrafts=new Set();
 let lastDraftPause=-1;
 function forgetContacts(){
  book=null;resetSubmissions();drafts.clear();draftTimes.clear();tagging.forget();
  for(const state of draftWrites.values())clearTimeout(state.timer);
  draftWrites.clear();interruptedDrafts.clear()
 }
 // At most one local write per thread in flight. Clearing a sent draft
 // cannot be overtaken by a slow write of the last keystroke.
 async function flushDraft(jid,state,pausing=document.hidden){
  clearTimeout(state.timer);
  if(!live||draftWrites.get(jid)!==state||interruptedDrafts.has(jid))return;
  if(state.account&&state.account!==workStatus.account)return;
  if(state.writing){if(pausing)state.paused=true;return}
  const text=drafts.get(jid),tags=tagging.get(jid,text);
  state.writing=true;state.paused=pausing;
  const result=await ask('saveDraft',{jid,text,...(tags.length?{tags}:{})});
  if(!live||draftWrites.get(jid)!==state)return;
  state.writing=false;
  if(text!==drafts.get(jid)||JSON.stringify(tags)!==JSON.stringify(tagging.get(jid,text)))return flushDraft(jid,state);
  if(result.error){
   if(result.error==='cancelled'&&state.paused&&state.account&&!state.retried){
    interruptedDrafts.add(jid);return
   }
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
  const s=pendingText(active);if(s)s.edited=true
 },true);
 function clearSentDraft(t,submission,reply){
  const {jid,original,edited}=submission;
  t.draftSentAt=Date.now();
  const current=active?.wa&&active.jid===jid&&!window.chatFeeds?.external()?active:null;
  if(edited||drafts.get(jid)!==original||(current&&draft.value&&draft.value!==original))return;
  t.draft='';rememberDraft(t,true);
  const listed=rows.find(row=>row.jid===jid);
  if(listed){listed.draft=listed.draftPreview='';listed.draftAt=0;listed.draftSentAt=t.draftSentAt}
  if(current){
   if(!by('dictationBar').hidden)endDictation();
   current.draft=current.draftPreview=draft.value='';
   if(replyTarget===reply)clearAttachment();
   hideEmojis();updateDraft()
  }else if(!active)makeList()
 }
 // Transferring an unsent WhatsApp draft to SMS keeps the original
 // recoverable until the carrier accepts that exact revision.
 function transferDraft(t,original){
  const {jid}=t,at=draftTimes.get(jid),account=workStatus.account;
  if(!live||!original||pendingText(t)||drafts.get(jid)!==original)return;
  return sent=>{
   if(!live||workStatus.account!==account||sent!==original||draftTimes.get(jid)!==at||
      drafts.get(jid)!==original||pendingText(t))return;
   clearSentDraft(t,{jid,original,edited:false},null)
  }
 }
 function rememberDraft(t,now=false,force=false){
  if(!t?.wa||!live)return;
  const jid=t.jid,text=t.draft||'';
  const s=pendingText(t);if(s&&text!==s.original)s.edited=true;
  const changed=tagging.reconcile(t,text)||force||(drafts.get(jid)??'')!==text;
  t.draftPreview=text;
  if(changed){
   t.draftAt=text?Date.now():0;
   if(text)draftTimes.set(jid,t.draftAt);else draftTimes.delete(jid)
  }
  if(!changed&&!draftWrites.has(jid))return;
  drafts.set(jid,text);
  const state=draftWrites.get(jid)||{account:workStatus.account};
  if(changed){interruptedDrafts.delete(jid);state.retried=false}
  draftWrites.set(jid,state);clearTimeout(state.timer);
  if(now||!text)flushDraft(jid,state);
  else state.timer=setTimeout(()=>flushDraft(jid,state),240)
 }
 function flushDrafts(){
  lastDraftPause=performance.now();
  for(const [jid,state] of draftWrites)flushDraft(jid,state,true)
 }
 // Android can suspend the bridge before the final local save reaches it.
 // Retry once, only after a fresh normal poll confirms the same linked account.
 function recoverDrafts(watchedAt){
  if(!interruptedDrafts.size||document.hidden||watchedAt<=lastDraftPause)return;
  for(const jid of interruptedDrafts){
   interruptedDrafts.delete(jid);
   const state=draftWrites.get(jid);
   if(!state?.account||state.account!==workStatus.account)continue;
   state.retried=true;flushDraft(jid,state)
  }
 }
 window.addEventListener('pagehide',flushDrafts);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDrafts()});
 async function selectContact(row,params,fromThread=null){
  const generation=book,q=search.value,ticket=++opening;
  const r=await trackOpen(null,ask('startContact',params),row);
  if(!live||generation!==book||(fromThread?active!==fromThread||!row.isConnected:mode!=='new')||ticket!==opening||q!==search.value)return;
  if(r.error||!r.jid){
   notice(({missing:inboxLabel('המספר לא נמצא ב־WhatsApp','Number not found on WhatsApp'),changed:inboxLabel('איש הקשר השתנה. יש לבחור אותו שוב','Contact changed. Please choose it again.'),mismatch:inboxLabel('המספר לא תואם. יש לבדוק את קידומת המדינה','Number mismatch. Check the country code.')})[r.error]||inboxLabel('לא ניתן לפתוח שיחה כרגע. נסו שוב','Unable to open chat. Try again.'));
   return
  }
  const t=rows.find(t=>t.jid===r.jid)||{wa:true,id:'wa-'+r.jid,jid:r.jid,name:r.name,posts:[],draft:drafts.get(r.jid)};
  if(fromThread){if(active.jid===t.jid)return;rememberDraft(fromThread)}
  await trackOpen(t,messages(t,'open'),fromThread?null:row);
  return active===t?t:null
 }
 function* contactNames(){
  if(mode==='new'&&live&&chatKind!=='agents'&&book&&!book.error)
   for(const c of book.entries)yield c.name
 }
 function populateContacts(){
  if(mode!=='new'||!inboxMain.allows('whatsapp')||!live||chatKind==='agents'){book=null;return}
  // Retain the list, search and in-flight recipient while a late sync
  // replaces the names. A message by itself never reloads the full book.
  const slot=book??={entries:[],limit:50};
  if(!slot.loading&&slot.rev!==contactRev){
   slot.loading=true;slot.rev=contactRev;
   ask('addressBook').then(r=>{
    if(!live||slot!==book||mode!=='new')return;
    slot.loading=false;
    if(slot.rev!==contactRev){makeList();return}
    slot.entries=r.contacts||[];slot.dir=null;
    slot.self=r.self;slot.error=r.error;
    const y=box.scrollTop;makeList();box.scrollTop=y
   })
  }
  if(book.dir!==stage.dir){
   book.dir=stage.dir;const locale=inboxLabel('he','en');
   book.entries.sort((a,b)=>a.name.localeCompare(b.name,locale))
  }
  const q=search.value.trim(),fold=s=>s.toLocaleLowerCase().replace(/[׳’']/g,'');
  if(q!==book.query){book.query=q;book.limit=50}
  const digits=q.replace(/[\s().\-]/g,''),match=fold(q);
  const people=new Set();
  for(const {chatPerson:t} of chatRows.children){
   if(!t?.jid)continue;
   people.add(t.jid);
   if(t.wa&&/^\d+@lid$/.test(t.jid)&&/^\+[1-9]\d{6,14}$/.test(t.identityPhone))
    people.add(t.identityPhone.slice(1)+'@s.whatsapp.net')
  }
  const newItems=document.createDocumentFragment();
  // The inbox can refresh during either the lookup or the history read.
  // Keep the busy button with its original cancellation and release hooks.
  const pending=openingRoom?.inbox&&openingRoom.generation===opening&&openingRoom.account===attempt?openingRoom.row:null;
  function entry(title,note,icon,action){
   const key=action.jid||action.phone;
   if(key&&pending?.contactKey===key){newItems.append(pending);return}
   const row=button('',()=>key?selectContact(row,action):action(),'contact waStart');
   row.contactKey=key;
   const info=node('div','about'),name=node('div','meta'),desc=node('div','summary');
   const label=node('strong','',title);label.dir='auto';name.append(label);
   const detail=node('small','',note);detail.dir='auto';desc.append(detail);info.append(name,desc);
   row.append(icon?iconEl(icon,'face'):node('span','face',Array.from(title)[0]),info);newItems.append(row)
  }
  if(!q){
   entry(inboxLabel('קבוצה חדשה','New group'),inboxLabel('בחירת משתתפים','Choose members'),'people',()=>{search.blur();setMode('inbox');openGroupCreator()});
   if(book.self)entry(inboxLabel('הודעות לעצמי','Message yourself'),inboxLabel('שמירה ב־WhatsApp','Save in WhatsApp'),'write',{jid:book.self})
  }else if(/^\+?[1-9]\d{6,14}$/.test(digits)){
   const phone='+'+digits.replace(/^\+/,'');
   const jid=phone.slice(1)+'@s.whatsapp.net';
   if(!people.has(jid)&&!book.entries.some(c=>c.jid===jid))entry(phone,inboxLabel('פתיחת שיחה ב־WhatsApp','Chat on WhatsApp'),'bubble',{phone})
  }
  const matches=book.entries.filter(c=>!people.has(c.jid)&&(!q||fold(c.name).includes(match)||/^\+?\d+$/.test(digits)&&('+'+c.jid.split('@')[0]).includes(digits)));
  for(const c of matches.slice(0,book.limit))entry(c.name,'+'+c.jid.split('@')[0],null,{jid:c.jid});
  if(matches.length>book.limit)newItems.append(button(inboxLabel('אנשי קשר נוספים','More contacts'),()=>{book.limit+=50;makeList()},'waLoad'));
  if(book.error)newItems.append(button(inboxLabel('טעינה חוזרת של אנשי הקשר','Retry loading contacts'),()=>{book=null;makeList()},'waLoad'));
  if(newItems.childNodes.length)chatRows.querySelector('.empty')?.remove();
  chatRows.prepend(newItems)
 }
