// Linked-account screen. Only the host may confirm a reviewed creation.
// Incoming calls and account changes retire the review and pending callbacks.
let creator=null;
function openGroupCreator(){
 if(!live||lastCall||screen)return;
 show('newGroup');
 const selected=new Map(),choices=new Map();
 const panel=node('section','ngPanel');panel.dir='rtl';panel.lang='he';page.append(panel);
 const header=node('div','ngBar'),heading=node('h1','','קבוצה חדשה'),cancel=btn('ביטול','ngText',leave);
 header.append(iconEl('people'),heading,cancel);
 const form=node('div','ngEdit'),subject=input('שם הקבוצה'),find=input('חיפוש לפי שם או מספר');
 subject.autocomplete=find.autocomplete='off';subject.enterKeyHint='next';find.type='search';
 const names=node('div','ngNames'),people=node('div','ngPeople'),picked=node('div','ngPicked');
 const badge=node('span','ngCount','0 / 25');badge.dir='ltr';names.append(subject,badge);
 const findBox=node('div','ngSearch');findBox.append(iconEl('search'),find);
 const choicesTitle=node('div','ngLabel','משתתפים מהשיחות שלך');
 form.append(names,picked,choicesTitle,findBox,people);
 const review=node('div','ngReview'),hint=node('p','ngHint'),next=btn('לבדיקה','waAction',proceed),edit=btn('עריכה','ngText',restore);
 const foot=node('div','ngFoot');hint.setAttribute('role','status');foot.append(edit,next);
 panel.append(header,form,review,hint,foot);
 let serial=0,timer,step='select',ticket=null,busy=false,result=null;
 const current=()=>live&&screen==='newGroup'&&panel.isConnected;
 creator={back(){if(!busy&&step==='review')restore();else leave()},close(){clearTimeout(timer);release();creator=null}};
 function leave(){if(step!=='sending')dismiss()}
 function release(){
  if(ticket)ask('cancelGroup',{id:ticket.id});
  ticket=null
 }
 function input(placeholder){
  const n=node('input');n.placeholder=placeholder;n.dir='auto';n.setAttribute('aria-label',placeholder);return n
 }
 function render(){
  const selecting=step==='select',reviewing=step==='review';
  form.hidden=!selecting;review.hidden=selecting;edit.hidden=!reviewing;edit.disabled=busy;
  cancel.disabled=step==='sending';cancel.textContent=result?'סגירה':'ביטול';
  heading.textContent=result?(result.created?'הקבוצה נוצרה':'טרם התקבל אישור'):selecting?'קבוצה חדשה':'אישור הקבוצה';
  next.textContent=result?(result.created&&result.cached?'פתיחת הקבוצה':'חזרה לשיחות'):
   busy?(step==='sending'?'יוצרים קבוצה…':'בבדיקה…'):reviewing?'יצירת הקבוצה ב־WhatsApp':'לבדיקה · '+selected.size;
  next.disabled=busy||selecting&&(!selected.size||!subject.value.trim()||Array.from(subject.value.trim()).length>25);
  hint.hidden=!hint.textContent
 }
 function say(message){hint.textContent=message;render()}
 function restore(){
  release();step='select';review.replaceChildren();form.inert=false;say('')
 }
 function person(c,selectable){
  const row=selectable?btn('','ngRow',()=>toggle(c)):node('div','ngRow');
  const name=node('span','ngPerson'),number=c.jid.split('@')[0];
  const id=c.jid.endsWith('@lid')?'WhatsApp ID · '+number:'+'+number;
  name.append(node('bdi','',c.name));if(c.name!==id){const sub=node('small','',id);sub.dir='ltr';name.append(sub)}
  row.append(node('span','ngAvatar',Array.from(c.name)[0]),name);
  if(selectable){
   row.setAttribute('aria-pressed',selected.has(c.jid));
   row.append(node('span','ngCheck','✓'));choices.set(c.jid,row)
  }
  return row
 }
 function toggle(c){
  if(busy||step!=='select')return;
  if(selected.has(c.jid))selected.delete(c.jid);
  else selected.set(c.jid,c);
  choices.get(c.jid)?.setAttribute('aria-pressed',selected.has(c.jid));
  picked.replaceChildren();
  for(const p of selected.values()){
   const chip=btn('','ngChip',()=>toggle(p));
   chip.setAttribute('aria-label','הסרת '+p.name);chip.append(node('bdi','',p.name),node('span','','×'));picked.append(chip)
  }
  picked.lastElementChild?.scrollIntoView({inline:'nearest',block:'nearest'});
  say('')
 }
 async function load(offset=0){
  const n=++serial;
  if(!offset){people.replaceChildren();choices.clear()}
  const pending=node('span','ngWait','טוען אנשי קשר…');people.append(pending);
  const r=await ask('pickGroupPeople',{offset,text:find.value.trim()});
  if(!current()||n!==serial)return;
  pending.remove();
  const more=(text,offset)=>{const b=btn(text,'ngText',()=>{b.remove();load(offset)});people.append(b)};
  if(r.error||!Array.isArray(r.members)){more('טעינה חוזרת',offset);return}
  for(const c of r.members)if(!choices.has(c.jid))people.append(person(c,true));
  if(r.next>offset)more('עוד אנשי קשר',r.next);
  else if(!choices.size)people.append(node('span','ngWait','לא נמצאו שיחות אישיות'))
 }
 function summary(title,members,note){
  const label=node('strong','ngSubject',title);label.dir='auto';
  review.replaceChildren(label,node('span','ngLabel',note),...members.map(c=>person(c,false)));
  review.scrollTop=0
 }
 async function proceed(){
  if(!current()||busy||next.disabled)return;
  if(result){
   const data=result;dismiss();
   if(data.created&&data.cached)messages({id:'wa-'+data.jid,wa:true,jid:data.jid,name:data.name,group:'WhatsApp · קבוצה',posts:[]},'open');
   return
  }
  busy=true;
  if(step==='select'){
   document.activeElement?.blur();form.inert=true;say('');
   // Transfer one contact page per host request. The final confirmation
   // references only the sealed review, regardless of participant count.
   const members=[...selected.values()],text=subject.value.trim();
   let r={},id='';
   const encoder=new TextEncoder();
   let offset=0;
   while(offset<members.length){
    const batch=[];let bytes=0;
    for(const member of members.slice(offset,offset+64)){
     bytes+=encoder.encode(JSON.stringify(member)).length+1;
     if(batch.length&&bytes>90000)break;
     batch.push(member)
    }
    r=await ask('reviewGroup',{id,text,offset,members:batch,flag:offset+batch.length<members.length});
    offset+=batch.length;
    if(r.id)id=r.id;
    if(!current()||r.error||!r.id)break
   }
   busy=false;
   if(!current()){if(id)ask('cancelGroup',{id});return}
   if(r.error||!r.id||!r.sealed||r.count!==members.length){
    if(id)ask('cancelGroup',{id});
    form.inert=false;
    if(r.error==='changed'){selected.clear();picked.replaceChildren();load()}
    say(r.error==='offline'?'נדרש חיבור ל־WhatsApp':'יש לבדוק את השם ולבחור את המשתתפים מחדש');return
   }
   ticket=r;step='review';
   summary(text,members,'משתתפים להוספה · '+members.length);
   say('לאחר האישור ניצור קבוצה ב־WhatsApp. פרטי המשתתפים עשויים להיות גלויים לשאר הקבוצה.');return
  }
  if(step!=='review'||!ticket){busy=false;return}
  step='sending';say('');
  const r=await ask('createGroup',{id:ticket.id});
  if(r.created){version=-1;schedule(100)}
  busy=false;
  if(!current())return;
  if(r.error==='cancelled'){step='review';say('הקבוצה לא נוצרה. אפשר לערוך או לבטל.');return}
  if(['changed','offline','busy'].includes(r.error)){
   restore();say(r.error==='offline'?'נדרש חיבור ל־WhatsApp':'יש לבדוק את פרטי הקבוצה מחדש');return
  }
  ticket=null;result=r;step='result';
  if(!r.created){
   summary(subject.value.trim(),[],'כדי למנוע כפילות, יש לבדוק אם הקבוצה מופיעה ב־WhatsApp לפני ניסיון נוסף.');
   say('');return
  }
  const missing=r.unconfirmed||[];
  summary(r.name,missing,missing.length?'צירוף המשתתפים הבאים לא אושר':'כל המשתתפים צורפו');
  say(!r.cached?'הקבוצה נוצרה ב־WhatsApp ותופיע לאחר הסנכרון':missing.length?'לא נשלחו הזמנות פרטיות.':'')
 }
 subject.oninput=()=>{const n=Array.from(subject.value.trim()).length;badge.textContent=n+' / 25';say(n>25?'שם הקבוצה יכול לכלול עד 25 תווים':'')};
 subject.onkeydown=e=>{if(e.key==='Enter')find.focus()};
 find.oninput=()=>{clearTimeout(timer);serial++;choices.clear();people.replaceChildren();timer=setTimeout(()=>load(),150)};
 restore();load()
}
