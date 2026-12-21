// A draft is a temporary projection. Never rewrite the conversation time,
// pin rank, last inbound event, archive membership or manual placement.
function draftInboxActivity(row){
 return row.pinned?0:Math.max(row.draftAt||0,row.draftSentAt||0)
}
function draftInboxOrder(a,b){
 if(a.pinned||b.pinned)return 0;
 const active=Number(!!(b.draft||b.draftPreview))-Number(!!(a.draft||a.draftPreview));
 if(active)return active;
 if(!draftInboxActivity(a)&&!draftInboxActivity(b))return 0;
 return Math.max(draftInboxActivity(b),b.posts?.at(-1)?.at||0)-Math.max(draftInboxActivity(a),a.posts?.at(-1)?.at||0)
}
// A saved list can place pinned chats at arbitrary positions. Lift only
// unpinned entries without mutating those positions or the underlying rank.
function sortDraftList(rows,list){
 rows.sort((a,b)=>list.rank.get(a.id)-list.rank.get(b.id));
 const raised=t=>!t.pinned&&!!(t.draft||t.draftPreview||t.draftSentAt>list.orderedAt);
 if(!rows.some(raised))return;
 const free=rows.filter(t=>!t.pinned);
 free.sort((a,b)=>Number(raised(b))-Number(raised(a))||(raised(a)?draftInboxOrder(a,b):0));
 let i=0;
 for(let j=0;j<rows.length;j++)if(!rows[j].pinned)rows[j]=free[i++]
}
function draftInboxPreview(row){
 if(!savedNotes.size)return row;
 const voice=savedNotes.get(noteKey(row.root||row));
 if(!voice||voice.draftAt<row.draftAt)return row;
 if(voice.route&&!(row.mainMembers||[row]).some(t=>voice.route===
   (t.wa?'whatsapp':t.feed==='telegram'?'telegram:'+t.id:t.feed==='genie'?t.address:null)))return row;
 const draftFeed=voice.route==='whatsapp'?'whatsapp':voice.route?.startsWith('telegram:')?'telegram':voice.route?'genie':undefined;
 return {...row,root:row.root||row,draft:'',draftFeed,draftPreview:voiceMessageLabel(Math.ceil(voice.elapsed/1000)),draftAt:voice.draftAt}
}

// Only the native Telegram adapter advertises its plain text draft slot.
// The clock also covers deletes, which have no remote text to compare.
// One write per destination can be in flight. A second edit supersedes
// the timer, but never changes the body of an already submitted RPC.
function createTelegramDrafts({ask,scope,lookup,drafts,editor}){
 const slots=new Map();
 let clock=0;
 function drop(id){
  clearTimeout(slots.get(id)?.timer);slots.delete(id)
 }
 function reset(){for(const id of slots.keys())drop(id)}
 function matches(s,t){return s.scope===scope()&&s.account===t?.account&&s.address===t?.address&&s.identityPhone===t?.identityPhone}
 function update(t,text,sent){
  if(!t?.telegramDrafts||!t.canSend||!t.account||!scope())return;
  let s=slots.get(t.id);
  if(!s||!matches(s,t)){
   drop(t.id);
   if(typeof t.savedDraft?.text!=='string')return;
   s={account:t.account,address:t.address,identityPhone:t.identityPhone,id:t.id,jid:t.sourceID,scope:scope(),base:t.savedDraft.text};
   slots.set(t.id,s)
  }
  // Clearing on Send is valid only for that exact route and revision. A
  // message passed in from another route cannot delete a remote draft.
  if(sent&&(s.local||(s.text??s.base)!==sent.value))return;
  if(s.conflict&&!text){drop(t.id);return}
  clearTimeout(s.timer);s.timer=null;
  s.stamp=++clock;s.text=text;s.dirty=true;
  // Private edits are never retried after leaving Incognito.
  s.local=sent?.privateSend||!!window.geniePrivacy?.incognito()||text.length>4096;
  if(!s.local&&!s.conflict)s.timer=setTimeout(()=>flush(s),sent?0:650)
 }
 async function flush(s){
  s.timer=null;
  if(s.busy||s.local||s.conflict||!s.dirty)return;
  const {id,account,address,jid,base:expected,text,stamp}=s;
  const current=()=>{
   const dest=lookup(id);
   return slots.get(id)===s&&stamp===s.stamp&&matches(s,dest)&&dest?.telegramDrafts&&
    dest.canSend&&!document.hidden&&!window.geniePrivacy?.incognito()
  };
  if(!current())return;
  s.busy=true;
  const result=text===expected?{saved:true}:await ask('telegram','draft',{jid,address,account,expected,text,current});
  if(slots.get(id)!==s)return;
  s.busy=false;
  if(result.saved)s.base=text;
  if(s.stamp!==stamp){
   if(!s.timer)flush(s);
   return
  }
  if(result.saved){
   s.stamp=++clock;s.dirty=false;
   const local=drafts.get(id);
   if(local?.value===text)local.synced=true
  }else if(result.error==='draft_changed'){
   s.conflict=true;
   notice(inboxLabel('הטיוטה השתנתה בטלגרם. העותק כאן נשמר בנפרד','Telegram draft changed. Your copy stays here.'))
  }else if(result.error!=='cancelled'){
   s.retryAfter=Date.now()+30000;
   notice(inboxLabel('הטיוטה עדיין לא סונכרנה עם טלגרם','Draft has not synced to Telegram yet'))
  }
 }
 function receive(t,snapshot){
  const {id,account,savedDraft:remote}=t;
  const s=slots.get(id);
  if(s&&!matches(s,t))drop(id);
  else if(s){
   if(s.busy||snapshot<s.stamp)return;
   if(s.dirty){
    if(!s.timer&&!s.local&&!s.conflict&&(!s.retryAfter||Date.now()>=s.retryAfter))flush(s);
    return
   }
   drop(id)
  }
  const old=drafts.get(id);
  if(!scope()||!t.telegramDrafts||(!old&&!remote?.text))return;
  // Leave local revisions alone, including handoffs, queued sends, and
  // drafts created by the user before this snapshot reached the device.
  if(old&&old.account===account&&old.scope===scope()&&(!old.synced||old.pending))return;
  if(old?.scope===scope()&&old?.account===account&&old.value===remote?.text)return;
  if(remote?.text)drafts.set(id,{feed:'telegram',account,scope:scope(),value:remote.text,at:remote.at,synced:true});
  else drafts.delete(id);
  editor(t,old,drafts.get(id))
 }
 return {snapshot:()=>clock,update,receive,reset}
}
