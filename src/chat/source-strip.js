// The strip is a view of the inbox model. It never changes the transport
// chosen in a room or reads raw contacts to derive an unread count.
window.sourceStrip=(()=>{
 const l=inboxLabel,strip=by('sourceStrip'),settings=by('sourceSettings');
 const slots=4,order=()=>['main',...inboxMain.ids];
 const labels={main:['ראשי','Main'],whatsapp:['וואטסאפ','WhatsApp'],sms:['SMS','SMS'],
  telegram:['טלגרם','Telegram'],instagram:['אינסטגרם','Instagram'],messenger:['מסנג׳ר','Messenger'],
  gmail:['Gmail','Gmail'],genie:['ג׳יני','Genie'],agents:['סוכנים','Agents']};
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
   inboxMain.select(id);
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
  button.onpointerdown=e=>{
   cancel();held=false;
   if(e.button!==0||!e.isPrimary)return;
   x=e.clientX;y=e.clientY;timer=setTimeout(edit,480)
  };
  button.onpointerup=button.onpointerleave=button.onpointercancel=cancel;
  button.onpointermove=e=>{if(Math.hypot(e.clientX-x,e.clientY-y)>9)cancel()};
  button.oncontextmenu=e=>{e.preventDefault();edit()};
  button.onkeydown=e=>{
   if(e.key==='F10'&&e.shiftKey){e.preventDefault();held=false;edit()}
  };
  let signature;
  return {id,button,update(selected,counts){
   const count=counts[id]||0,name=label(id),next=name+'/'+selected+'/'+count;
   if(signature===next)return;
   signature=next;
   title.textContent=name;
   badge.hidden=!count;badge.textContent=count>99?'99+':String(count);
   button.setAttribute('aria-pressed',selected);
   button.title=name+(count?' · '+count+l(' לא נקראו',' unread'):'');
   button.setAttribute('aria-label',button.title)
  }}
 }
 const quick=order().map(id=>control(id,false));
 strip.replaceChildren(...quick.map(c=>c.button),gridKey);
 function arrange(entries,parent,before=null){
  const ids=order();
  if(entries.every((entry,i)=>entry.id===ids[i]))return;
  const focused=document.activeElement;
  entries.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  for(const entry of entries)parent.insertBefore(entry.button,before);
  if(entries.some(c=>c.button===focused))focused.focus({preventScroll:true})
 }
 let picker=null;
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
  if(!show)return;
  const current=inboxMain.active,counts=inboxMain.counts();
  arrange(quick,strip,gridKey);
  // Main stays pinned. A source opened from overflow borrows only the last slot.
  const overflow=quick.findIndex(c=>c.id===current)>slots;
  const title=l('מקורות','Sources');
  if(strip.getAttribute('aria-label')!==title||!settings.title){
   strip.setAttribute('aria-label',title);
   settings.title=editLabel();settings.setAttribute('aria-label',settings.title);
   gridKey.title=l('כל המקורות','All sources');gridKey.setAttribute('aria-label',gridKey.title)
  }
  for(const [i,entry] of quick.entries()){
   const id=entry.id,visible=i<slots||id===current||i===slots&&!overflow;
   if(entry.button.hidden===visible)entry.button.hidden=!visible;
   entry.update(id===current,counts)
  }
  if(picker){
   picker.panel.setAttribute('aria-label',title);picker.title.textContent=title;
   picker.close.setAttribute('aria-label',l('סגירה','Close'));
   picker.caption.textContent=editLabel();
   arrange(picker.entries,picker.grid);
   picker.entries.forEach(entry=>entry.update(entry.id===current,counts))
  }
 }
 render();
 return {render,label}
})();
