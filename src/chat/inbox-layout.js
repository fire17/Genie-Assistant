// Positions and SuperLists are local to a source. The underlying chats, provider
// pin order, unread flags and archive membership are never written here.
const inboxLayout=(()=>{
 const store='genie.inbox.layout.v1',l=inboxLabel;
 Object.assign(lineArt,{
  layer:'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  rise:'M12 20V4m-7 7 7-7 7 7',lower:'M12 4v16m-7-7 7 7 7-7'
 });
 const scope=()=>mode==='archive'?'archive':inboxMain.active+(inboxLists.has(filter)?'/'+filter:'');
 const key=row=>row?.dataset.stack||row?.chatArchive?.id;
 const time=t=>Math.max(t.posts?.at(-1)?.at||0,draftInboxActivity(t));
 const empty=()=>({order:[],groups:[],at:0});
 function read(){
  const result=new Map(),entries=localRead(store,[]);
  if(Array.isArray(entries))for(const pair of entries){
   if(!Array.isArray(pair)||typeof pair[0]!=='string')continue;
   const data=pair[1],valid=ids=>Array.isArray(ids)&&ids.every(id=>typeof id==='string');
   if(!valid(data?.order)||!Array.isArray(data.groups))continue;
   const seen=new Set(),groups=[];
   for(const group of data.groups)if(valid(group)&&group.length>1&&!group.some(id=>seen.has(id))&&new Set(group).size===group.length){
    groups.push(group);for(const id of group)seen.add(id)
   }
   result.set(pair[0],{groups,order:[...new Set(data.order)],at:Number(data.at)||0})
  }
  return result
 }
 let views=read(),view='',expanded=new Set(),membership=new Map(),drag=null,changing=false;
 const model=()=>views.get(view)||empty();
 const raisedDrafts=new Set();
 function save(next){
  // Pre-account WhatsApp hosts may only rearrange during this session.
  const saved=new Map();
  for(const [name,value] of next){
   const persistent=id=>!id.startsWith('["wa","",');
   const order=value.order.filter(persistent),groups=value.groups.map(g=>g.filter(persistent)).filter(g=>g.length>1);
   if(order.length||groups.length)saved.set(name,{order,groups,at:value.at})
  }
  try{if(saved.size)localStorage.setItem(store,JSON.stringify([...saved]));else localStorage.removeItem(store)}
  catch{notice(l('לא ניתן לשמור את הסידור במכשיר','Couldn’t save this layout on the device'));return false}
  views=next;return true
 }
 function clear(list,keepStacks=false){
  cancel();expanded.clear();
  if(list){
   const next=new Map(views);
   for(const [name,data] of views)if(name.endsWith('/'+list)){
    if(keepStacks&&data.groups.length)next.set(name,{...data,order:[]});
    else next.delete(name)
   }
   save(next)
  }else{views=new Map();try{localStorage.removeItem(store)}catch{}}
 }
 function slotsFor(rows,{order,groups,at},idFor,groupsByID){
  const ranks=new Map(order.map((id,i)=>[id,i]));
  for(const g of groups)for(const id of g)groupsByID.set(id,g);
  const grouped=new Map(),slots=[];
  for(const t of rows){
   const id=idFor(t),g=groupsByID.get(id);
   let slot=g&&grouped.get(g);
   if(!slot){
    slot={items:[],rank:Infinity,pinned:false,draft:false,activity:0,g};
    if(g)grouped.set(g,slot);
    slots.push(slot)
   }
   slot.items.push(t);
   slot.rank=Math.min(slot.rank,ranks.get(id)??Infinity);
   slot.pinned||=!!t.pinned;slot.draft||=!!(t.draft||t.draftPreview);
   const when=time(t);
   if(when>at||t.draft||t.draftPreview)slot.activity=Math.max(slot.activity,when)
  }
  // The existing sort breaks ties. Let new activity and temporary drafts
  // rise above saved positions without overwriting those positions.
  if(order.length)slots.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||
   (!a.pinned&&(Number(b.draft)-Number(a.draft)||b.activity-a.activity))||a.rank-b.rank);
  return slots
 }
 const newestFirst=(a,b)=>time(b)-time(a);
 // Read Main without touching the current source, filters, drag or expansion.
 // The caller supplies the flat Main roster, including unified conversations.
 function superLists(roster){
  const layout=views.get('main');
  if(!layout?.groups.length)return [];
  const rows=roster.filter(t=>!inboxArchive.archived(t)).sort(inboxOrder);
  const slots=slotsFor(rows,layout,t=>inboxArchive.key(t.archiveMembers?.[0]||t.root||t),new Map());
  return slots.filter(s=>s.items.length>1).map(({g,items})=>({id:g[0],items:items.sort(newestFirst)}))
 }
 function arrange(rows,states){
  const current=scope();
  if(view!==current){view=current;expanded.clear()}
  membership.clear();raisedDrafts.clear();
  if(mode==='new')return rows;
  for(const t of rows)if(!t.pinned&&(t.draft||t.draftPreview))raisedDrafts.add(states.get(t).id);
  if(!views.has(view))return rows;
  const slots=slotsFor(rows,model(),t=>states.get(t).id,membership);
  const result=[];
  for(const {items,g,pinned} of slots){
   if(items.length===1||search.value.trim()){
    result.push(...items);continue
   }
   items.sort(newestFirst);
   const id=g[0],open=expanded.has(id);
   result.push({id,stackLayout:true,items,pinned,open});
   if(open)result.push(...items)
  }
  return result
 }
 function header(row,slot,defer){
  const {items,id,open,pinned}=slot;
  row.dataset.stack=id;delete row.dataset.contact;
  row.chatPerson=row.chatArchive=row.chatMatch=null;
  row.classList.add('stackHeader');
  row.setAttribute('aria-expanded',open);
  row.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
  const count=items.length,unread=items.reduce((sum,t)=>sum+(Number(t.unread)||0),0);
  row.classList.toggle('unseen',!!unread);
  const faces=node('span','stackFaces'),main=row.firstElementChild;
  for(const t of items.slice(1,3).reverse())faces.append(avatar(t,defer));
  faces.append(main);row.prepend(faces);
  const badge=node('span','stackBadge');
  if(!open)badge.append(node('span','stackLabel','SuperList'));
  badge.append(node('span','',count),iconEl('next'));row.append(badge);
  const meta=row.querySelector('.meta'),summary=row.querySelector('.summary');
  if(pinned&&!items[0].pinned)meta.querySelector('strong').after(iconEl('selPin','selPinMark'));
  summary.querySelector('.count,.marker')?.remove();
  const label='SuperList · '+l(count+' שיחות',count+' chats');
  if(open){
   meta.querySelector('strong').textContent=label;
   summary.replaceChildren(node('small','',items.map(t=>t.name).join(' · ')))
  }
  if(unread)summary.append(node('span','count',unread));
  row.setAttribute('aria-label',[open?l('כיווץ','Collapse'):l('הרחבה','Expand'),label,
   ...items.slice(0,4).map(t=>t.name),unread&&l(unread+' לא נקראו',unread+' unread')].filter(Boolean).join(' · '));
  row.onclick=()=>{
   if(!row.isConnected)return;
   if(expanded.has(id))expanded.delete(id);else expanded.add(id);
   redraw(id)
  }
 }
 function members(rows){
  let inside=false;
  for(const row of rows){
   const id=row.chatArchive?.id,group=id&&membership.get(id);
   const child=!!group&&inside===group[0];
   if(row.dataset.stack)inside=row.getAttribute('aria-expanded')==='true'?row.dataset.stack:false;
   else if(!child)inside=false;
   row.classList.toggle('stackMember',child)
  }
 }
 const buttons=()=>[...chatRows.children].filter(key);
 const reduce=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 function redraw(focus){
  const animate=!reduce(),positions=new Map();
  if(animate)for(const row of buttons())positions.set(inboxRowID(row),row.offsetTop);
  changing=true;
  try{makeList()}finally{changing=false}
  const top=box.scrollTop,bottom=top+box.clientHeight;
  for(const row of buttons()){
   const id=key(row);
   if(id===focus&&!row.classList.contains('stackMember'))row.focus({preventScroll:true});
   if(!animate||row.offsetTop>bottom+80||row.offsetTop<top-80)continue;
   const y=positions.get(inboxRowID(row)),delta=y===undefined?-12:y-row.offsetTop;
   if(delta||row.dataset.stack===focus)row.animate?.([
    {transform:'translateY('+Math.max(-90,Math.min(90,delta))+'px)',opacity:y===undefined ? .15 : .76},
    {transform:'none',opacity:1}
   ],{duration:210,easing:'cubic-bezier(.2,.8,.28,1)'})
  }
 }
 // Change only visible slots. Hidden members remain in their stack across
 // archive, source filters, account changes and partial page refreshes.
 function update(ids,target,kind){
  if(!ids.length||mode==='new'||active||view!==scope())return;
  const {groups,order}=model(),before=[],seen=new Set();
  for(const row of buttons()){
   const id=key(row),members=membership.get(id)||[id];
   if(!seen.has(members[0])){
    before.push(...members);seen.add(members[0])
   }
  }
  if(!ids.every(id=>before.includes(id))||target&&!before.includes(target))return inboxArchive.changed();
  const moving=new Set(ids),remaining=groups.map(g=>g.filter(id=>!moving.has(id))).filter(g=>g.length>1);
  const dest=membership.get(target)||[target];
  let next=before.filter(id=>!moving.has(id)),focus=ids[0],message;
  if(kind==='reset'){
   next=[];remaining.splice(0,remaining.length,...groups);message=l('הסדר המקורי הוחזר','Original order restored')
  }else if(kind==='split'){
   next=before;message=l('ה־SuperList פורקה','SuperList dissolved')
  }else if(kind==='stack'){
   const base=dest.filter(id=>!moving.has(id));
   if(!base.length)return;
   const previous=remaining.findIndex(g=>g.includes(base[0]));
   if(previous!==-1)remaining.splice(previous,1);
   const joined=[...base,...ids];
   remaining.push(joined);
   next.splice(next.indexOf(base.at(-1))+1,0,...ids);focus=joined[0];
   message=dest.length>1?l('נוסף ל־SuperList','Added to SuperList'):l('נוצרה SuperList','SuperList created')
  }else{
   const anchor=dest.filter(id=>!moving.has(id));
   if(!anchor.length)return;
   const at=kind==='before'?next.indexOf(anchor[0]):next.indexOf(anchor.at(-1))+1;
   next.splice(at,0,...ids);
   if(ids.length>1)remaining.push(ids);
   message=kind==='extract'?l('השיחה הוצאה מה־SuperList','Chat removed from SuperList'):l('הסדר נשמר','Order saved')
  }
  if(kind!=='reset'){
   // Moving a different chat while a draft is raised must not save that
   // temporary position. Recover the underlying rank on the first edit.
   let baseline=order;
   if(!order.length&&raisedDrafts.size&&!groups.length){
    const rank=inboxLists.get(filter)?.rank;
    baseline=buttons().sort((a,b)=>{
     const x=a.chatPerson,y=b.chatPerson;
     return rank?rank.get(x.id)-rank.get(y.id):Number(!!y.pinned)-Number(!!x.pinned)||
      (x.pinned&&y.pinned&&((y.pinRank||0)-(x.pinRank||0)))||(y.posts.at(-1)?.at||0)-(x.posts.at(-1)?.at||0)
    }).map(key)
   }
   const visible=new Set(before),fixed=new Set();
   if(raisedDrafts.size){
    const known=new Set(baseline);
    for(const id of raisedDrafts){
     const slot=membership.get(id)||[id];
     if(slot.every(x=>known.has(x)&&!moving.has(x)&&!dest.includes(x)))for(const x of slot)fixed.add(x)
    }
    next=next.filter(id=>!fixed.has(id))
   }
   let i=0;
   const merged=baseline.map(id=>visible.has(id)&&!fixed.has(id)?next[i++]:id);
   next=merged.concat(next.slice(i))
  }
  const layouts=new Map(views);
  if(next.length||remaining.length)layouts.set(view,{groups:remaining,order:next,at:Date.now()});
  else layouts.delete(view);
  if(!save(layouts))return;
  expanded.clear();redraw(focus);notice(message)
 }
 function lift(row){
  const id=key(row);
  return row.dataset.stack?membership.get(id)||[]:[id]
 }
 function neighbor(row,direction){
  const roots=buttons().filter(b=>!b.classList.contains('stackMember'));
  const root=row.classList.contains('stackMember')?roots.find(b=>b.dataset.stack===membership.get(key(row))?.[0]):row;
  const candidate=roots[roots.indexOf(root)+direction];
  return candidate&&!!candidate.querySelector('.selPinMark .selPin')===!!root.querySelector('.selPinMark .selPin')?candidate:null
 }
 function options(items,add){
  const rows=items.map(s=>s.element),ids=rows.map(key);
  if(mode==='new'||ids.some(id=>!id))return;
  if(ids.length>1){
   if(!ids.some(id=>membership.has(id)))add('stack',l('יצירת SuperList','Create SuperList'),'layer',()=>update(ids.slice(1),ids[0],'stack'));
   return
  }
  const row=rows[0],group=membership.get(ids[0]);
  if(group){
   add('extract',l('הוצאה מה־SuperList','Remove from SuperList'),'rise',()=>update(ids,group.find(id=>id!==ids[0]),'extract'));
   add('split',l('פירוק ה־SuperList','Dissolve SuperList'),'layer',()=>update(group,null,'split'))
  }
  for(const dir of [-1,1]){
   const other=neighbor(row,dir);
   if(other)add(dir===1?'lower':'rise',dir===1?l('הזזה למטה','Move down'):l('הזזה למעלה','Move up'),dir===1?'lower':'rise',
    ()=>update(group||ids,key(other),dir===1?'after':'before'))
  }
  if(model().order.length)add('resetOrder',l('חזרה לסדר המקורי','Restore original order'),'restore',()=>update(ids,null,'reset'))
 }
 chatRows.addEventListener('keydown',e=>{
  if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key)||glass.dataset.picking)return;
  const row=e.target.closest('.contact');
  if(!key(row)||mode==='new')return;
  e.preventDefault();
  const down=e.key==='ArrowDown',to=neighbor(row,down?1:-1);
  if(to)update(membership.get(key(row))||[key(row)],key(to),down?'after':'before')
 });
 // The existing long-press selection owns the first 435ms. Only a second,
 // deliberate movement after selection takes over the gesture. Ordinary
 // vertical scroll and the quick archive swipe keep their existing paths.
 let suppressTap=false;
 function arm(row,release){
  if(row===drag?.row&&!drag.armed){
   drag.armed=true;drag.release=release;row.classList.add('layoutArmed')
  }
 }
 function unmark(d){
  clearTimeout(d.dwell);
  d.target?.classList.remove('dropBefore','dropAfter','dropWaiting','dropJoin');
  d.target=null;d.join=false;d.waiting=false
 }
 function finish(drop){
  const d=drag;if(!d)return;
  drag=null;clearTimeout(d.timer);cancelAnimationFrame(d.frame);
  d.row.classList.remove('layoutArmed','layoutOrigin');
  if(!d.ghost)return;
  d.ghost.remove();delete glass.dataset.reordering;
  const {target,join,after}=d;unmark(d);
  if(drop&&target?.isConnected&&d.row.isConnected&&!active&&view===scope()){
   update(lift(d.row),key(target),join?'stack':after?'after':'before')
  }
 }
 function cancel(){finish(false)}
 function point(d){
  const {x,y,rect,scale}=d;
  d.ghost.style.transform='translate3d('+(x-rect.left)/scale+'px,'+(y-rect.top)/scale+'px,0)';
  let target=document.elementFromPoint(x,y)?.closest('#chatRows .contact');
  if(!key(target)||d.row===target||lift(d.row).includes(key(target)))return unmark(d);
  const bounds=target.getBoundingClientRect(),part=(y-bounds.top)/bounds.height;
  const same=membership.has(key(d.row))&&membership.get(key(d.row))===membership.get(key(target));
  const waiting=!same&&part>.2&&part<.8;
  const after=waiting?y>d.startY:part>.5;
  if(same&&d.row.dataset.stack)return unmark(d);
  // Keep a pinned and unpinned section distinct, including when aiming at
  // the divider between them. Deliberate stacks may span both sections.
  const pinned=el=>!!el.querySelector('.selPinMark .selPin');
  if(pinned(d.row)!==pinned(target)&&!waiting&&after!==pinned(target))return unmark(d);
  if(target===d.target&&waiting===d.waiting&&(waiting||d.after===after))return;
  unmark(d);d.target=target;d.after=after;d.waiting=waiting;
  target.classList.add(after?'dropAfter':'dropBefore');
  if(waiting){
   const existing=membership.has(key(target));
   target.classList.add('dropWaiting');
   d.hint.textContent=existing?l('החזקה להוספה ל־SuperList','Hold to add to SuperList'):l('החזקה ליצירת SuperList','Hold to create SuperList');
   d.dwell=setTimeout(()=>{
    if(d!==drag||target!==d.target)return;
    d.join=true;
    target.classList.remove('dropWaiting','dropAfter','dropBefore');
    target.classList.add('dropJoin');
    d.hint.textContent=existing?l('שחרור להוספה ל־SuperList','Release to add to SuperList'):l('שחרור ליצירת SuperList','Release to create SuperList')
   },580)
  }else d.hint.textContent=l('שחרור להזזה','Release to move')
 }
 function move(d){
  if(d!==drag)return;
  if(active||!d.row.isConnected||view!==scope())return cancel();
  const bounds=box.getBoundingClientRect(),edge=Math.min(42*d.scale,bounds.height*.18);
  let dy=0;
  if(d.y<bounds.top+edge)dy=(d.y-bounds.top-edge)/edge;
  if(d.y>bounds.bottom-edge)dy=(d.y-bounds.bottom+edge)/edge;
  const old=box.scrollTop;
  if(dy)box.scrollTop+=Math.round(10*Math.max(-1,Math.min(1,dy)));
  point(d);d.frame=box.scrollTop!==old?requestAnimationFrame(()=>move(d)):0
 }
 function begin(d){
  suppressTap=true;d.release?.();d.row.classList.add('layoutOrigin');
  try{chatRows.setPointerCapture(d.id)}catch{}
  glass.dataset.reordering='true';
  const ghost=d.ghost=node('div','layoutGhost');
  const label=node('div','about'),name=d.row.querySelector('.meta strong')?.textContent;
  d.hint=node('small','',l('גרירה להזזה','Drag to move'));
  label.append(node('strong','',name),d.hint);
  ghost.setAttribute('aria-hidden','true');
  ghost.append(d.row.querySelector('.stackFaces,.face').cloneNode(true),label);
  by('inbox').append(ghost);d.rect=by('inbox').getBoundingClientRect();
  d.scale=d.rect.width/by('inbox').offsetWidth||1
 }
 chatRows.addEventListener('pointerdown',e=>{
  cancel();suppressTap=false;
  const row=e.target.closest('.contact');
  if(!key(row)||active||mode==='new'||glass.dataset.picking||!e.isPrimary||e.button!==0)return;
  drag={id:e.pointerId,row,startX:e.clientX,startY:e.clientY};
  if(row.dataset.stack)drag.timer=setTimeout(()=>arm(row),435)
 });
 chatRows.addEventListener('contextmenu',e=>{if(e.target.closest('.stackHeader')||drag?.ghost)e.preventDefault()});
 chatRows.addEventListener('dragstart',e=>{if(drag)e.preventDefault()});
 chatRows.addEventListener('touchmove',e=>{
  if(drag?.armed&&e.cancelable)e.preventDefault()
 },{passive:false});
 document.addEventListener('pointermove',e=>{
  const d=drag;if(!d||d.id!==e.pointerId)return;
  const distance=Math.hypot(e.clientX-d.startX,e.clientY-d.startY);
  if(!d.armed){if(distance>10)cancel();return}
  if(!d.ghost){
   if(distance<9)return;
   begin(d)
  }
  d.x=e.clientX;d.y=e.clientY;
  if(!d.frame)d.frame=requestAnimationFrame(()=>move(d))
 },true);
 document.addEventListener('pointerup',e=>{
  if(e.pointerId!==drag?.id)return;
  if(drag.ghost){drag.x=e.clientX;drag.y=e.clientY;point(drag)}
  finish(true)
 },true);
 document.addEventListener('pointerdown',e=>{suppressTap=false;if(drag&&drag.id!==e.pointerId)cancel()},true);
 document.addEventListener('click',e=>{
  if(suppressTap&&e.detail){suppressTap=false;e.stopImmediatePropagation();e.preventDefault()}
 },true);
 document.addEventListener('pointercancel',cancel,true);
 document.addEventListener('visibilitychange',cancel);
 box.addEventListener('scroll',()=>{if(!drag?.ghost)cancel()},{passive:true});
 window.addEventListener('blur',cancel);
 window.addEventListener('resize',cancel);
 function back(){if(!drag?.ghost)return false;cancel();return true}
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&back()){e.preventDefault();e.stopImmediatePropagation()}
 },true);
 window.addEventListener('storage',e=>{
  if(e.key!==null&&e.key!==store)return;
  cancel();views=read();expanded.clear();if(!active)makeList()
 });
 return {arrange,superLists,header,members,options,clear,arm,back,cancel,get changing(){return changing}}
})();
