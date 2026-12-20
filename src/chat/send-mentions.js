// Participant lookups carry only a group ID. Search queries and draft marks
// stay on this device until the owner explicitly asks to review a send.
const tagging=(()=>{
 const drafts=new Map(),panel=node('div','waTagPanel'),chips=node('div','waTagPicks');
 let room=null,members=null,lookup=null,version=0,focus=-1,pending=null,editing=null;
 const label=(en,he)=>stage.dir==='ltr'?en:he;
 const group=t=>t?.wa&&t.group&&t.jid?.endsWith('@g.us');
 panel.hidden=chips.hidden=true;
 panel.setAttribute('role','group');
 by('sendForm').before(panel,chips);
 function hide(){panel.hidden=true;panel.replaceChildren();focus=-1}
 function bind(t){
  version++;hide();chips.hidden=true;chips.replaceChildren();
  room=group(t)?t:null;lookup=members=pending=editing=null;
  if(room)render(t.jid)
 }
 function forget(){drafts.clear();bind(null)}
 const valid=(text,m)=>Number.isInteger(m.start)&&Number.isInteger(m.end)&&m.start>=0&&m.end<=text.length&&m.end>m.start+1&&text[m.start]==='@'&&
  (!m.start||/\s/u.test(text[m.start-1]))&&!/^[\p{L}\p{N}\p{M}_]/u.test(text.slice(m.end))&&/^\d+@(s\.whatsapp\.net|lid)$/.test(m.jid);
 function restore(t,refs){
  if(!group(t))return;
  drafts.delete(t.jid);
  if(refs?.length&&refs.every(mark=>valid(t.draft,mark)))drafts.set(t.jid,{text:t.draft,refs})
 }
 function get(jid,text){
  const item=drafts.get(jid);
  return item?.text===text?item.refs:[]
 }
 function ready(t){
  if(!group(t))return [];
  const shift=draft.value.length-draft.value.trimStart().length;
  return get(t.jid,draft.value).map(({start,end,jid})=>({start:start-shift,end:end-shift,jid}))
 }
 function render(jid){
  if(room?.jid!==jid)return;
  const item=drafts.get(jid);
  chips.replaceChildren();chips.hidden=!item;
  if(!item)return;
  for(const ref of item.refs){
   const name=item.text.slice(ref.start,ref.end);
   const button=btn('','waTagPill',e=>{
    if(!e.isTrusted||room!==active||drafts.get(jid)!==item||item.text!==draft.value)return;
    // Leave the visible words intact when removing notification metadata.
    item.refs=item.refs.filter(m=>m!==ref);
    if(!item.refs.length)drafts.delete(jid);
    const s=pendingText(room);if(s)s.edited=true;
    hide();render(jid);rememberDraft(room,true,true)
   });
   const identity=ref.jid.endsWith('@lid')?'ID '+ref.jid.split('@')[0]:'+'+ref.jid.split('@')[0];
   button.title=identity;
   button.setAttribute('aria-label',label('Remove mention ','הסרת אזכור ')+name+' '+identity);
   button.append(node('bdi','',name),node('span','','×'));chips.append(button)
  }
 }
 function reconcile(t,text){
  if(!group(t))return false;
  const item=drafts.get(t.jid),adding=t===room?pending:null,edit=t===room?editing:null;
  if(t===room)pending=editing=null;
  if(!item&&!adding)return false;
  const old=item?.text||'';
  if(old===text&&!adding&&!edit)return false;
  // Preserve only marks wholly before/after the changed range. Use the
  // actual edit selection to disambiguate identical neighboring names.
  let start=0,end=old.length,shift=text.length-old.length;
  const span=edit?.text===old?edit:null;
  while(start<old.length&&start<text.length&&start<(span?.start??Infinity)&&old[start]===text[start])start++;
  while(end>start&&end+shift>start&&end>(span?.end??0)&&old[end-1]===text[end+shift-1])end--;
  const refs=[];
  for(const ref of item?.refs||[]){
   if(ref.end<=start)refs.push(ref);
   else if(ref.start>=end)refs.push({...ref,start:ref.start+shift,end:ref.end+shift})
  }
  if(adding)refs.push(adding);
  const next=refs.filter(m=>valid(text,m)).sort((a,b)=>a.start-b.start);
  if(next.length)drafts.set(t.jid,{text,refs:next});else drafts.delete(t.jid);
  render(t.jid);return true
 }
 function token(){
  if(!room||room!==active||!live||draft.selectionStart!==draft.selectionEnd||document.activeElement!==draft||dictate?.on)return null;
  const end=draft.selectionEnd;
  const match=/(?:^|\s)@([\p{L}\p{M}\p{N}_.+-]*)$/u.exec(draft.value.slice(0,end));
  if(!match||/^[\p{L}\p{M}\p{N}_]/u.test(draft.value.slice(end)))return null;
  const start=end-match[1].length-1;
  if(get(room.jid,draft.value).some(m=>m.start<=start&&m.end>=end))return null;
  return {start,end,filter:match[1].toLocaleLowerCase()}
 }
 function pick(m,q){
  const current=token();
  if(!current||current.start!==q.start||current.end!==q.end||current.filter!==q.filter||!members?.includes(m))return hide();
  const name='@'+m.name,insert=name+' ';
  if(draft.maxLength>0&&draft.value.length+insert.length-(q.end-q.start)>draft.maxLength){hide();notice(label('Message too long','ההודעה ארוכה מדי'));return}
  pending={start:q.start,end:q.start+name.length,jid:m.jid};
  editing={text:draft.value,start:q.start,end:q.end};
  draft.setRangeText(insert,q.start,q.end,'end');
  hide();updateDraft();draft.focus({preventScroll:true})
 }
 function draw(){
  hide();
  const q=token();if(!q)return;
  panel.hidden=false;
  panel.setAttribute('aria-label',label('Mention a participant','אזכור משתתף'));
  if(!members){panel.append(node('div','waTagHint',label('Loading group…','טעינת משתתפים…')));return}
  for(const m of members){
   if(q.filter&&!(m.name+' '+m.identity).toLocaleLowerCase().includes(q.filter))continue;
   const button=btn('','waTagChoice',e=>{if(e.isTrusted)pick(m,q)});
   button.append(node('span','waTagMark','@'),node('bdi','',m.name),node('small','',m.identity));
   panel.append(button)
  }
  if(!panel.childElementCount)hide()
 }
 async function suggest(event){
  if(!event.isTrusted||event.isComposing||!token())return hide();
  if(members||lookup)return draw();
  if(!event.data?.includes('@')||!['insertText','insertCompositionText'].includes(event.inputType))return hide();
  const generation=version;
  lookup=ask('mentionRoster',{jid:room.jid});draw();
  const result=await lookup;
  if(version!==generation)return;
  lookup=null;
  if(!Array.isArray(result.members)){
   if(!panel.hidden)notice(label('Cannot load participants','לא ניתן לטעון את המשתתפים'));
   return hide()
  }
  members=result.members;
  if(!panel.hidden)draw()
 }
 draft.addEventListener('beforeinput',()=>{if(room)editing={text:draft.value,start:draft.selectionStart,end:draft.selectionEnd}});
 draft.addEventListener('input',suggest);
 panel.addEventListener('pointerdown',e=>e.preventDefault());
 panel.addEventListener('mousedown',e=>e.preventDefault());
 document.addEventListener('pointerdown',e=>{if(!panel.hidden&&!panel.contains(e.target)&&e.target!==draft)hide()},true);
 draft.addEventListener('keydown',e=>{
  if(panel.hidden||e.isComposing||e.shiftKey||!['Escape','ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.key==='Escape')return hide();
  const rows=panel.querySelectorAll('button');
  if(e.key==='Enter'){
   if(e.isTrusted&&rows[focus]){const q=token(),member=members?.filter(m=>q&&(m.name+' '+m.identity).toLocaleLowerCase().includes(q.filter))[focus];if(member)pick(member,q)}
   else hide();
   return
  }
  if(!rows.length)return;
  focus=(focus+(e.key==='ArrowDown'?1:focus<0?0:-1)+rows.length)%rows.length;
  rows.forEach((b,i)=>b.classList.toggle('active',i===focus));
  rows[focus].scrollIntoView({block:'nearest'})
 },true);
 return {forget,bind,get,ready,reconcile,restore,hide,pause(){chips.hidden=true;chips.replaceChildren()}}
})();
