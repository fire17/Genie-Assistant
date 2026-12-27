// Read through the same scoped log as Calls. Markers are presentation only:
// no synthetic messages, reply targets, receipts, previews or unread counts.
const iphoneThreadCalls=(()=>{
 const l=inboxLabel;
 let current;
 const valid=s=>s&&s===current&&live&&s.account===attempt&&active===s.t&&s.t.jid===s.jid;
 const fingerprint=c=>[c.at,c.direction,+!!c.video].join('/');
 function collect(s,entries){
  for(const c of entries){
   if(c?.jid!==s.jid||!Number.isSafeInteger(c.at)||c.at<=0||
    !['incoming','outgoing','missed','declined'].includes(c.direction))continue;
   const seconds=Number.isSafeInteger(c.seconds)&&c.seconds>0?c.seconds:0;
   const key=fingerprint(c);
   if(!s.calls.has(key)||s.calls.get(key).seconds<seconds)
    s.calls.set(key,{at:c.at,direction:c.direction,video:!!c.video,seconds})
  }
 }
 // WhatsApp also delivers call notices as messages. Only a provider notice,
 // never typed text, can stand for one log row. Match a single nearby attempt.
 function notices(rows){
  const list=[];
  for(const row of rows){
   const p=row.chatPost;
   if(!p?.wa||p.kind!=='notice')continue;
   const m=/^(Missed|Declined|Silenced|Failed|WhatsApp|Answered elsewhere ·) (?:group )?(voice|video) call$/.exec(p.text);
   if(m)list.push({row,at:p.at,video:m[2]==='video',kind:m[1]})
  }
  return list
 }
 function overlaps(c,items){
  let closest,delta=1501;
  for(const n of items){
   if(n.taken||n.video!==c.video||Math.abs(n.at-c.at)>=delta)continue;
   if(n.kind==='Missed'&&!['missed','outgoing'].includes(c.direction))continue;
   if(n.kind==='Declined'&&!['declined','outgoing'].includes(c.direction))continue;
   closest=n;delta=Math.abs(n.at-c.at)
  }
  if(!closest)return false;
  closest.taken=true;
  const label=closest.row.querySelector('span');
  if(label){
   const type=c.video?l('שיחת וידאו','Video call'):l('שיחה קולית','Voice call');
   const extra={
    Failed:l('נכשלה','Failed'),Missed:l('לא נענתה','Missed'),
    Declined:l('נדחתה','Declined'),Silenced:l('הושתקה','Silenced'),
    'Answered elsewhere ·':l('נענתה במכשיר אחר','Answered elsewhere')
   }[closest.kind]||outcome(c);
   label.textContent=type+' · '+extra+(c.seconds?' · '+lengthOf(c.seconds):'')
  }
  return true
 }
 const lengthOf=seconds=>seconds<3600?callTime(seconds):Math.floor(seconds/3600)+':'+callTime(seconds%3600).padStart(5,'0');
 function outcome(c){
  return {
   missed:l('לא נענתה','Missed'),declined:l('נדחתה','Declined'),
   incoming:l('נכנסת','Incoming'),outgoing:c.seconds?l('יוצאת','Outgoing'):l('יוצאת · לא נרשם חיבור','Outgoing · No connection recorded')
  }[c.direction]
 }
 function marker(c){
  const {at,video,seconds,direction}=c;
  const el=node('div','iosLogCall '+direction);
  el.dataset.date=dayLabel(at);
  const title=video?l('שיחת וידאו','Video call'):l('שיחה קולית','Voice call');
  const label=node('span','iosLogLabel');
  label.append(node('strong','',title),node('small','',outcome(c)));
  const info=node('span','iosLogWhen');
  info.append(node('time','',displayTime(at)));
  if(seconds)info.append(node('bdi','',lengthOf(seconds)));
  const badge=iconEl(video?'waVideo':'waPhone','iosLogIcon');
  badge.append(iconEl(direction==='declined'?'waDeclined':direction));
  el.append(badge,label,info);
  return el
 }
 function draw(s){
  if(!valid(s))return;
  const t=s.t,show=window.chatFeeds.shows('whatsapp');
  const old=stream.querySelectorAll(':scope > [data-log-view]');
  if(!old.length&&(!show||!s.calls.size))return;
  const pinned=stream.scrollHeight-stream.clientHeight-stream.scrollTop<36;
  const top=stream.getBoundingClientRect().top;
  const rows=[...stream.querySelectorAll(':scope > .post,:scope > .mediaAlbum')];
  const anchor=!pinned&&rows.find(row=>row.getBoundingClientRect().bottom>top);
  const before=anchor&&anchor.getBoundingClientRect().top;
  old.forEach(el=>el.remove());
  if(!show)return;
  const events=notices(rows);
  const floor=t.more||t.historical?t.posts[0]?.at||0:0;
  const ceiling=t.historical?t.posts.at(-1)?.at||0:Infinity;
  const calls=[...s.calls.values()].filter(e=>e.at>=floor&&e.at<=ceiling)
   .sort((a,b)=>a.at-b.at).filter(c=>!overlaps(c,events));
  const stamp=row=>row.chatPost||row.querySelector('.post')?.chatPost;
  let cursor=0;
  for(const c of calls){
   while(cursor<rows.length&&stamp(rows[cursor])?.at<=c.at)cursor++;
   const next=rows[cursor];
   let at=next;
   if(at?.previousElementSibling?.matches('.waUnread'))at=at.previousElementSibling;
   const item=marker(c);
   // A date divider belongs to the row after it. Reuse it for a new
   // same-day first item, leave the unread divider with the message.
   if(at?.previousElementSibling?.matches('.day:not(.waUnread)')&&
      dayLabel(stamp(next).at)!==item.dataset.date)at=at.previousElementSibling;
   const prev=at?at.previousElementSibling:stream.lastElementChild;
   if(prev?.dataset.date!==item.dataset.date&&!(prev?.matches('.day')&&prev.textContent===item.dataset.date)){
    const date=node('div','day',item.dataset.date);
    date.dataset.logView='';stream.insertBefore(date,at||null)
   }
   item.dataset.logView='';stream.insertBefore(item,at||null)
  }
  if(pinned)stream.scrollTop=stream.scrollHeight;
  else if(anchor?.isConnected){
   const height=stream.getBoundingClientRect().height;
   if(height)stream.scrollTop+=(anchor.getBoundingClientRect().top-before)*stream.clientHeight/height
  }
  historyTop=stream.scrollTop
 }
 async function refresh(t){
  const s=current;
  if(!valid(s)||s.t!==t)return;
  if(s.reading){s.again=true;return}
  s.reading=true;
  try{
   let offset=0;
   const next={jid:s.jid,calls:new Map()};
   do{
    const result=await ask('calls',{jid:s.jid,offset},undefined,s.abort.signal);
    if(!valid(s)||result?.error||!Array.isArray(result?.calls))return;
    const page=result.calls,prior=next.calls.size;
    collect(next,page);
    if(!page.length||!result.more||prior===next.calls.size)break;
    if((t.more||t.historical)&&page.at(-1)?.at<t.posts[0]?.at)break;
    offset+=page.length
   }while(valid(s));
   s.calls=next.calls;draw(s)
  }finally{
   s.reading=false;
   if(s.again&&valid(s)){s.again=false;refresh(t)}
  }
 }
 function bind(t){
  current?.abort.abort();current=null;
  if(!t?.wa||!t.jid||!live)return;
  current={account:attempt,t,jid:t.jid,abort:new AbortController(),calls:new Map()};
  queueMicrotask(()=>refresh(t))
 }
 stream.addEventListener('feedmerge',()=>draw(current));
 return {bind,refresh}
})();
