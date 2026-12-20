// One geometry search per frame over existing rows. No dates, message IDs
// or search results survive a thread change or enter local storage.
const dates=(()=>{
 const l=(he,en)=>stage.dir==='ltr'?en:he;
 const rail=node('div','waDateRail'),chip=button('',()=>open(),'waDateChip');
 chip.id='waScrollDate';chip.hidden=true;rail.append(chip);stream.before(rail);
 const day=at=>new Date(at).setHours(0,0,0,0);
 const ordinal=at=>{const d=new Date(at);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())};
 const locale=()=>stage.dir==='ltr'?'en-GB':'he-IL';
 const label=at=>new Date(at).toLocaleDateString(locale(),{day:'numeric',month:'short',year:'numeric'});
 const usable=p=>p?.wa&&p.id&&Number.isFinite(p.at)&&!['deleted','masked','once','ephemeral','notice','unavailable'].includes(p.kind);
 let frame=0,fade,stamp,divider,armed=false;
 function hide(){
  clearTimeout(fade);cancelAnimationFrame(frame);frame=0;chip.hidden=true
 }
 function reset(t){
  hide();armed=false;stamp=null;divider=null;
  // Opening a conversation places its unread divider or scrolls to the end.
  // Neither move counts as a request to reveal the date.
  if(t?.wa)frame=requestAnimationFrame(()=>{frame=0;armed=active===t})
 }
 const postAt=row=>row?.chatPost||row?.querySelector('.post')?.chatPost;
 function position(){
  const rows=stream.children,y=stream.scrollTop+15;
  let first=0,last=rows.length;
  while(first<last){
   const mid=(first+last)>>1,row=rows[mid];
   if(row.offsetTop+row.offsetHeight<y)first=mid+1;else last=mid
  }
  while(first<rows.length&&!postAt(rows[first]))first++;
  return first
 }
 function eligible(){
  return live&&active?.wa&&window.chatFeeds.shows('whatsapp')&&tab==='chat'&&!voiceNote&&!glass.dataset.picking&&chatInfo.hidden&&menu.hidden&&
   by('picture').hidden&&by('emojis').hidden&&!document.hidden
 }
 function show(){
  frame=0;
  if(!eligible()||stream.scrollHeight-stream.clientHeight-stream.scrollTop<8||stream.clientHeight<100)return hide();
  // The pagination control occupies this same space at the head of the
  // list. Yield until it has fully scrolled out, including during momentum.
  const first=stream.firstElementChild;
  if(first?.classList.contains('waLoad')&&first.getBoundingClientRect().bottom>stream.getBoundingClientRect().top)return hide();
  // Both chips use the same horizontal center. Keep the unread boundary
  // legible while it passes the floating date, without moving any rows.
  if(divider?.isConnected){
   const r=divider.getBoundingClientRect(),s=stream.getBoundingClientRect(),unit=s.height/stream.clientHeight;
   if(r.bottom>s.top+4*unit&&r.top<s.top+46*unit)return hide()
  }
  const post=postAt(stream.children[position()]);
  if(!Number.isFinite(post?.at))return hide();
  const at=day(post.at);
  if(stamp!==at){
   stamp=at;
   const delta=ordinal(Date.now())-ordinal(at);
   const value=delta===0?l('היום','Today'):delta===86400000?l('אתמול','Yesterday'):label(at);
   chip.replaceChildren(iconEl('findDate'),node('span','',value));
   chip.setAttribute('aria-label',l('מעבר לתאריך · ','Jump to date · ')+label(at))
  }
  chip.hidden=false;clearTimeout(fade);
  if(document.activeElement!==chip)fade=setTimeout(hide,2000)
 }
 stream.addEventListener('scroll',()=>{if(armed&&!frame)frame=requestAnimationFrame(show)},{passive:true});
 chip.onfocus=chip.onpointerdown=()=>clearTimeout(fade);
 chip.onblur=chip.onpointercancel=chip.onpointerup=()=>{clearTimeout(fade);fade=setTimeout(hide,2000)};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()});
 function origin(){
  const rows=stream.children,index=position();
  for(let i=0;i<rows.length;i++){
   const a=rows[index+i],b=rows[index-i-1];
   const row=usable(postAt(a))?a:usable(postAt(b))?b:null;
   if(row)return {id:postAt(row).id,top:quotes.offset(row),calendar:true}
  }
  return null
 }
 function open(){
  if(!eligible())return;
  const t=active,previous=origin(),now=new Date(),today=day(now);
  const pivot=chip.hidden?postAt(stream.children[position()])?.at:stamp;
  const focus=Math.min(day(pivot||now),today),cursor=new Date(focus);cursor.setDate(1);
  hide();hideMenu();hideEmojis();stopNotePlayback();
  const title=l('מעבר לתאריך','Jump to date');
  const host=node('div','scroll waCalendar'),card=node('section','dateCard');
  const head=node('div','dateTitle'),nav=node('div','dateNavigation');
  const grid=node('div','dateGrid'),status=node('p','dateStatus');
  const valid=()=>live&&active===t&&host.isConnected&&!chatInfo.hidden;
  const close=()=>{if(valid())closeChatInfo()};
  // Only show days already loaded in this conversation. No index or
  // request is needed to browse months. Unmarked days remain selectable.
  const loaded=new Set();
  for(const p of t.posts)if(usable(p)&&p.jid===t.jid&&!t.hiddenHere?.has(p.id))loaded.add(day(p.at));
  const help=l('נקודה מסמנת יום שכבר נטען. אם אין הודעות ביום שבחרתם, יוצג היום המסונכרן הקרוב ביותר.','Dots mark loaded days. If a day is empty, the nearest synced day will open.');
  const exit=dockBtn('x',l('סגירה','Close'),close,'dateExit');
  head.append(node('h2','',title),exit);
  const month=node('select'),year=node('select');
  month.setAttribute('aria-label',l('חודש','Month'));year.setAttribute('aria-label',l('שנה','Year'));
  for(let m=0;m<12;m++)month.add(new Option(new Date(2020,m,1).toLocaleDateString(locale(),{month:'long'}),String(m)));
  const minYear=Math.min(2009,cursor.getFullYear()),start=+new Date(minYear,0,1);
  for(let y=now.getFullYear();y>=minYear;y--)year.add(new Option(String(y),String(y)));
  function move(n){cursor.setMonth(cursor.getMonth()+n);render()}
  const prev=dockBtn('next',l('חודש קודם','Previous month'),()=>move(-1),'datePrevious');
  const next=dockBtn('next',l('חודש הבא','Next month'),()=>move(1),'dateNext');
  nav.append(prev,month,year,next);
  const weekdays=node('div','dateWeek');
  for(let i=0;i<7;i++)weekdays.append(node('span','',new Date(2024,8,1+i).toLocaleDateString(locale(),{weekday:'short'})));
  status.setAttribute('role','status');
  const todayKey=button(l('היום','Today'),()=>choose(today,todayKey),'dateToday');
  const shortcuts=node('div','dateShortcuts');
  // Keep the current month and Today accessible even if history spans
  // years. Two neighbours cost a fixed number of controls per calendar.
  const markedDays=[...loaded].filter(at=>at>=start&&at<today).sort((a,b)=>a-b);
  function shortcut(side){
   const key=button('',()=>{
    if(!key.hidden&&Number.isFinite(key.day))choose(key.day,key)
   },'dateNear '+(side<0?'dateBefore':'dateAfter'));
   key.append(iconEl('next'),node('bdi'));key.hidden=true;
   return key
  }
  const before=shortcut(-1),after=shortcut(1);
  shortcuts.append(before,todayKey,after);
  card.append(head,nav,weekdays,grid,status,shortcuts);host.append(card);
  function updateShortcuts(){
   // A fresh conversation with only one marked day needs no extra chrome.
   if(loaded.size<2)return;
   let lo=0,hi=markedDays.length;
   while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(markedDays[mid]<target)lo=mid+1;else hi=mid
   }
   set(before,markedDays[lo-1],l('היום הקודם שנטען','Previous loaded day'));
   set(after,markedDays[lo+(markedDays[lo]===target?1:0)],l('היום הבא שנטען','Next loaded day'));
   function set(key,at,name){
    const year=cursor.getFullYear();
    if(at===key.day&&key.year===year)return;
    key.day=at;key.year=year;key.hidden=at==null;
    if(key.hidden)return;
    const date=new Date(at);
    key.lastElementChild.textContent=date.toLocaleDateString(locale(),{
     day:'numeric',month:'short',year:date.getFullYear()===year?undefined:'2-digit'
    });
    key.title=name+' · '+label(at);key.setAttribute('aria-label',key.title)
   }
  }
  host.onclick=e=>{if(e.target===host)close()};
  chatInfo.restoreTo=who;chatInfo.replaceChildren(host);chatInfo.hidden=false;chatInfo.back=close;
  chatInfo.setAttribute('aria-label',title);by('room').inert=by('inbox').inert=true;
  let busy=false;
  async function choose(at,key){
   if(!valid()||busy)return;
   const restore=document.activeElement===key;
   busy=true;status.textContent=l('מחפש בהודעות שסונכרנו…','Searching synced messages…');
   card.setAttribute('aria-busy','true');nav.inert=grid.inert=shortcuts.inert=true;
   try{
    const result=await readWindow('findPosts',{jid:t.jid,category:'calendar',fromMS:at});
    if(!valid())return;
    if(result.error||!Array.isArray(result.matches)){status.textContent=l('לא ניתן לחפש כרגע. נסו שוב.','Search unavailable. Try again.');return}
    const distance=e=>Math.abs(ordinal(at)-ordinal(e.at));
    const best=result.matches.filter(e=>e.jid===t.jid&&e.id&&Number.isFinite(e.at)&&!t.hiddenHere?.has(e.id))
     .sort((a,b)=>distance(a)-distance(b)||a.at-b.at)[0];
    if(!best){status.textContent=l('אין הודעות מסונכרנות שאפשר להציג','No available synced messages');return}
    const ok=await quotes.jumpDate(previous,key,best.id);
    if(ok&&distance(best))notice(l('התאריך הקרוב ביותר · ','Nearest synced date · ')+label(best.at));
    else if(!ok&&valid())status.textContent=ok===false?
     l('ההודעה כבר אינה זמינה. נסו שוב.','Message no longer available. Try again.'):
     l('לא ניתן לטעון כרגע. נסו שוב.','Couldn’t load messages. Try again.')
   }finally{
    busy=false;card.removeAttribute('aria-busy');nav.inert=grid.inert=shortcuts.inert=false;
    if(restore&&valid()&&document.activeElement===document.body)key.focus({preventScroll:true})
   }
  }
  // Keep one stop in the tab order. Calendar arithmetic, not elapsed
  // milliseconds, handles spring/fall changes and leap years.
  let target=focus;
  function point(at,rebuild){
   target=at;
   if(rebuild){
    cursor.setTime(at);cursor.setDate(1);render()
   }else{
    grid.querySelector('[tabindex="0"]').tabIndex=-1;
    grid.children[new Date(at).getDate()-1].tabIndex=0;updateShortcuts()
   }
   grid.querySelector('[tabindex="0"]').focus()
  }
  grid.addEventListener('focusin',e=>{
   const el=e.target;
   if(el.tabIndex===0||!el.matches('.dateDay'))return;
   grid.querySelector('[tabindex="0"]').tabIndex=-1;el.tabIndex=0;
   target=+new Date(cursor.getFullYear(),cursor.getMonth(),Number(el.textContent));updateShortcuts()
  });
  grid.onkeydown=e=>{
   if(busy||!valid()||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||!e.target.matches('.dateDay'))return;
   const date=new Date(target),right=stage.dir==='ltr'?1:-1;
   const delta={ArrowLeft:-right,ArrowRight:right,ArrowUp:-7,ArrowDown:7,Home:-date.getDay(),End:6-date.getDay()}[e.key];
   if(typeof delta==='number')date.setDate(date.getDate()+delta);
   else if(e.key==='PageUp'||e.key==='PageDown'){
    const m=date.getMonth()+(e.key==='PageUp'?-1:1)*(e.shiftKey?12:1);
    date.setMonth(m,Math.min(date.getDate(),new Date(date.getFullYear(),m+1,0).getDate()))
   }else return;
   e.preventDefault();
   const at=Math.min(today,Math.max(start,day(date)));
   if(at!==target)point(at,new Date(at).getMonth()!==cursor.getMonth()||new Date(at).getFullYear()!==cursor.getFullYear())
  };
  function render(){
   const y=cursor.getFullYear(),m=cursor.getMonth(),end=new Date(y,m+1,0).getDate();
   target=Math.min(today,+new Date(y,m,Math.min(new Date(target).getDate(),end)));
   year.value=String(y);month.value=String(m);updateShortcuts();
   for(const option of month.options)option.disabled=y===now.getFullYear()&&+option.value>now.getMonth();
   prev.disabled=m===0&&year.selectedIndex===year.length-1;
   next.disabled=y===now.getFullYear()&&m===now.getMonth();
   grid.replaceChildren();status.textContent=help;
   for(let d=1;d<=end;d++){
    const date=new Date(y,m,d),at=+date;
    const el=button(String(d),()=>choose(at,el),'dateDay');
    if(d===1)el.style.gridColumnStart=String(date.getDay()+1);
    el.disabled=at>today;el.tabIndex=at===target?0:-1;
    const marked=loaded.has(at)&&!el.disabled;
    if(marked)el.dataset.loaded='';
    el.setAttribute('aria-label',label(at)+(marked?l(' · הודעות שנטענו',' · Loaded messages'):''));
    el.setAttribute('aria-pressed',String(at===focus));
    if(at===today)el.setAttribute('aria-current','date');
    grid.append(el)
   }
  }
  month.onchange=year.onchange=()=>{
   cursor.setFullYear(+year.value,+month.value,1);
   if(cursor>now)cursor.setMonth(now.getMonth());
   render()
  };
  render();exit.focus({preventScroll:true})
 }
 return {reset,open,hide,origin,setDivider:el=>{divider=el}}
})();
