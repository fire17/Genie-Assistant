// The provider's archived bit belongs to the provider. A local choice can
// hide a live conversation or keep a source-archived one in Genie's inbox.
// Only scoped conversation IDs and explicit choices persist on this device.
const inboxArchive=(()=>{
 const store='genie.inbox.archive.v1',l=inboxLabel;
 function read(){
  const entries=localRead(store,[]);
  return new Map(Array.isArray(entries)?entries.filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string'&&typeof pair[1]==='boolean'):[])
 }
 let choices=read();
 const temporary=new Map();
 function key(t){
  if(t.wa)return JSON.stringify(['wa',t.archiveOwner||'',t.jid]);
  if(t.feed)return JSON.stringify([t.feed,t.account||'',t.sourceID]);
  if(t.providerRoom)return JSON.stringify(['provider',t.archiveOwner,t.providerRoom]);
  if(t.peer)return JSON.stringify(['peer',t.key]);
  return JSON.stringify(['local',t.id])
 }
 // A legacy bridge without an account ID may still archive for this session.
 // Never carry that decision to a different signed-in account.
 const transient=t=>t.wa&&!t.archiveOwner;
 function snapshot(t){
  const group=t.archiveMembers||[t.root||t],ids=group.map(key),source=!!(t.wa&&t.archived);
  const overrides=group.map((m,i)=>(transient(m)?temporary:choices).get(ids[i]));
  const here=group.every((m,i)=>overrides[i]??!!m.archived);
  const local=overrides.some(v=>v!==undefined);
  const scope=source?(here&&local?'both':'whatsapp'):here?'genie':'';
  return {id:ids[0],target:ids.length>1?JSON.stringify(ids):ids[0],source,here,local,scope,ids,overrides,
   legacy:!t.wa&&!!t.archived,temporary:transient(group[0]),merged:ids.length>1,
   mainMembers:t.mainMembers||t.archiveMembers}
 }
 // The source filters visit every route, including hidden ones. Avoid
 // allocating action snapshots just to read one archive flag.
 const memberArchived=t=>(transient(t)?temporary:choices).get(key(t))??!!t.archived;
 const archived=t=>t.archiveMembers?t.archiveMembers.every(memberArchived):memberArchived(t.root||t);
 function write(states,flag,undo=false){
  const next=read(),temp=new Map(temporary);
  for(const s of states)for(const [i,id] of s.ids.entries()){
   const dest=i===0&&s.temporary?temp:next;
   // Returning an unarchived source to the inbox resumes normal mirroring.
   const value=undo?s.overrides[i]:flag||i===0&&(s.source||s.legacy)?flag:undefined;
   if(value===undefined)dest.delete(id);
   else dest.set(id,value)
  }
  try{
   if(next.size)localStorage.setItem(store,JSON.stringify([...next]));
   else localStorage.removeItem(store)
  }catch{notice(l('אין אפשרות לשמור את הארכיון במכשיר','Couldn’t save the archive on this device'));return false}
  choices=next;temporary.clear();
  for(const [id,on] of temp)temporary.set(id,on);
  return true
 }
 const localLabel=flag=>flag?l('העברה לארכיון בג׳יני בלבד','Archive in Genie only'):l('הוצאה מהארכיון בג׳יני בלבד','Unarchive in Genie only');
 const report=flag=>notice(flag?l('הועבר לארכיון בג׳יני בלבד','Archived in Genie only'):l('הוחזר לשיחות בג׳יני בלבד','Restored in Genie only'));
 function badge(s){
  const labels={genie:l('ג׳יני בלבד','Genie only'),both:l('ג׳יני ו־WhatsApp','Genie + WhatsApp'),whatsapp:'WhatsApp'};
  const b=node('span','archiveScope',labels[s.scope]);b.dataset.scope=s.scope;
  b.prepend(iconEl('archive'));
  b.setAttribute('aria-label',l('בארכיון · ','Archived in ')+labels[s.scope]);
  return b
 }
 const entry=btn(null,'',()=>setMode('archive'));
 entry.id='archiveEntry';entry.hidden=true;chatRows.before(entry);
 function shortcut(visible){
  if(entry.hidden===visible)entry.hidden=!visible;
  if(visible&&(!entry.childElementCount||entry.dir!==stage.dir)){
   entry.dir=stage.dir;
   entry.replaceChildren(iconEl('archive'),node('span','',l('ארכיון','Archive')),iconEl('next'))
  }
 }
 function current(s,undo=false){
  let t;
  if(undo){
   // A successful move removes the row from the active view. Rebuild
   // just the original routes, even if other sources are now visible.
   const row=inboxSource(true).find(r=>(r.archiveMembers||[r]).some(m=>key(m)===s.id));
   if(!row)return;
   const members=(row.archiveMembers||[row]).filter(m=>s.ids.includes(key(m)));
   if(members.length!==s.ids.length||members.some(m=>archived(m)!==s.here))return;
   t={...members[0],root:members[0],archiveMembers:members}
  }else t=inboxSource().find(t=>key(t)===s.id);
  if(!t||t.wa&&t.archiveOwner!==window.waChat.archiveOwner)return;
  const state=snapshot(t);
  if(s.target!==state.target||s.here!==state.here||s.source!==state.source)return;
  return t.root||t
 }
 const changed=()=>notice(l('השיחה השתנתה. יש לבחור אותה שוב','Chat changed. Select it again.'));
 // Called only by a control which explicitly names WhatsApp. A rejected
 // or not-yet-cached request must not invent a successful local mirror.
 const pending=new Set();
 async function both(list,flag){
  if(list.some(s=>pending.has(s.id))){notice(l('ממתינים לסנכרון WhatsApp','Waiting for WhatsApp sync'));return false}
  for(const s of list)pending.add(s.id);
  try{return await updateBoth(list,flag)}
  finally{for(const s of list)pending.delete(s.id)}
 }
 async function updateBoth(list,flag){
  let count=0;
  for(const s of list){
   const t=current(s);
   if(!t?.wa||!window.waChat.live){changed();break}
   if(s.source!==flag){
    const r=await window.waChat.action(t,'archive',{flag});
    if(r.error||r.cached===false){
     notice(r.cached===false?l('ממתינים לסנכרון WhatsApp','Waiting for WhatsApp sync'):
      l('הארכיון לא עודכן ב־WhatsApp','Couldn’t update the WhatsApp archive'));
     break
    }
    if(t.archiveOwner!==window.waChat.archiveOwner||!window.waChat.rows.includes(t)||key(t)!==s.id){changed();break}
    t.archived=flag;
    if(flag)t.pinned=false
   }
   // Keep a later local decision if it arrived while the source was busy.
   if(s.ids.some((id,i)=>(s.temporary&&i===0?temporary:choices).get(id)!==s.overrides[i])){changed();break}
   if(!write([{...s,source:flag}],flag))break;
   count++
  }
  makeList();
  if(count===list.length)notice(flag?l('הועבר לארכיון בג׳יני וב־WhatsApp','Archived in Genie and WhatsApp'):l('הוחזר לשיחות בג׳יני וב־WhatsApp','Restored in Genie and WhatsApp'));
  else if(list.length>1)notice(l('עודכנו '+count+' מתוך '+list.length,'Updated '+count+' of '+list.length));
  return count===list.length
 }
 function roomOptions(t){
  const state=snapshot(inboxSource().find(x=>key(x)===key(t))||t),flag=!state.here;
  const result=[['archive',localLabel(flag),()=>{
   if(active!==t||!current(state))return changed();
   if(write([state],flag)){leaveRoom();report(flag)}
  }]];
  const pinned=t.pinned;
  if(t.wa)result.push(['archive',state.source?l('הוצאה מהארכיון ב־WhatsApp','Unarchive chat in WhatsApp'):
   pinned?l('הסרת הצמדה והעברה לארכיון ב־WhatsApp','Unpin and archive in WhatsApp'):
    l('העברה לארכיון ב־WhatsApp','Archive chat in WhatsApp'),async()=>{
   if(!pinned&&t.pinned)return changed();
   if(active===t&&await both([state],!state.source)&&active===t)leaveRoom()
  }]);
  return result
 }
 window.addEventListener('storage',e=>{
  if(e.key!==store&&e.key!==null)return;
  choices=read();if(!active)makeList()
 });
 return {key,transient,archived,snapshot,write,localLabel,report,badge,shortcut,current,both,roomOptions,changed,
  resetSession:()=>temporary.clear()}
})();
