let conference=null;
async function selectGroupCall(t){
 if(!live||screen||lastCall)return;
 show('conference');
 const panel=node('section','ngPanel waConference');panel.dir='rtl';panel.lang='he';page.append(panel);
 const current=()=>live&&screen==='conference'&&panel.isConnected;
 let ticket='',pending=false;
 const selected=new Map(),bar=node('div','ngBar'),name=node('strong','waGroupName',t.name),people=node('div','ngPeople');
 name.dir='auto';
 const hint=node('p','ngHint','טוענים את משתתפי הקבוצה…');hint.setAttribute('role','status');
 const cancel=button('ביטול',()=>dismiss(),'ngText');bar.append(iconEl('waPhone'),node('h1','','שיחה קבוצתית'),cancel);
 const search=node('div','ngSearch'),field=node('input');field.placeholder='חיפוש משתתף';field.setAttribute('aria-label',field.placeholder);
 search.append(iconEl('search'),field);
 const submit=button('בחירת משתתפים',start);submit.disabled=true;
 const picked=node('div','ngPicked');panel.append(bar,name,search,picked,people,hint,submit);
 function retire(){
  if(ticket)ask('cancelConference',{id:ticket});
  ticket='';conference=null
 }
 conference={retire};
 const group=await ask('group',{jid:t.jid});
 if(!current())return;
 if(group.error||!group.members){hint.textContent='לא ניתן לטעון את משתתפי הקבוצה';return}
 const members=group.members.filter(x=>!x.self);
 const review=()=>({jid:t.jid,before:group.version,members:Array.from(selected.keys(),jid=>({jid}))});
 bindWhatsAppTap?.(submit,()=>current()&&{op:'reviewConference',...review()});
 function toggle(member){
  if(pending)return;
  if(selected.has(member.jid))selected.delete(member.jid);
  else if(selected.size>=31){hint.textContent='WhatsApp מאפשר עד 31 משתתפים נוספים בשיחה';return}
  else selected.set(member.jid,member);
  picked.replaceChildren();
  for(const m of selected.values()){
   const chip=button('',()=>toggle(m),'ngChip');chip.setAttribute('aria-label','הסרת '+m.name);
   chip.append(node('bdi','',m.name),node('span','','×'));picked.append(chip)
  }
  for(const row of people.querySelectorAll('button'))row.setAttribute('aria-pressed',selected.has(row.dataset.peer));
  update()
 }
 function update(){
  submit.disabled=pending||selected.size<2;
  submit.textContent=pending?'מתחילים שיחה…':selected.size>=2?'התקשרות · '+selected.size:'בחירת משתתפים';
  hint.textContent=members.length<2?'אין בקבוצה שני משתתפים נוספים':selected.size<2?'יש לבחור לפחות שני משתתפים נוספים':'רק המשתתפים שנבחרו יקבלו שיחה'
 }
 function render(){
  people.replaceChildren();const q=field.value.trim().toLowerCase();
  for(const m of members){
   const id=m.jid.split('@')[0],phone=m.jid.endsWith('@lid')?'WhatsApp ID · '+id:'+'+id;
   if(q&&!(m.name+' '+phone).toLowerCase().includes(q))continue;
   const row=button('',()=>toggle(m),'ngRow'),text=node('span','ngPerson');
   row.dataset.peer=m.jid;row.setAttribute('aria-pressed',selected.has(m.jid));
   text.append(node('bdi','',m.name));
   if(m.name!==phone){const sub=node('small','',phone);sub.dir='ltr';text.append(sub)}
   row.append(node('span','ngAvatar',Array.from(m.name)[0]),text,node('span','ngCheck','✓'));people.append(row)
  }
  if(!people.childElementCount)people.append(node('div','ngWait','לא נמצאו משתתפים'))
 }
 field.oninput=render;render();update();
 async function start(){
  if(pending||!current()||submit.disabled)return;
  pending=true;field.blur();update();
  const preview=await ask('reviewConference',review());
  ticket=preview.id||'';
  if(!current()){if(ticket)ask('cancelConference',{id:ticket});return}
  if(!ticket){dismiss();notice('יש לבדוק את משתתפי הקבוצה מחדש');return}
  const r=await ask('dialGroup',{id:ticket});
  if(!current())return;
  if(r.error==='cancelled'){
   ask('cancelConference',{id:ticket});ticket='';pending=false;update();return
  }
  dismiss();
  if(r.call)syncCall(r.call);
  else notice(r.error==='microphone'?'נדרשת הרשאה למיקרופון':'לא ניתן להתחיל שיחה קבוצתית. יש לבדוק את המשתתפים מחדש');
  schedule(120)
 }
}
