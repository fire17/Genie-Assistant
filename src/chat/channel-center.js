// The status button owns the connection. Only its neighbouring switch
// changes Main. Neither the preview nor changing a default opens a thread.
function refreshSources(){
 chatInfo.querySelector('[data-source-list]')?.updateMain?.()
}
lineArt.meshRadio='M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M12 14v7m-2-9a2 2 0 1 0 4 0 2 2 0 1 0-4 0';
function channelCenter(body,focus){
 const title=l('הצגה בראשי כברירת מחדל','Show on Main by default');
 const preview=node('div','mainPreview'),list=node('div','sourceList');
 const main=btn(null,'mainPage',()=>inboxMain.select('main'));
 const headline=node('span','mainHeading'),icons=node('span','mainIcons');
 headline.append(iconEl('sourceHome'),node('bdi','',l('ראשי','Main')));
 main.append(headline,icons);main.setAttribute('aria-label',l('חזרה לראשי','Open Main'));
 const controls=new Map(),status=node('span','sourceAnnouncement');
 status.setAttribute('role','status');
 let expanded=null,drag=null;
 function expand(id){
  expanded=id;
  for(const [key,c] of controls){
   const open=key===id;
   c.handle.setAttribute('aria-expanded',String(open));
   c.toggle.hidden=open;c.up.hidden=c.down.hidden=!open
  }
 }
 function move(id,to,focus){
  if(!body.isConnected||drag||!inboxMain.moveSource(id,to))return;
  const c=controls.get(id);
  body.updateMain();
  if(focus)(focus.disabled?c.handle:focus).focus({preventScroll:true});
  c.row.scrollIntoView({block:'nearest',behavior:'instant'});
  status.textContent=c.name+' · '+(to+1)+' / '+controls.size
 }
 // Translate rows until drop. Reparenting the captured handle mid-gesture
 // would cancel touch input and a cancelled gesture must leave no edits.
 function drawDrag(){
  const d=drag;
  cancelAnimationFrame(d.frame);
  if(!body.isConnected||chatInfo.hidden||d.order!==inboxMain.ids)return finish(false);
  const bounds=body.getBoundingClientRect(),scale=bounds.height/body.offsetHeight;
  if(!scale)return finish(false);
  const edge=Math.min(54*scale,bounds.height/4);
  const dy=Math.min(1,Math.max(0,(d.y-bounds.bottom+edge)/edge))-
           Math.min(1,Math.max(0,(bounds.top+edge-d.y)/edge));
  const before=body.scrollTop;
  if(dy)body.scrollTop+=dy*11;
  if(body.scrollTop!==before)d.frame=requestAnimationFrame(drawDrag);
  const delta=(d.y-d.start)/scale+body.scrollTop-d.scroll;
  const end=list.clientHeight-d.top-d.height;
  const offset=Math.max(-d.top,Math.min(end,delta));
  // Shift each neighbour as the leading edge crosses its midpoint. Rows
  // can have different heights when a connection label wraps.
  const leading=d.top+offset+(offset>0?d.height:0);
  d.to=d.slots.filter(s=>s.row!==d.row&&s.center<leading).length;
  d.slots.forEach(({row},i)=>{
   const y=row===d.row?offset:i>=d.to&&i<d.from?d.height:i<=d.to&&i>d.from?-d.height:0;
   row.style.transform=y?'translateY('+y+'px)':''
  })
 }
 function finish(commit){
  const d=drag;if(!d)return;
  drag=null;cancelAnimationFrame(d.frame);
  d.row.classList.remove('sourceLift');
  list.classList.remove('sourceDragging');
  for(const {row} of d.slots)row.style.transform='';
  if(commit&&d.order===inboxMain.ids)move(d.id,d.to)
 }
 function grip(id,name,row){
  let moved=false;
  const toggle=()=>expand(expanded===id?null:id);
  // A browser can suppress the compatibility click after a touch drag.
  // Use one captured pointer sequence per gesture and keep native keyboard
  // and accessibility activation on the button's non-pointer click.
  const handle=btn(null,'sourceGrip',e=>{if(!e.detail)toggle()});
  handle.dataset.reorder=id;
  handle.setAttribute('aria-label',l('שינוי סדר','Reorder')+' · '+name);
  handle.setAttribute('aria-expanded','false');
  handle.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End');
  handle.onkeydown=e=>{
   if(e.key==='Escape'){if(drag)finish(false);else expand(null);return}
   const order=inboxMain.ids,i=order.indexOf(id);
   const to={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:order.length-1}[e.key];
   if(Number.isInteger(to)){e.preventDefault();move(id,to,handle)}
  };
  handle.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||drag)return;
   handle.setPointerCapture(e.pointerId);
   moved=false;
   const order=inboxMain.ids,from=order.indexOf(id);
   drag={id,row,order,from,to:from,pointer:e.pointerId,start:e.clientY,scroll:body.scrollTop,
    top:row.offsetTop,height:row.offsetHeight,slots:Array.from(list.children,r=>({row:r,center:r.offsetTop+r.offsetHeight/2}))}
  };
  handle.onpointermove=e=>{
   if(drag?.pointer!==e.pointerId)return;
   if(!moved){
    if(Math.abs(e.clientY-drag.start)<5)return;
    moved=true;row.classList.add('sourceLift');list.classList.add('sourceDragging')
   }
   drag.y=e.clientY;drawDrag()
  };
  handle.onpointerup=e=>{
   if(drag?.pointer!==e.pointerId)return;
   finish(moved);
   if(!moved&&handle.contains(document.elementFromPoint(e.clientX,e.clientY)))toggle()
  };
  handle.onlostpointercapture=handle.onpointercancel=e=>{if(drag?.pointer===e.pointerId)finish(false)};
  handle.oncontextmenu=e=>e.preventDefault();
  return handle
 }
 for(const button of body.querySelectorAll('.feedItem[data-provider]')){
  const id=button.dataset.provider,name=button.querySelector('bdi').textContent;
  const row=node('div','sourceSetting'),toggle=btn(null,'mainSwitch',()=>{
   if(body.isConnected&&inboxMain.setDefault(id,!inboxMain.enabled(id))){
    body.updateMain();makeList()
   }
  });
  toggle.dataset.mainDefault=id;toggle.setAttribute('role','switch');
  toggle.setAttribute('aria-label',title+' · '+name);
  toggle.append(node('span'));
  const handle=grip(id,name,row);
  function arrow(delta,label){
   const key=btn(null,'sourceMove',()=>move(id,inboxMain.ids.indexOf(id)+delta,key));
   key.hidden=true;key.setAttribute('aria-label',label+' · '+name);key.append(iconEl('next'));
   return key
  }
  const up=arrow(-1,l('הזזה למעלה','Move up')),down=arrow(1,l('הזזה למטה','Move down'));
  row.append(handle,button,toggle,up,down);
  controls.set(id,{row,handle,toggle,up,down,name})
 }
 function highlight(id){
  const toggle=controls.get(id)?.toggle;
  if(!toggle||!body.isConnected)return;
  expand(null);
  const row=toggle.parentElement;
  row.scrollIntoView({block:'nearest',behavior:'instant'});
  toggle.focus({preventScroll:true});
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
   row.animate?.([{backgroundColor:'#97ffed46'},{backgroundColor:'transparent'}],{duration:850})
 }
 // Keep the preview mounted so moving a shortcut never replays its entrance.
 function side(index){
  const page=btn(null,'mainSide',()=>highlight(inboxMain.ids[index]));
  for(let i=0;i<3;i++)page.append(node('i'));
  return page
 }
 const sides=[side(0),side(1)];
 preview.append(sides[0],main,sides[1]);
 const info=node('p','mainHint',l('גררו את הנקודות או לחצו עליהן להצגת חצים. בפס הערוצים אפשר להחליק לצדדים, או ללחוץ לחיצה ארוכה ולגרור לשינוי הסדר.',
  'Drag the dots or tap them for arrows. On the home screen, swipe the channel bar to see more, or hold and drag to reorder.'));
 const hint=node('p','mainHint',l('לחיצה ארוכה על שיחה מאפשרת לבחור בנפרד. השינוי לא משפיע על החיבור או על הארכיון.',
  'Long-press a chat to choose individually. Connections and archives stay as they are.'));
 chatInfo.querySelector('.infoBar h2').append(node('span','mainSection',title));
 // Source indicators are separate from chat counts, notifications and
 // membership of Main. Keep the individual switches in one compact section.
 const alerts=node('div','sourceIndicators');
 const label=l('חיווי הודעות שלא נקראו','Unread indicators');
 const head=btn(null,'indicatorHead',()=>{
  choices.hidden=!choices.hidden;
  head.setAttribute('aria-expanded',String(!choices.hidden))
 });
 const summary=node('bdi','indicatorSummary');
 head.append(node('bdi','',label),summary,iconEl('next'));
 head.setAttribute('aria-expanded','false');
 head.setAttribute('aria-controls','sourceIndicatorChoices');
 const choices=node('div','indicatorChoices');
 choices.id='sourceIndicatorChoices';choices.hidden=true;
 const options=new Map();
 function change(id,on){
  if(body.isConnected&&inboxMain.setIndicator(id,on))body.updateMain()
 }
 const actions=node('div','indicatorActions');
 for(const on of [true,false]){
  actions.append(btn(on?l('הפעלת הכול','Turn all on'):l('כיבוי הכול','Turn all off'),'',()=>change('all',on)))
 }
 choices.append(node('p','mainHint',l('בחרו איפה להציג חיווי בפס המקורות ובתפריט המקורות. ההתראות והמספרים ליד השיחות לא ישתנו.',
  'Choose where to show unread badges in the bar and source grid. Chat counts and notifications stay the same.')),actions);
 alerts.append(head,choices);
 function updateIndicators(order){
  const ids=['main',...order];
  let count=0;
  for(const [i,id] of ids.entries()){
   let key=options.get(id);
   if(!key){
    const name=window.sourceStrip.label(id);
    key=btn(null,'indicatorSwitch mainSwitch',()=>change(id,!inboxMain.indicator(id)));
    key.dataset.unreadIndicator=id;
    key.setAttribute('role','switch');key.setAttribute('aria-label',label+' · '+name);
    const mark=node('i','indicatorMark');
    mark.append(id==='main'?iconEl('sourceHome'):icon(id));
    key.append(mark,node('bdi','',name),node('span'));
    options.set(id,key)
   }
   const before=choices.children[i+2];
   if(before!==key)choices.insertBefore(key,before||null);
   const on=inboxMain.indicator(id);
   key.setAttribute('aria-checked',String(on));
   if(on)count++
  }
  head.classList.toggle('hasIndicators',count>0);
  summary.textContent=!count?l('כבוי','Off'):count===ids.length?l('הכול','All'):count+' / '+ids.length
 }
 body.prepend(directoryEntry(),preview,alerts,info,list,hint,status);
 let displayed='';
 body.updateMain=()=>{
  const enabled=[],order=inboxMain.ids;
  updateIndicators(order);
  if(displayed!==order.join()){
   finish(false);displayed=order.join();
   sides.forEach((page,i)=>{
    const id=order[i],mark=page.querySelector('.feedMark');
    if(mark?.dataset.source===id)return;
    page.setAttribute('aria-label',controls.get(id)?.name||labels[id]);
    if(mark)mark.replaceWith(icon(id));else page.prepend(icon(id))
   });
   for(const [i,id] of order.entries()){
    const c=controls.get(id);
    if(!c)continue;
    c.up.disabled=i===0;c.down.disabled=i===order.length-1;
    if(list.children[i]!==c.row)list.insertBefore(c.row,list.children[i]||null)
   }
  }
  for(const id of order){
   const toggle=controls.get(id)?.toggle;if(!toggle)continue;
   const on=inboxMain.enabled(id);
   toggle.setAttribute('aria-checked',String(on));
   if(on)enabled.push(icon(id))
  }
  if(!enabled.length)enabled.push(node('span','',l('בחירה לפי שיחה','Individual chats')));
  icons.replaceChildren(...enabled)
 };
 body.updateMain();
 if(typeof focus==='string')highlight(focus)
}
