// Only the picker can mint a forward grant. Choosing a row, returning from
// the group creator or typing a caption never sends anything.
const ipFrequency=new WeakMap();
function sendTo(items){
 const s=items[0],values=items.map(x=>x.post),wa=window.waChat,owner=wa.archiveOwner;
 const source=s.chat.jid,check=webShares.guard(items);
 if(!owner||!check()||!webShares.canForward(items))return webShares.stale();
 const media=values.some(p=>mediaLabel(p)),mixed=values.length>1&&media;
 const text=values.map(content).join('\n');
 const original=mixed?{before:source,forwardItems:values.map(p=>({id:p.id,revision:p.textRev||p.thumbRev}))}:
  media?{before:source,id:s.post.id,revision:s.post.thumbRev}:null;
 const recipients=new Map(),added=new Map();
 let busy=false,broadcast=false,limit=45;
 const {pane,list,header}=frame(s,l('העברה אל','Send to'),'');
 pane.classList.add('ipPicker');webShares.sheet(list);
 const exit=()=>{if(!busy)iosMenu.start(items,'forward')};
 const done=action('cancel',l('ביטול','Cancel'),'x',exit,'selClose');
 const group=action('newGroup',l('קבוצה חדשה','New group'),null,e=>{
  if(!e.isTrusted||!current())return;
  wa.openGroupCreator(data=>{
   if(!current()||!data?.created||!data.cached||!data.jid||!data.name)return;
   const t={wa:true,archiveOwner:owner,jid:data.jid,name:data.name,group:true,posts:[]};
   added.set(t.jid,t);query.value='';toggle(t);render()
  })
 });
 const heading=node('strong','',l('העברה אל','Send to'));
 header.replaceChildren(done,heading,group);
 const query=node('input','selQuery');query.type='search';query.dir='auto';
 query.placeholder=l('חיפוש','Search');query.setAttribute('aria-label',query.placeholder);
 const options=node('div','ipTargets');
 const pick=node('div','selChoices');
 const foot=node('div','ipFoot'),compose=node('div','ipCaption'),dest=node('div','ipDest');
 const note=node('textarea','webForwardNote');note.rows=2;note.dir='auto';note.maxLength=2000;
 note.placeholder=l('הוספת הודעה','Add a message');note.setAttribute('aria-label',note.placeholder);
 const cover=action('preview',webShares.detail(items),null,()=>{excerpt.hidden=!excerpt.hidden});
 const pic=iosMenu.thumb(s);
 cover.replaceChildren(pic||iconEl(media?'previewVideo':'selForward'));
 if(items.length>1)cover.append(node('i','',items.length));
 const excerpt=node('div','ipExcerpt');excerpt.dir='auto';excerpt.hidden=true;
 excerpt.textContent=values.map(p=>p.kind==='text'?content(p):[mediaLabel(p),p.filename,p.caption].filter(Boolean).join(' · ')).join('\n');
 const names=node('div','ipNames');names.setAttribute('aria-live','polite');
 const send=action('submit',l('העברה','Forward'),null,submit,'selPrimary');
 const status=node('div','ipStatus');status.setAttribute('role','status');
 compose.append(cover,note);dest.append(names,send);foot.append(excerpt,compose,status,dest);
 list.replaceChildren(options,pick);list.before(query);pane.append(foot);
 const more=btn(l('הצגת עוד','Show more'),'ipMore',async()=>{
  if(!current())return;
  const y=list.scrollTop;
  if(limit>=wa.rows.length&&wa.loadMoreContacts){more.disabled=true;await wa.loadMoreContacts();more.disabled=false}
  if(!current())return;
  limit+=60;render();list.scrollTop=y
 });
 const contacts=()=>[...new Map([...added.values(),...wa.rows].filter(t=>t.wa&&t.jid&&t.archiveOwner===owner).map(t=>[t.jid,t])).values()];
 const current=()=>!busy&&pane.isConnected&&selected===s&&wa.archiveOwner===owner&&check();
 function toggle(t){
  if(!current())return webShares.stale();
  if(recipients.has(t.jid)){
   recipients.delete(t.jid);
   if(!recipients.size)note.value=''
  }
  else if(recipients.size>=5){status.textContent=l('עד חמש שיחות בכל פעם','Choose up to five chats');return}
  else recipients.set(t.jid,{jid:t.jid,name:t.name,group:!!t.group,t});
  status.textContent='';sync()
 }
 function sync(){
  for(const b of pick.querySelectorAll('button[data-pick]'))b.setAttribute('aria-pressed',recipients.has(b.recipient.jid));
  names.replaceChildren();
  for(const {name,t} of recipients.values()){
   const b=btn(name,'',()=>toggle(t));b.dir='auto';b.setAttribute('aria-label',l('הסרה של ','Remove ')+name);
   names.append(b)
  }
  dest.hidden=!recipients.size;send.disabled=!recipients.size;options.hidden=!!query.value.trim();
  for(const b of options.children)b.disabled=!!recipients.size;
  group.disabled=recipients.size>=5||broadcast
 }
 function section(title,rows){
  if(!rows.length)return;
  const group=node('div','ipPeople');pick.append(node('h3','',title),group);
  for(const t of rows){
   const b=btn('','selPerson',()=>toggle(t));b.recipient=t;b.dataset.pick='';
   const label=node('span');label.append(node('bdi','',t.name));
   const preview=t.group?l('קבוצה','Group'):t.identityPhone;
   if(preview)label.append(node('small','',preview));
   b.append(avatar(t,true),label);group.append(b)
  }
 }
 function render(){
  const term=query.value.trim().toLocaleLowerCase();
  const visible=contacts().filter(t=>(!broadcast||!t.group)&&(!term||t.name.toLocaleLowerCase().includes(term)||t.identityPhone?.includes(term)));
  const recent=visible.slice().sort((a,b)=>(b.inboxPreview?.at||0)-(a.inboxPreview?.at||0));
  const score=t=>(ipFrequency.get(t)||0)*5+(t.posts||[]).filter(p=>p.mine).length+(t.fav?1:0);
  const frequent=term?[]:visible.filter(score).sort((a,b)=>score(b)-score(a)).slice(0,5);
  pick.replaceChildren();
  section(l('אנשי קשר תכופים','Frequently contacted'),frequent);
  section(term?l('תוצאות','Search results'):l('שיחות אחרונות','Recent chats'),recent.filter(t=>!frequent.includes(t)).slice(0,limit));
  if(visible.length>limit+frequent.length||wa.loadMoreContacts)pick.append(more);
  if(!visible.length)pick.prepend(node('p','',l('לא נמצאה שיחה','No chats found')));
  sync()
 }
 if(navigator.share&&items.every(x=>webShares.eligible(x.post))){
  options.append(action('otherApps',l('שיתוף לסטטוס דרך WhatsApp…','Share to status via WhatsApp…'),'webExport',
   e=>{if(current())webShares.share(items,e)}))
 }
 const cast=action('broadcast',l('תפוצה אישית חדשה','New private broadcast'),'people',()=>{
  if(!current()||recipients.size)return;
  broadcast=!broadcast;cast.setAttribute('aria-pressed',broadcast);
  heading.textContent=broadcast?l('תפוצה','Broadcast'):l('העברה אל','Send to');
  cast.lastChild.textContent=broadcast?l('חזרה לכל השיחות','Show all chats'):l('תפוצה אישית חדשה','New private broadcast');
  render()
 });
 options.append(cast);
 query.oninput=()=>{limit=45;render();list.scrollTop=0};
 note.oninput=()=>{status.textContent=media&&note.value.trim()?l('הטקסט יישלח אחרי המדיה','The message will follow the media'):''};
 render();returnStep=exit;done.focus({preventScroll:true});
 async function submit(e){
  if(!e.isTrusted||busy||!recipients.size||send.disabled)return;
  if(!current())return webShares.stale();
  const chosen=[...recipients.values()],extra=note.value.trim(),steps=[];
  function validReview(){
   if(!pane.isConnected||selected!==s||wa.archiveOwner!==owner||!check()||!webShares.canForward(items)||
      note.value.trim()!==extra||chosen.length!==recipients.size)return false;
   const all=contacts();
   return chosen.every(({t,jid,name,group})=>recipients.get(jid)?.t===t&&t.jid===jid&&
    all.some(r=>r.jid===jid&&r.name===name&&!!r.group===group))
  }
  if(!validReview())return webShares.stale();
  for(const {t,jid} of chosen){
   if(media)steps.push({t,op:'forwardMedia',params:original});
   if(!media||extra)steps.push({t,op:'send',params:media?{text:extra}:{text:text+(extra?'\n\n'+extra:''),flag:true}})
  }
  const grant=bindWhatsAppTap?.forward?.(e,steps.map(({t,op,params})=>({op,jid:t.jid,...params})),validReview);
  if(!grant)return webShares.stale();
  busy=true;send.disabled=done.disabled=group.disabled=true;
  note.readOnly=query.readOnly=true;list.inert=names.inert=true;returnStep=()=>{};
  let sent=0;
  for(const [i,{op,params,t}] of steps.entries()){
   if(!validReview())break;
   status.textContent=l('בהעברה · ','Forwarding · ')+(i+1)+' / '+steps.length;
   const result=await grant(()=>wa.action(t,op,params)).catch(()=>({error:'connection'}));
   if(result?.error||!result){
    if(!pane.isConnected)return;
    if(chosen.length===1&&mixed&&i===0&&result?.failed)
     return forwardResult(s,values.map(p=>mediaLabel(p)||l('טקסט','Text')),result);
    const {list:report}=frame(s,l('ההעברה נעצרה','Forwarding stopped'),l('יש לבדוק לפני ניסיון נוסף','Check before retrying'));
    steps.forEach(({t,op},index)=>{
     const outcome=index<sent?l('נשלח','Sent'):index>sent?l('דולג','Skipped'):l('יש לבדוק את השיחה','Check the conversation');
     report.append(node('div','selText',t.name+' · '+(op==='send'?l('טקסט','Text'):l('מדיה','Media'))+' · '+outcome))
    });
    report.append(action('done',l('סיום','Done'),'x',close));return
   }
   sent++;if(!media||op==='forwardMedia')ipFrequency.set(t,(ipFrequency.get(t)||0)+1)
  }
  if(!pane.isConnected)return;
  close();
  notice(sent===steps.length?l('הועבר בהצלחה','Forwarded'):l('הבחירה השתנתה. יש לבדוק את השיחות','Selection changed. Check the chats.'))
 }
}
