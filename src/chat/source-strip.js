// The strip is a view of the inbox model. It never changes the transport
// chosen in a room or reads raw contacts to derive an unread count.
window.sourceStrip=(()=>{
 const l=inboxLabel,strip=by('sourceStrip'),settings=by('sourceSettings');
 const order=()=>['main',...inboxMain.ids];
 const labels={main:['ראשי','Main'],whatsapp:['וואטסאפ','WhatsApp'],sms:['SMS','SMS'],
  telegram:['טלגרם','Telegram'],instagram:['אינסטגרם','Instagram'],messenger:['מסנג׳ר','Messenger'],
  gmail:['Gmail','Gmail'],github:['GitHub','GitHub'],genie:['ג׳יני','Genie'],agents:['סוכנים','Agents']};
 const label=id=>labels[id]?l(...labels[id]):id;
 lineArt.sourceHome='M3 10 12 2.8 21 10v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z';
 lineArt.sourceTiles='M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z';
 lineArt.sourceGear='M10 2h4l.7 2.4 2 .9 2.4-1.1 2.4 3.7L19.6 10v3l1.9 2.3-2.2 3.7-2.5-.9-2.2 1.2L14 22h-4l-.7-2.7-2.1-1.2-2.4.9-2.3-3.7L4.4 13v-3L2.5 7.9l2.3-3.7 2.5 1.1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z';
 const editLabel=()=>l('עריכת הראשי והחיבורים','Edit Main and connections');
 const inputAllowed=()=>mode==='inbox'&&!glass.dataset.picking&&!active;
 const manage=id=>{
  if(!inputAllowed())return;
  hideMenu();
  window.chatFeeds.sources(id==='main'?undefined:id)
 };
 settings.append(iconEl('sourceGear'));settings.onclick=()=>manage();
 const gridKey=btn(null,'',openGrid);
 gridKey.id='sourceGridKey';gridKey.append(iconEl('sourceTiles'));
 gridKey.setAttribute('aria-haspopup','dialog');gridKey.setAttribute('aria-expanded','false');gridKey.setAttribute('aria-controls','menu');
 // Keep controls mounted while sync updates an unread number. Holding a
 // source should never act on a different source because the list changed.
 function control(id,grid){
  let timer,held=false,x,y;
  const cancel=()=>clearTimeout(timer);
  const edit=()=>{
   cancel();
   if(!held&&button.isConnected&&!button.hidden&&inputAllowed()){
    held=true;manage(id)
   }
  };
  const button=btn(null,'sourceChoice',e=>{
   cancel();
   if((held&&e.detail)||!inputAllowed())return;
   const same=inboxMain.active===id;
   inboxMain.select(id);
   if(same)reveal(selected());
   if(!e.detail)strip.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
  });
  button.dataset.inboxSource=id;
  const mark=id==='main'?iconEl('sourceHome'):window.chatFeeds.icon(id);
  mark.className='sourceGlyph';
  mark.removeAttribute('data-source');mark.removeAttribute('title');
  mark.removeAttribute('role');mark.setAttribute('aria-hidden','true');
  const title=node('bdi','sourceName'),badge=node('span','sourceCount');
  badge.dir='ltr';
  button.append(mark,title);
  (grid?button:mark).append(badge);
  if(grid){
   button.onpointerdown=e=>{
    cancel();held=false;
    if(e.button!==0||!e.isPrimary)return;
    x=e.clientX;y=e.clientY;timer=setTimeout(edit,480)
   };
   button.onpointerup=button.onpointerleave=button.onpointercancel=cancel;
   button.onpointermove=e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>9)cancel()}
  }else if(id!=='main')button.setAttribute('aria-keyshortcuts','Alt+ArrowLeft Alt+ArrowRight');
  button.oncontextmenu=e=>{e.preventDefault();if(grid)edit()};
  button.onkeydown=e=>{
   if(e.key==='F10'&&e.shiftKey){e.preventDefault();held=false;edit()}
  };
  let signature;
  return {id,button,update(selected,counts){
   const count=inboxMain.indicator(id)?counts[id]||0:0,name=label(id),next=name+'/'+selected+'/'+count;
   if(signature===next)return;
   signature=next;
   title.textContent=name;
   badge.hidden=!count;badge.textContent=count>99?'99+':count?String(count):'';
   button.setAttribute('aria-pressed',selected);
   button.title=name+(count?' · '+count+l(' לא נקראו',' unread'):'');
   button.setAttribute('aria-label',button.title)
  }}
 }
 const home=control('main',false),quick=inboxMain.ids.map(id=>control(id,false));
 const rail=node('div','sourceRail'),status=node('span','sourceAnnouncement');
 status.setAttribute('role','status');
 rail.append(...quick.map(c=>c.button));
 strip.replaceChildren(home.button,rail,gridKey,status);
 function arrange(entries,parent,ids){
  if(entries.every((entry,i)=>entry.id===ids[i]))return;
  const focused=document.activeElement;
  entries.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  for(const entry of entries)parent.append(entry.button);
  if(entries.some(c=>c.button===focused))focused.focus({preventScroll:true})
 }
 const sign=()=>stage.dir==='rtl'?-1:1;
 function edges(){
  const offset=Math.abs(rail.scrollLeft);
  rail.classList.toggle('moreStart',offset>1);
  rail.classList.toggle('moreEnd',rail.scrollWidth-rail.clientWidth-offset>1)
 }
 function reveal(button){
  if(button===home.button)rail.scrollLeft=0;
  else{
   const box=rail.getBoundingClientRect(),r=button.getBoundingClientRect();
   const dx=Math.min(0,r.left-box.left)+Math.max(0,r.right-box.right);
   if(dx&&box.width)rail.scrollLeft+=dx*rail.clientWidth/box.width
  }
  edges()
 }
 const selected=()=>rail.querySelector('[aria-pressed=true]')||home.button;
 rail.onscroll=edges;
 rail.addEventListener('focusin',e=>{if(!press)reveal(e.target)});
 rail.ondragstart=e=>e.preventDefault();
 // Allow native scrolling and momentum until a stationary hold lifts an icon.
 // Only the drop writes the same preference as Channels and connections.
 let press=null,blocked=false;
 function commit(button,to){
  const id=button.dataset.inboxSource,left=rail.scrollLeft;
  if(inboxMain.moveSource(id,to)){
   // Keep a mid-strip drop under the finger even when Main is selected.
   rail.scrollLeft=left;
   reveal(button);
   status.textContent=label(id)+' · '+(to+1)+' / '+quick.length
  }
 }
 function finish(drop=false){
  const d=press;if(!d)return;
  press=null;clearTimeout(d.timer);cancelAnimationFrame(d.frame);
  if(!d.lifted)return;
  rail.classList.remove('sorting');
  d.button.classList.remove('lifted');
  for(const {button} of quick)button.style.transform='';
  if(drop&&inputAllowed()&&d.order===inboxMain.ids&&d.to!==d.from)commit(d.button,d.to);
  edges()
 }
 function draw(){
  const d=press;
  if(!d?.lifted)return;
  d.frame=0;
  if(!inputAllowed()||!rail.clientWidth||d.order!==inboxMain.ids)return finish();
  const {left,right}=d.box,edge=Math.min(36*d.scale,(right-left)/5);
  const speed=Math.min(1,Math.max(0,(d.x-right+edge)/edge))-Math.min(1,Math.max(0,(left+edge-d.x)/edge));
  const before=rail.scrollLeft;
  if(speed)rail.scrollLeft+=speed*9;
  if(before!==rail.scrollLeft)d.frame=requestAnimationFrame(draw);
  // Work in physical pixels so a finger moving left stays left in either language.
  const item=d.slots[d.from],scroll=(rail.scrollLeft-d.scroll)*d.scale;
  const dx=scroll+Math.max(left-item.left,Math.min(right-item.right,d.x-d.start));
  const lead=(dx>0?item.right:item.left)+dx;
  d.to=d.slots.filter((s,i)=>i!==d.from&&d.dir*(s.left+s.width/2-lead)<0).length;
  quick.forEach(({button},i)=>{
   const shift=i>=d.to&&i<d.from?1:i<=d.to&&i>d.from?-1:0;
   const offset=i===d.from?dx:shift*d.dir*item.width;
   button.style.transform=offset?'translateX('+offset/d.scale+'px)':''
  })
 }
 rail.onpointerdown=e=>{
  finish();
  const button=e.target.closest('button');
  if(!button||!e.isPrimary||e.button!==0||!inputAllowed())return;
  blocked=false;
  const from=quick.findIndex(c=>c.button===button),box=rail.getBoundingClientRect();
  const d=press={button,from,to:from,box,pointer:e.pointerId,start:e.clientX,y:e.clientY,
   dir:sign(),order:inboxMain.ids,scroll:rail.scrollLeft,scale:box.width/rail.clientWidth};
  button.setPointerCapture(e.pointerId);
  d.timer=setTimeout(()=>{
   if(!inputAllowed()||!rail.clientWidth||Math.abs(rail.scrollLeft-d.scroll)>2)return finish();
   blocked=d.lifted=true;
   d.slots=quick.map(c=>c.button.getBoundingClientRect());
   rail.classList.add('sorting');
   button.classList.add('lifted')
  },420)
 };
 rail.addEventListener('touchstart',e=>{if(e.touches.length>1)finish()},{passive:true});
 rail.addEventListener('touchmove',e=>{
  if(press?.lifted&&e.cancelable)e.preventDefault()
 },{passive:false});
 rail.onpointermove=e=>{
  const d=press;if(!d||d.pointer!==e.pointerId)return;
  if(!d.lifted){
   if(!blocked&&Math.hypot(e.clientX-d.start,e.clientY-d.y)<8)return;
   clearTimeout(d.timer);blocked=true;
   if(e.pointerType==='mouse')rail.scrollLeft=d.scroll+(d.start-e.clientX)/d.scale;
   return
  }
  if(d.x==null&&Math.abs(e.clientX-d.start)<6)return;
  d.x=e.clientX;
  if(!d.frame)d.frame=requestAnimationFrame(draw)
 };
 rail.onpointerup=e=>{
  const d=press;if(!d||d.pointer!==e.pointerId)return;
  if(d.lifted&&d.x!=null){cancelAnimationFrame(d.frame);draw()}
  finish(true)
 };
 rail.onpointercancel=rail.onlostpointercapture=e=>{if(press?.pointer===e.pointerId)finish()};
 rail.addEventListener('click',e=>{if(blocked&&e.detail){e.preventDefault();e.stopPropagation()}},true);
 rail.onkeydown=e=>{
  const step={ArrowLeft:-sign(),ArrowRight:sign()}[e.key];
  if(!step||!inputAllowed()||press)return;
  e.preventDefault();
  const to=quick.findIndex(c=>c.button===e.target)+step;
  if(e.altKey)commit(e.target,to);else quick[to]?.button.focus()
 };
 window.addEventListener('blur',()=>finish());
 document.addEventListener('visibilitychange',()=>finish());
 new ResizeObserver(()=>{
  if(press&&press.box.width!==rail.getBoundingClientRect().width)finish();
  if(!press&&rail.clientWidth)reveal(selected())
 }).observe(rail);
 let picker=null,previous,ordered;
 function openGrid(){
  if(!inputAllowed())return;
  if(!menu.hidden)return hideMenu();
  const panel=node('div');panel.id='sourceGrid';panel.setAttribute('role','dialog');
  panel.setAttribute('aria-modal','true');
  const head=node('div','sourceGridHead'),title=node('strong'),close=btn(null,'',hideMenu);
  close.append(iconEl('x'));head.append(title,close);
  const entries=order().map(id=>control(id,true));
  const grid=node('div','sourceTiles');grid.append(...entries.map(c=>c.button));
  const manageKey=btn(null,'',()=>manage()),caption=node('span');
  manageKey.id='sourceGridManage';manageKey.append(iconEl('sourceGear'),caption);
  panel.append(head,grid,manageKey);picker={panel,entries,grid,title,close,caption};
  panel.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();hideMenu();return}
   if(e.key==='Tab'){
    if(e.shiftKey&&e.target===close){e.preventDefault();manageKey.focus()}
    if(!e.shiftKey&&e.target===manageKey){e.preventDefault();close.focus()}
    return
   }
   const index=entries.findIndex(c=>c.button===e.target);
   if(index<0)return;
   const forward=stage.dir==='ltr'?1:-1;
   const delta={ArrowRight:forward,ArrowLeft:-forward,ArrowDown:3,ArrowUp:-3}[e.key];
   if(delta&&entries[index+delta]){e.preventDefault();entries[index+delta].button.focus()}
  };
  popMenu(gridKey,[panel]);render();
  watch.observe(menu,{attributes:true,attributeFilter:['hidden'],childList:true});
  panel.querySelector('[aria-pressed=true]')?.focus()
 }
 // The existing menu owns the scrim and Android Back. Drop its transient
 // grid on every kind of dismissal, including leaving the inbox.
 const watch=new MutationObserver(()=>{
  if(!picker||(!menu.hidden&&picker.panel.isConnected))return;
  watch.disconnect();
  picker.panel.remove();picker=null;
  gridKey.setAttribute('aria-expanded','false');
  if(menu.hidden&&!strip.hidden&&document.activeElement===document.body&&chatInfo.hidden)
   gridKey.focus({preventScroll:true})
 });
 function render(){
  const show=mode==='inbox';
  const magic=by('magicButton'),onMain=show&&inboxMain.active==='main';
  if(magic.hidden===onMain)magic.hidden=!onMain;
  if(strip.hidden===show)strip.hidden=settings.hidden=!show;
  if(!show){finish();return}
  const current=inboxMain.active,counts=inboxMain.counts();
  const changed=ordered!==inboxMain.ids;
  if(changed||!inputAllowed()||previous!==current)finish();
  ordered=inboxMain.ids;
  if(changed)arrange(quick,rail,ordered);
  const title=l('מקורות','Sources');
  if(strip.getAttribute('aria-label')!==title||!settings.title){
   strip.setAttribute('aria-label',title);
   settings.title=editLabel();settings.setAttribute('aria-label',settings.title);
   gridKey.title=l('כל המקורות','All sources');gridKey.setAttribute('aria-label',gridKey.title)
  }
  home.update(current==='main',counts);
  for(const entry of quick)entry.update(entry.id===current,counts);
  if(changed||previous!==current)reveal(selected());
  previous=current;
  if(picker){
   picker.panel.setAttribute('aria-label',title);picker.title.textContent=title;
   picker.close.setAttribute('aria-label',l('סגירה','Close'));
   picker.caption.textContent=editLabel();
   arrange(picker.entries,picker.grid,order());
   picker.entries.forEach(entry=>entry.update(entry.id===current,counts))
  }
 }
 render();
 return {render,label,back(){
  if(!press?.lifted)return false;
  finish();return true
 }}
})();
