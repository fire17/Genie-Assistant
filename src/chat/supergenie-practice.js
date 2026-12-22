// Deliberately self-contained. No composer, account, history, storage or work links.
function superGeniePractice({t,close}){
 const root=node('section','sgPractice'),controls=node('div','sgExercises');
 const local=node('p','sgLocal',t('תרגול בדיוני · במכשיר בלבד','Fictional practice · offline'));
 const summary=node('p','sgBrief',t('נועה מעדכנת שצפוי גשם ביום שישי. מה נעשה עם הפיקניק?','Noa reports rain on Friday. What should we do about the picnic?'));
 function choice(key,label,handler){
  const b=btn(label,'sgChoice',handler);b.dataset.sgChoice=key;return b
 }
 function goal(cls,icon,title){
  const card=node('section',cls),line=node('div','sgGoalName'),status=node('p','sgState');
  line.append(iconEl(icon),node('strong','',title));status.setAttribute('aria-live','polite');
  card.append(line,status);return {card,status}
 }
 const picnic=goal('sgPicnic','star',t('שישי · פיקניק','Friday · Picnic'));
 const monday=goal('sgMonday','write',t('שני · עדכון הפרויקט','Monday · Project update'));
 const plan=node('div','sgPlan'),next=node('p','sgNext');
 next.setAttribute('aria-live','polite');
 let current='pending',revoked=false;
 const indoor=choice('indoor',t('לעבור פנימה','Move indoors'),()=>revise('indoor'));
 const postpone=choice('postpone',t('לדחות','Postpone'),()=>revise('postpone'));
 const revoke=choice('revoke',t('ביטול הרשאה','Revoke permission'),()=>{
  revoked=true;revise(current)
 });
 function revise(state){
  current=state;picnic.card.dataset.state=state;
  const pending=state==='pending';
  indoor.setAttribute('aria-pressed',state==='indoor');
  postpone.setAttribute('aria-pressed',state==='postpone');
  picnic.status.textContent=pending?t('ממתין לבחירה','Waiting for your choice'):
   state==='indoor'?t('המיקום השתנה לאולם. עדיין לא הוזמן מקום.','Moved indoors. No venue booked.'):
   t('הפיקניק נדחה. נבחר מועד חדש בהמשך.','Postponed. A new date is still open.');
  monday.card.dataset.state=revoked?'revoked':'prepared';
  monday.status.textContent=revoked?t('ההרשאה בוטלה. הטיוטה נשארת כאן.','Permission revoked. The draft stays here.'):
   t('הטיוטה מוכנה. דבר לא נשלח.','Draft prepared. Nothing sent.');
  revoke.hidden=revoked;
  next.textContent=revoked?t('שינוי בפיקניק לא יחזיר את ההרשאה לעדכון.','Changing the picnic will keep the permission revoked.'):
   pending?t('אלה שתי משימות נפרדות. אפשר לשנות כל אחת בנפרד.','These are independent goals. Change either at any time.'):
   t('עדכון יום שני נשאר כפי שהיה. אפשר לשנות שוב את הבחירה.','Monday’s update is unchanged. You can revise your choice.');
 }
 plan.append(indoor,postpone);picnic.card.append(plan);monday.card.append(revoke);
 const extra=goal('sgExtra','bubble',t('רביעי · איסוף הספרים','Wednesday · Pick up books'));
 extra.card.hidden=true;extra.status.textContent=t('ממתין לבחירת שעה. לא נקבעה תזכורת.','Time undecided. No reminder set.');
 const add=choice('add',t('הוספת משימת דוגמה','Add sample goal'),()=>{
  extra.card.hidden=false;add.hidden=true
 });
 const checkpoint=node('p','sgCheckpoint');checkpoint.hidden=true;
 const move=choice('handoff',t('מעבר מכשיר','Switch device'),()=>{
  checkpoint.hidden=false;
  checkpoint.textContent=t('במכשיר המדומה החדש מופיעה תמונת מצב בלבד. ההרשאות לא עברו, ונדרשת הנחיה חדשה כדי להמשיך.','The fictional device has a snapshot only. No permissions carried over. A new instruction is needed to proceed.');
 });
 controls.append(add,move);
 root.append(local,summary,picnic.card,monday.card,extra.card,next,controls,checkpoint,
  choice('stop',t('סיום התרגול','End practice'),close));
 revise('pending');
 return root
}
