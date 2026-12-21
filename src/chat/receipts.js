// Rendering indicators never emits receipts. Visibility and actual playback
// are handled separately, so viewing a preview cannot turn a mic blue.
window.waReceipts=(()=>{
 Object.assign(lineArt,{waAlert:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',ackError:'M12 7v6m0 4v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',ackWait:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0'});
 const he=['השליחה נכשלה','בהמתנה','נשלחה','נמסרה','נקראה','הושמעה'];
 const en=['Failed','Pending','Sent','Delivered','Read','Played'];
 const tr=(english,hebrew)=>stage.dir==='ltr'?english:hebrew;
 const statusLabel=n=>tr(en,he)[n]||tr(en,he)[2];
 function mark(post){
  const status=post.receipt?.status??2;
  const el=iconEl(['ackError','ackWait','local','seen','seen','seen'][status]||'local','waReceipt');
  el.dataset.status=String(status);
  el.setAttribute('role','img');el.setAttribute('aria-label',statusLabel(status));
  return el
 }
 lineArt.voiceMic='M8 5a4 4 0 1 1 8 0v7a4 4 0 0 1-8 0Zm-4 6h2.5v1a5.5 5.5 0 0 0 11 0v-1H20v1a8 8 0 0 1-6.75 7.9V23h-2.5v-3.1A8 8 0 0 1 4 12Z';
 function voice(p,row){
  if(!p.wa||p.direct||p.kind!=='audio'||p.fileAudio)return;
  const mic=row.querySelector('.waPlayedMic')||iconEl('voiceMic','waPlayedMic');
  const played=p.mine?p.receipt?.status===5:p.incomingPlayed===true;
  mic.dataset.played=String(played);
  mic.setAttribute('role','img');
  mic.setAttribute('aria-label',played?statusLabel(5):p.mine?tr('Playback unconfirmed','אין אישור השמעה'):tr('Unplayed','טרם הושמעה'));
  if(!mic.parentElement)row.append(mic)
 }
 const fmt=new Intl.DateTimeFormat('he-IL',{hour:'2-digit',minute:'2-digit',second:'2-digit',day:'numeric',month:'numeric',year:'numeric',hourCycle:'h23'});
 function describe(list,post,group){
  if(!post.mine||!post.wa||post.kind==='deleted')return;
  const r=post.receipt||{status:2};
  const timeline=node('div','waTimeline');
  if(r.status<2){timeline.append(node('span','',statusLabel(r.status)));list.append(timeline);return}
  const events=[[3,'delivered'],[4,'read']];
  if(post.kind==='audio'&&!post.fileAudio||r.status===5||r.played)events.push([5,'played']);
  for(const [status,key] of events){
   const at=r[key+'At'],count=r[key]||0,confirmed=r.status>=status;
   const row=node('div','waMilestone');
   const icon=status===5?iconEl('mic','waReceipt'):mark({receipt:{status}});
   if(status===5)icon.dataset.status='5';
   icon.setAttribute('aria-hidden','true');
   if(!confirmed&&!count)row.classList.add('waUnconfirmed');
   const caption=statusLabel(status)+(group&&(confirmed||count)?' · '+(confirmed?tr('Everyone','לכולם'):count):'');
   const time=at?(group?tr('First · ','לראשונה · '):'')+fmt.format(at):confirmed||count?tr('Time unknown','ללא שעה'):tr('Unconfirmed','אין אישור');
   row.append(icon,node('span','',caption),node('small','',time));timeline.append(row)
  }
  list.append(timeline)
 }
 function options(list,s,valid,action){
  const p=s.post;
  if(!p.wa||!p.id||!p.mine&&p.hasPeer===false)return;
  const group=!!s.chat.group;
  if(p.mine&&(!group||!p.receipt?.delivered))return;
  if(!p.mine&&window.geniePrivacy?.protectedMode()){
   list.append(node('small','waReceiptHint',window.geniePrivacy.description()));return
  }
  const op=p.mine?'receiptPeople':'sendReadReceipt';
  if(!p.mine)list.append(node('small','waReceiptHint',tr('Read status syncs automatically as you view new messages. WhatsApp privacy settings apply.','מצב הקריאה מסתנכרן אוטומטית בעת הצגת הודעות חדשות, בהתאם להגדרות הפרטיות ב־WhatsApp.')));
  const caption=p.mine?tr('Who received this message?','מי קיבל את ההודעה?'):tr('Send a read receipt now','שליחת אישור קריאה עכשיו');
  const key=action(op,caption,'seen',async()=>{
   if(!valid(s)||key.disabled)return;
   key.disabled=true;key.setAttribute('aria-busy','true');
   const result=await window.waChat.action(s.chat,op,{id:p.id});
   if(!key.isConnected||!valid(s))return;
   key.removeAttribute('aria-busy');key.disabled=false;
   if(result.error){
    if(result.error!=='cancelled')notice(result.error==='privacy'?tr('Read receipts are off or privacy settings are unavailable','אישורי קריאה כבויים או שהגדרות הפרטיות לא זמינות'):
     result.error==='offline'?tr('WhatsApp is offline','אין כרגע חיבור ל־WhatsApp'):tr('This action is unavailable','הפעולה אינה זמינה כעת'));
    return
   }
   if(!p.mine){
    if(result.submitted)key.replaceWith(node('div','selText',tr('Read receipt sent to WhatsApp','אישור הקריאה נשלח ל־WhatsApp')));
    return
   }
   if(!result.people?.length){notice(tr('No individual receipts available','אין פירוט של אישורים אישיים'));return}
   const people=node('div','waPeople');
   people.append(node('small','',tr('Only receipts received from WhatsApp','רק אישורים שהתקבלו ב־WhatsApp')));
   for(const person of result.people){
    const row=node('details'),summary=node('summary');
    const name=node('bdi','',person.label||tr('Group member','חבר/ת קבוצה'));
    summary.append(mark({receipt:person}),name,node('small','',statusLabel(person.status)));row.append(summary);
    for(const [status,k] of [[3,'deliveredAt'],[4,'readAt'],[5,'playedAt']]){
     if(!person[k])continue;
     const stamp=node('div','waMoment');
     stamp.append(node('span','',statusLabel(status)),node('bdi','',fmt.format(person[k])));row.append(stamp)
    }
    people.append(row)
   }
   key.replaceWith(people);people.querySelector('summary')?.focus({preventScroll:true})
  });
  if(!p.mine)bindWhatsAppTap?.(key,()=>valid(s)&&{op,jid:s.chat.jid,id:p.id});
  list.append(key)
 }
 return {mark,voice,describe,options}
})();
