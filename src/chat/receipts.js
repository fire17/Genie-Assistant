// Show only acknowledgements supplied by this account. The linked chat does
// not emit a read receipt when a local draft, preview or thread is opened.
window.waReceipts=(()=>{
 Object.assign(lineArt,{waAlert:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',ackError:'M12 7v6m0 4v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',ackWait:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0'});
 const labels=['השליחה נכשלה','בהמתנה','נשלחה','נמסרה','נקראה','הושמעה'];
 function mark(post){
  const status=post.receipt?.status??2;
  const el=iconEl(['ackError','ackWait','local','seen','seen','seen'][status]||'local','waReceipt');
  el.dataset.status=String(status);
  el.setAttribute('role','img');el.setAttribute('aria-label',labels[status]||labels[2]);
  return el
 }
 const fmt=new Intl.DateTimeFormat('he-IL',{hour:'2-digit',minute:'2-digit',second:'2-digit',day:'numeric',month:'numeric',year:'numeric',hourCycle:'h23'});
 function describe(list,post,group){
  if(!post.mine||!post.wa||post.kind==='deleted')return;
  const r=post.receipt||{status:2};
  const timeline=node('div','waTimeline');
  if(r.status<2){timeline.append(node('span','',labels[r.status]));list.append(timeline);return}
  const events=[[3,'delivered'],[4,'read']];
  if(post.kind==='audio'||r.status===5||r.played)events.push([5,'played']);
  for(const [status,key] of events){
   const at=r[key+'At'],count=r[key]||0,confirmed=r.status>=status;
   const row=node('div','waMilestone');
   const icon=mark({receipt:{status}});
   icon.setAttribute('aria-hidden','true');
   if(!confirmed&&!count)row.classList.add('waUnconfirmed');
   const caption=group&&(confirmed||count)?labels[status]+(confirmed?' · לכולם':' · '+count):labels[status];
   const time=at?(group?'לראשונה · ':'')+fmt.format(at):confirmed||count?'ללא שעה':'אין אישור';
   row.append(icon,node('span','',caption),node('small','',time));timeline.append(row)
  }
  list.append(timeline)
 }
 return {mark,describe}
})();
