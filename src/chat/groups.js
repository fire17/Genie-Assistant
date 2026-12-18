// Shared linked-group details. Every mutation uses the same reviewed version
// and goes through the host's separate confirmation before reaching WhatsApp.
function groupProfile(person,group,show,profile,body,item){
 const root=item('people','משתתפים והגדרות קבוצה','WhatsApp',open);
 root.classList.add('waGroupOpen');group.prepend(root);
 let busy=false;
 const current=el=>live&&active===person&&el.isConnected&&!chatInfo.hidden;
 const failures={restricted:'ניהול הקבוצה אינו זמין בחשבון הזה',offline:'נדרש חיבור ל־WhatsApp',changed:'הקבוצה השתנתה. יש לבדוק את הפרטים מחדש',invite:'נדרשת הזמנה פרטית דרך WhatsApp',already:'איש הקשר כבר בקבוצה',denied:'WhatsApp לא אישר את השינוי'};
 async function open(){
  show('פרטי הקבוצה',profile);
  const pending=node('div','gpHint','טוען משתתפים…');pending.setAttribute('role','status');body.append(pending);
  const data=await ask('group',{jid:person.jid});
  if(!current(pending))return;
  if(data.error||!Array.isArray(data.members)){
   pending.textContent=failures[data.error]||'לא ניתן לטעון את פרטי הקבוצה';
   body.append(btn('ניסיון נוסף','infoJump',open));return
  }
  const title=data.subject||person.name;
  const members=data.members.sort((a,b)=>((+b.self*4 + +b.owner*2 + +b.admin)-(+a.self*4 + +a.owner*2 + +a.admin))||a.name.localeCompare(b.name,'he'));
  const ids=new Set(members.map(m=>m.jid));
  const role=m=>m.owner?'מייסד/ת הקבוצה':m.admin?'ניהול הקבוצה':'משתתף/ת';
  async function update(el,op,extra={}){
   if(busy||!current(el))return;
   busy=true;el.disabled=true;
   const r=await ask(op,{jid:person.jid,name:title,before:data.version,...extra});
   busy=false;el.disabled=false;
   if(!current(el))return;
   if(r.error||!r.changed){
    if(r.error==='cancelled')return;
    notice(failures[r.error]||'לא קיבלנו אישור מ־WhatsApp. כדאי לרענן לפני ניסיון נוסף');
    if(r.error==='changed')open();
    return
   }
   if(op==='groupSubject'){
    person.name=extra.text;
    who.querySelector('strong').textContent=extra.text
   }
   notice('הקבוצה עודכנה ב־WhatsApp');open()
  }
  function edit(topic){
   show(topic?'תיאור הקבוצה':'שם הקבוצה',main);
   const field=node(topic?'textarea':'input','gpEdit');
   const original=(topic?data.topic:title)||'';
   field.dir='auto';field.maxLength=topic?2048:100;field.value=original;
   field.placeholder=topic?'תיאור הקבוצה':'שם הקבוצה';field.setAttribute('aria-label',field.placeholder);
   const save=btn('שמירה','infoJump',()=>update(save,topic?'groupTopic':'groupSubject',{text:field.value.trim()}));
   save.disabled=true;field.oninput=()=>save.disabled=(!topic&&!field.value.trim())||original===field.value.trim();
   body.append(field,save);field.focus()
  }
  function toggle(op,label,value){
   const row=item('settings',label,value?'מנהלים בלבד':'כל המשתתפים',()=>update(row,op,{flag:!value}));
   return row
  }
  function memberAction(m,block,op,label,icon){
   const row=item(icon,label,m.name,()=>update(row,op,{id:m.jid,text:m.name}));
   if(op==='groupRemove')row.classList.add('gpDanger');
   block.append(row)
  }
  function personCard(m){
   show('פרטי משתתף',main);
   const card=node('div','gpHero'),block=node('div','infoBlock');
   card.append(node('strong','',m.name),node('small','',role(m)));body.append(card,block);
   memberAction(m,block,m.admin?'groupDemote':'groupPromote',m.admin?'ביטול הרשאת ניהול':'מינוי לניהול הקבוצה','settings');
   memberAction(m,block,'groupRemove','הסרה מהקבוצה','selDelete')
  }
  function memberRow(m,adding=false){
   const enabled=adding||data.admin&&!m.self&&!m.owner;
   const row=enabled?btn(null,'gpMember',()=>adding?update(row,'groupAdd',{id:m.jid,text:m.name}):personCard(m)):node('div','gpMember');
   const glyph=node('span','gpGlyph',Array.from(m.name)[0]||'•');
   const name=node('bdi','',m.name+(m.self?' · אני':''));
   row.append(glyph,name);
   if(m.admin)row.append(node('small','',m.owner?'מייסד/ת':'מנהל/ת'));
   if(enabled)row.append(iconEl(adding?'plus':'next','infoChevron'));
   return row
  }
  function searchField(label){
   const field=node('label','lookup'),input=node('input');
   input.type='search';input.dir='auto';input.maxLength=100;input.placeholder=label;input.setAttribute('aria-label',label);
   field.append(iconEl('search'),input);body.append(field);return input
  }
  function add(){
   show('הוספת משתתף',main);
   const input=searchField('חיפוש בשיחות WhatsApp'),block=node('div','infoBlock');
   body.append(block);
   let ticket=0,timer;
   async function load(offset=0){
    if(!current(block))return;
    const seq=++ticket;
    if(!offset)block.replaceChildren();
    const wait=node('div','gpHint','טוען…');block.append(wait);
    const result=await ask('list',{offset,text:input.value.trim()});
    if(!current(block)||seq!==ticket)return;
    wait.remove();
    if(result.error){block.append(btn('ניסיון נוסף','infoJump',()=>load(offset)));return}
    for(const m of result.chats)if(!m.group&&!ids.has(m.jid))block.append(memberRow(m,true));
    if(result.more&&result.chats.length){
     const more=btn('הצגת שיחות נוספות','gpMore',()=>{more.remove();load(offset+result.chats.length)});
     block.append(more)
    }
    if(!block.children.length)block.append(node('div','gpHint','לא נמצאו אנשים להוספה'))
   }
   input.oninput=()=>{++ticket;block.replaceChildren();clearTimeout(timer);timer=setTimeout(()=>load(),210)};
   load()
  }
  // Showing a bearer link is a separate, reviewed read. Keep the value only
  // in this short-lived panel, never in a chat model, an anchor or storage.
  async function invitation(event){
   if(!event.isTrusted||document.hidden||!data.admin||busy||!current(event.currentTarget))return;
   show('קישור הזמנה לקבוצה',main);
   const panel=node('section','gpInvite'),status=node('div','gpHint','ממתינים לאישור…');
   status.setAttribute('role','status');
   panel.append(status);body.append(panel);
   let closed=false;
   const observer=new MutationObserver(()=>{if(!current(panel))dispose()});
   function dispose(){
    if(closed)return;
    closed=true;observer.disconnect();
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',leave);
    window.removeEventListener('waHideInvitation',leave);
    const label=panel.querySelector('.gpInviteCode');
    if(label)label.textContent='';
    panel.replaceChildren()
   }
   function leave(){dispose();if(current(panel))main()}
   function visibility(){if(document.hidden)leave()}
   observer.observe(chatInfo,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('pagehide',leave);
   window.addEventListener('waHideInvitation',leave);
   const result=await ask('groupInvite',{jid:person.jid,name:data.subject||'',before:data.version});
   if(closed||document.hidden||!current(panel)){dispose();return}
   if(result.error||typeof result.invite!=='string'||!/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+$/.test(result.invite)){
    leave();
    if(result.error!=='cancelled')notice(failures[result.error]||'לא ניתן להציג את קישור ההזמנה');
    return
   }
   const code=node('bdi','gpInviteCode',result.invite);
   delete result.invite;code.dir='ltr';
   const copy=btn('העתקת הקישור','infoJump',async e=>{
    if(!e.isTrusted||closed||!current(panel)||document.hidden||copy.disabled)return;
    copy.disabled=true;
    try{
     await navigator.clipboard.writeText(code.textContent);
     if(!closed&&current(panel)){leave();notice('קישור ההזמנה הועתק')}
    }catch{
     if(!closed&&current(panel)){
      copy.disabled=false;
      status.textContent='לא ניתן להעתיק אוטומטית. אפשר לסמן את הקישור ולהעתיק ידנית.'
     }
    }
   });
   copy.prepend(iconEl('selCopy'));
   status.textContent='מי שיקבל את הקישור יוכל להצטרף לקבוצה או לבקש אישור להצטרף.';
   panel.replaceChildren(node('strong','',title),code,status,copy)
  }
  function main(){
   show('פרטי הקבוצה',profile);
   const hero=node('div','gpHero'),block=node('div','infoBlock');
   hero.append(node('strong','',title),node('small','',data.topic||'אין תיאור לקבוצה'));
   body.append(hero,block);
   if(data.admin||!data.locked)block.append(item('write','עריכת שם הקבוצה',null,()=>edit(false)),item('selInfo','עריכת תיאור הקבוצה',null,()=>edit(true)));
   if(data.admin)block.append(toggle('groupAnnounce','שליחת הודעות',data.announce),toggle('groupLock','עריכת פרטי הקבוצה',data.locked));
   if(data.admin)block.append(item('clip','קישור הזמנה לקבוצה',null,invitation));
   if(data.canAdd)block.append(item('plus','הוספת משתתף',null,add));
   body.append(sectionTitle(members.length+' משתתפים'));
   const input=searchField('חיפוש משתתף'),list=node('div','infoBlock gpMembers');body.append(list);
   function render(){
    const search=input.value.trim().toLowerCase(),matches=members.filter(m=>m.name.toLowerCase().includes(search));
    list.replaceChildren();
    if(!matches.length)list.append(node('div','gpHint','לא נמצאו משתתפים'));
    function chunk(from){
     for(const m of matches.slice(from,from+40))list.append(memberRow(m));
     if(matches.length>from+40){
      const more=btn('הצגת משתתפים נוספים','gpMore',()=>{more.remove();chunk(from+40)});
      list.append(more)
     }
    }
    chunk(0)
   }
   input.oninput=render;render()
  }
  main()
 }
}
