// The Android host returns opaque handles and local thumbnail URLs. Full
// files enter the regular picker and review path only on an explicit tap.
window.genieGallery=(()=>{
 const host=window.GenieHost;
 const supported=!!(host?.galleryPage&&host.galleryPick&&host.closeGallery);
 const l=(en,he)=>stage.dir==='rtl'?he:en;
 let ticket=0,scope=null;
 const idPattern=/^[\w-]{40,160}$/;
 const url='https://appassets.androidplatform.net/genie-gallery/';
 function control(icon,label,fn,cls='gaControl'){
  const b=btn(null,cls,fn);
  b.setAttribute('aria-label',label);b.title=label;
  b.append(iconEl(icon));return b
 }
 function close(){if(supported)host.closeGallery()}
 function itemView(item,index,select){
  const key=btn(null,'gaTile',select),img=node('img'),order=node('span','gaIndex');
  img.alt='';img.draggable=false;img.decoding='async';
  img.onerror=()=>{img.hidden=true;key.classList.add('gaNoThumb')};
  img.src=item.thumb;key.append(img,order);order.hidden=true;
  const duration=item.video?noteClock(item.seconds||0):'';
  const label=(item.video?l('Video ','סרטון '):l('Photo ','תמונה '))+(index+1)+(duration?' · '+duration:'');
  if(item.video){
   const clip=node('span','gaDuration',duration);clip.dir='ltr';
   clip.prepend(iconEl('previewVideo'));key.append(clip)
  }
  key.update=n=>{
   key.setAttribute('aria-pressed',String(n>0));
   key.setAttribute('aria-label',label+(n?l(' · Selection ',' · בחירה ')+n:''));
   order.textContent=n||'';order.hidden=!n
  };
  key.oncontextmenu=e=>e.preventDefault();
  return key
 }
 // Keep landscape tiles near their portrait size, with one complete
 // square row in the short tray. Expanded galleries use the same columns.
 const tileCount=(width,portrait)=>stage.classList.contains('landscape')?Math.max(4,Math.ceil(width/98)):portrait;
 // A single page can be in flight. Replacing the owner, switching albums
 // or closing the sheet invalidates all late responses from that request.
 function browse(view,strip,select,onAccess){
  const grid=node('div','gaTiles'),tiles=new Map(),items=[],known=new Set();
  view.dir=stage.dir;view.append(grid);
  let filter='recent',cursor='',waiting=0,frame=0,done=false,timeout,disposed=false;
  let columns=0,size=0,choice=new Map();
  function page(){
   if(waiting||done||disposed)return;
   waiting=++ticket;
   timeout=setTimeout(()=>{if(waiting){waiting=0;done=true;onAccess('error',items.length)}},6500);
   host.galleryPage(waiting,filter,cursor)
  }
  function move(e,i){
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
   const right=view.dir==='rtl'?-1:1;
   const delta={ArrowRight:right,ArrowLeft:-right,ArrowUp:!strip&&-columns,ArrowDown:!strip&&columns}[e.key];
   if(!delta)return;
   e.preventDefault();
   if(!strip&&Math.abs(delta)===1&&Math.floor(i/columns)!==Math.floor((i+delta)/columns))return;
   const target=tiles.get(i+delta);
   if(target){
    target.focus({preventScroll:true});
    if(!view.classList.contains('gaCompact'))target.scrollIntoView({block:'nearest',inline:'nearest'})
   }
  }
  function render(){
   frame=0;
   if(disposed||!view.clientWidth||!view.clientHeight)return;
   const compact=view.classList.contains('gaCompact');
   const count=strip?1:tileCount(view.clientWidth,compact||view.closest('[data-origin=attach]')?4:3);
   const side=strip?view.clientHeight:view.clientWidth/count;
   const resized=side!==size||columns!==count;
   // Resize in place so focus and the first visible row survive rotation.
   // In an RTL strip, the browser reports negative offsets from the right.
   let pos=strip?Math.abs(view.scrollLeft):compact?0:view.scrollTop;
   if(resized&&size){
    const oldRow=Math.floor(pos/size),offset=pos/size-oldRow;
    pos=Math.round((Math.floor(oldRow*columns/count)+offset)*side)
   }
   size=side;columns=count;
   const start=Math.max(0,Math.floor(pos/size)-1)*count;
   // The dock shows exactly one row. Extra focusable tiles would make Tab
   // scroll through hidden rows without expanding the gallery.
   const end=Math.min(items.length,compact?count:(Math.ceil((pos+(strip?view.clientWidth:view.clientHeight))/size)+2)*count);
   grid.style[strip?'width':'height']=(compact?1:Math.ceil(items.length/count))*size+'px';
   if(resized){
    if(strip)view.scrollLeft=view.dir==='rtl'?-pos:pos;
    else view.scrollTop=pos
   }
   for(const [i,key] of tiles)if(i<start||i>=end){key.remove();tiles.delete(i)}
   for(let i=start;i<end;i++){
    let key=tiles.get(i);
    if(!key){
     const item=items[i];
     key=itemView(item,i,()=>select(item));
     key.update(choice.get(item.key));key.onkeydown=e=>move(e,i);tiles.set(i,key);
     // Prepend recycled rows in reading order on a reverse scroll.
     grid.insertBefore(key,grid.children[i-start]||null)
    }else if(!resized)continue;
    key.style.cssText='top:'+(strip?0:Math.floor(i/count)*size)+'px;inset-inline-start:'+(strip?i:i%count)*size+'px;width:'+size+'px;height:'+size+'px'
   }
   if(end+count>=items.length)page()
  }
  function schedule(){if(!frame&&!disposed)frame=requestAnimationFrame(render)}
  function received({detail:d}){
   if(!d||!waiting||waiting!==d.ticket||disposed)return;
   clearTimeout(timeout);waiting=0;
   for(const m of d.items||[]){
    if(!idPattern.test(m.id)||m.thumb!==url+m.id)continue;
    const key=m.key||m.id;
    if(!known.has(key)){items.push({...m,key});known.add(key)}
   }
   done=!d.next||d.next===cursor||!!d.error;cursor=d.next||'';
   onAccess(d.error?'error':d.access,items.length);
   schedule()
  }
  function reload(name){
   filter=name;items.length=0;known.clear();tiles.clear();grid.replaceChildren();
   view.scrollTop=view.scrollLeft=0;clearTimeout(timeout);waiting=0;cursor='';done=false;page()
  }
  const observer=new ResizeObserver(schedule);
  observer.observe(view);view.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('genieGalleryPage',received);
  page();
  return {reload,schedule,select(keys){
   choice=new Map(keys.map((k,i)=>[k,i+1]));
   for(const [i,key] of tiles)key.update(choice.get(items[i].key))
  },dispose(){
   disposed=true;clearTimeout(timeout);cancelAnimationFrame(frame);
   view.removeEventListener('scroll',schedule);observer.disconnect();
   window.removeEventListener('genieGalleryPage',received);
   grid.remove();items.length=0;tiles.clear();known.clear()
  }}
 }
 function mount(parent,{open,choose}){
  const row=node('div','gaStrip');parent.append(row);
  let keep=false,reader;
  const empty=btn(l('Open gallery','פתיחת גלריה'),'gaBrowse',open);
  row.append(empty);empty.hidden=supported;
  if(supported)reader=browse(row,true,m=>{
   keep=true;choose([m.id],{media:[m]})
  },(_,n)=>empty.hidden=!!n);
  function refresh(){reader?.reload('recent')}
  window.addEventListener('genieGalleryAccess',refresh);
  return ()=>{window.removeEventListener('genieGalleryAccess',refresh);reader?.dispose();row.remove();if(!keep)close()}
 }
 function sheet(shade,actions,{cancel,choose,system,initial,caption,once}){
  const panel=node('section','gaSheet'),handle=btn(null,'gaHandle',()=>snap(level===2?1:2));
  const header=node('div','gaHeader'),albums=node('div','gaAlbums'),title=btn('','gaTitle',()=>{
   albums.hidden=!albums.hidden;title.setAttribute('aria-expanded',String(!albums.hidden));
   if(!albums.hidden)albums.querySelector('[aria-pressed=true]')?.focus()
  });
  const quality=btn('HD','gaHD',()=>{
   reduced=!reduced;quality.textContent=reduced?'SD':'HD';quality.setAttribute('aria-pressed',String(!reduced))
  });
  quality.title=l('Media quality','איכות המדיה');quality.setAttribute('aria-pressed','true');
  quality.setAttribute('aria-label',quality.title);
  const folders={recent:l('Recents','אחרונים'),camera:l('Camera','מצלמה'),videos:l('Videos','סרטונים'),screenshots:l('Screenshots','צילומי מסך')};
  const closeBtn=control('x',l('Close','סגירה'),cancel);
  const view=node('div','gaScroll'),empty=node('div','gaEmpty'),prompt=node('span'),area=node('div','gaArea');
  const openPicker=control('archive',l('Browse files','עיון בקבצים'),system,'gaBrowseFiles');
  const more=btn(l('Choose from device','בחירה מהמכשיר'),'gaBrowse',system);
  const request=btn(l('Allow photo access','אישור גישה למדיה'),'gaBrowse',()=>host.requestGalleryAccess?.());
  const all=btn(l('More albums','אלבומים נוספים'),'gaBrowse',system);
  // Each selection keeps its own draft while this sheet is open, even across
  // album changes, a trip into review, or a deselect and reselect.
  const selected=new Map(),drafts=new Map(),foot=node('div','gaFoot'),field=node('textarea','gaCaption');
  const warning=node('div','gaWarning');warning.setAttribute('role','status');warning.hidden=true;
  let level=0,reduced=false,reader,filter='recent',gesture,pull,kept=false;
  const first=()=>drafts.get(selected.keys().next().value);
  function next(){
   const media=[...selected.values()];
   if(!media.length)return;
   kept=true;
   choose(media.map(x=>x.id),{media,resume:!!level,reduced,drafts:media.map(x=>drafts.get(x.key))})
  }
  const edit=control('write',l('Edit selection','עריכת הבחירה'),next,'gaEdit');
  const review=control('next',l('Review selected items','בדיקת הפריטים שנבחרו'),next,'gaReview');
  const badge=node('bdi');review.append(badge);
  const single=btn(null,'gaSingle',()=>{
   if(!once||selected.size!==1)return;
   first().once=!first().once;sync()
  });
  single.setAttribute('aria-label',l('View once','צפייה חד־פעמית'));
  single.append(by('hearOnce').querySelector('svg').cloneNode(true));
  field.rows=1;field.maxLength=1024;field.placeholder=l('Add a caption…','הוספת כיתוב…');
  field.oninput=()=>{if(first())first().caption=field.value};
  field.setAttribute('aria-label',field.placeholder);field.dir='auto';field.onfocus=()=>snap(2);
  function sync(){
   const n=selected.size;reader?.select([...selected.keys()]);
   foot.hidden=!n;openPicker.hidden=!!n;badge.textContent=n;
   single.hidden=!once||n!==1;
   warning.hidden=true;
   field.value=first()?.caption??'';
   single.setAttribute('aria-pressed',String(!!first()?.once));
   edit.style.backgroundImage=n?'url("'+selected.values().next().value.thumb+'")':''
  }
  function toggle(m){
   if(selected.has(m.key))selected.delete(m.key);
   else{
    if(selected.size&&(first().once||drafts.get(m.key)?.once)){
     warning.textContent=l('View once works with one item. Turn it off to add more.','צפייה חד־פעמית זמינה לפריט אחד. כדי להוסיף עוד פריטים יש לכבות אותה.');
     warning.hidden=false;return
    }
    if(!drafts.has(m.key))drafts.set(m.key,{caption:drafts.size?'':caption,fromDraft:!drafts.size,once:false});
    selected.set(m.key,m)
   }
   if(!level)return next();
   sync()
  }
  function pick(name){
   filter=name;title.textContent=folders[name];
   if(albums.contains(document.activeElement))title.focus({preventScroll:true});
   albums.hidden=true;title.setAttribute('aria-expanded','false');
   for(const b of albums.querySelectorAll('[data-name]'))b.setAttribute('aria-pressed',String(name===b.dataset.name));
   empty.hidden=true;reader?.reload(name)
  }
  for(const [name,label] of Object.entries(folders)){
   const key=btn(label,'gaFolder',()=>pick(name));key.dataset.name=name;albums.append(key)
  }
  albums.append(all);pick(filter);empty.append(prompt,request,more);
  panel.dataset.origin=initial?'camera':'attach';
  header.append(closeBtn,title,quality);area.append(view,empty,openPicker);
  foot.append(edit,field,single,review);
  panel.append(handle,actions,header,albums,area,warning,foot);shade.replaceChildren(panel);
  // Hidden header/footer buttons remain mounted as the sheet changes size.
  // Cycle through the currently visible controls, including the folder menu.
  panel.addEventListener('keydown',e=>{
   if(e.key!=='Tab')return;
   const scope=albums.hidden?panel:albums;
   const keys=[...scope.querySelectorAll('button:enabled,textarea:enabled')].filter(b=>b.getClientRects().length);
   if(e.target===keys.at(e.shiftKey?0:-1)){
    e.preventDefault();keys.at(e.shiftKey?-1:0).focus()
   }
  });
  const room=by('room');
  // A drag above the dock belongs to the conversation. A tap outside
  // dismisses the tray without also opening a link or starting a recording.
  function outside(e){
   if(level||!panel.isConnected||e.target.closest('#jumpLatest'))return;
   e.stopImmediatePropagation();
   if(e.type==='click'||e.type==='contextmenu'){
    e.preventDefault();
    if(e.type==='click'){
     const focusDraft=e.target.id==='draft';
     cancel();
     if(focusDraft)draft.focus({preventScroll:true})
    }
   }else if(e.type==='pointerdown')e.preventDefault()
  }
  const guarded=['pointerdown','click','contextmenu'];
  for(const event of guarded)room.addEventListener(event,outside,true);
  const state=scope={panel,back(){
   if(!albums.hidden){albums.hidden=true;title.setAttribute('aria-expanded','false');title.focus({preventScroll:true});return true}
   if(selected.size){
    if(foot.contains(document.activeElement))title.focus({preventScroll:true});
    selected.clear();sync();return true
   }
   if(level&&!initial){snap(level-1);return true}
   return false
  }};
  function snap(to){
   gesture=pull=null;
   if(to<0)return cancel();
   level=selected.size&&to===0?1:to;panel.style.removeProperty('height');panel.removeAttribute('data-moving');
   panel.dataset.level=level;shade.dataset.level=level;
   room.inert=!!level;
   shade.setAttribute('aria-modal',String(!!level));
   const focused=document.activeElement;
   actions.hidden=!!level;header.hidden=!level;view.classList.toggle('gaCompact',!level);
   if(level&&actions.contains(focused))closeBtn.focus({preventScroll:true});
   if(!level&&(header.contains(focused)||view.contains(focused)))actions.firstElementChild?.focus({preventScroll:true});
   albums.hidden=true;title.setAttribute('aria-expanded','false');
   handle.setAttribute('aria-label',level===2?l('Collapse','צמצום'):l('Expand gallery','הרחבת גלריה'));
   if(!level){
    if(filter!=='recent')pick('recent');
    view.scrollTop=0
   }
   reader?.schedule()
  }
  function access(mode,n){
   const limited=mode==='none'||mode==='selected'||mode==='images'||mode==='videos';
   empty.hidden=!!n;prompt.textContent=mode==='error'?l('Couldn’t load media','טעינת המדיה נכשלה'):mode==='none'?'':l('No media here','אין מדיה כאן');
   request.hidden=!limited||!host?.requestGalleryAccess;
   if(n&&limited&&host?.requestGalleryAccess)albums.append(request);else empty.insertBefore(request,more)
  }
  function refresh(){
   if(!reader||scope!==state)return;
   selected.clear();sync();reader.reload(filter)
  }
  sync();snap(initial?2:0);
  if(supported)reader=browse(view,false,toggle,access);
  else{area.hidden=true;handle.disabled=true;panel.classList.add('gaPlain')}
  window.addEventListener('genieGalleryAccess',refresh);
  panel.addEventListener('click',e=>{
   if('dragged' in panel.dataset){e.preventDefault();e.stopPropagation();delete panel.dataset.dragged}
  },true);
  const dimensions=new ResizeObserver(()=>{
   if(scope!==state||!panel.isConnected)return;
   panel.style.setProperty('--ga-side',panel.clientWidth/tileCount(panel.clientWidth,4)+'px');
   if(!level&&!gesture?.moved&&!pull?.moved)glass.style.setProperty('--attach-height',panel.offsetHeight+'px')
  });dimensions.observe(panel);
  // Dragging on the handle or compact row works with a mouse or touch.
  panel.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0||!supported||level&&!e.target.closest('.gaHeader,.gaHandle')||e.target.closest('.gaAlbums'))return;
   delete panel.dataset.dragged;
   (e.target.closest('button')||panel).setPointerCapture(e.pointerId);
   gesture={y:e.clientY,x:e.clientX,id:e.pointerId,start:performance.now(),height:panel.offsetHeight,scale:panel.getBoundingClientRect().width/panel.offsetWidth}
  });
  panel.addEventListener('pointermove',e=>{
   const g=gesture;if(!g||e.pointerId!==g.id)return;
   const delta=(e.clientY-g.y)/g.scale;
   if(!g.moved){
    if(Math.abs(delta)<7||Math.abs(e.clientX-g.x)>Math.abs(e.clientY-g.y))return;
    g.moved=true;panel.setPointerCapture(g.id);panel.dataset.moving=''
   }
   panel.style.height='clamp(72px,'+(g.height-delta)+'px,100%)'
  });
  function release(e){
   const g=gesture;if(!g||g.id!==e.pointerId)return;gesture=null;
   if(!g.moved)return;
   panel.dataset.dragged='';setTimeout(()=>delete panel.dataset.dragged,160);
   const dy=(e.clientY-g.y)/g.scale;
   const threshold=performance.now()-g.start<260?24:50;
   snap(e.type==='pointercancel'||Math.abs(dy)<threshold?level:dy<0?(level===2||dy< -180?2:level+1):(initial||dy>g.height*.6?-1:level-1))
  }
  panel.addEventListener('pointerup',release);panel.addEventListener('pointercancel',release);
  // Let a pull starting at the top of the grid move the sheet itself.
  // Retain native scrolling and momentum for every other gesture.
  panel.addEventListener('touchstart',e=>{
   // A second finger can land outside the grid. Restore the snap height
   // before abandoning a drag so its temporary inline height never sticks.
   if(e.touches.length!==1){
    if(pull?.moved||gesture?.moved)snap(level);
    gesture=pull=null;return
   }
   if(!level||!view.contains(e.target)||view.scrollTop>0)return;
   const t=e.touches[0];
   pull={x:t.clientX,y:t.clientY,scale:panel.getBoundingClientRect().width/panel.offsetWidth,height:panel.offsetHeight,start:performance.now()}
  },{passive:true});
  view.addEventListener('touchmove',e=>{
   if(!pull)return;
   const t=e.touches[0],dy=(t.clientY-pull.y)/pull.scale;
   if(!pull.moved){
    if(e.touches.length!==1||Math.abs(t.clientX-pull.x)>Math.abs(t.clientY-pull.y)||dy<0&&level===2||view.scrollTop>0||!e.cancelable){
     pull=null;return
    }
    if(Math.abs(dy)<3)return;
    pull.moved=true;panel.dataset.moving=''
   }
   if(e.cancelable)e.preventDefault();
   pull.dy=dy;
   panel.style.height='clamp(72px,'+(pull.height-dy)+'px,100%)'
  },{passive:false});
  function drop(e){
   const p=pull;pull=null;
   if(!p?.moved)return;
   const dy=p.dy;
   snap(e.type==='touchcancel'||Math.abs(dy)<(performance.now()-p.start<260?24:50)?level:
    dy>0?(initial?-1:level-1):2)
  }
  view.addEventListener('touchend',drop);
  view.addEventListener('touchcancel',drop);
  state.open=()=>snap(1);
  state.suspend=()=>{
   const scroll=view.scrollTop;
   panel.remove();shade.removeAttribute('data-level');glass.style.removeProperty('--attach-height');
   kept=false;
   return ()=>{
    shade.setAttribute('aria-label',l('Attach to chat','צירוף לשיחה'));
    room.inert=!!level;shade.dataset.level=level;shade.replaceChildren(panel);
    sync();view.scrollTop=scroll;reader?.schedule();closeBtn.focus({preventScroll:true})
   }
  };
  state.drop=id=>{
   for(const [key,m] of selected)if(m.id===id)selected.delete(key);
   sync()
  };
  state.dispose=()=>{
   for(const event of guarded)room.removeEventListener(event,outside,true);
   shade.setAttribute('aria-modal','true');
   reader?.dispose();dimensions.disconnect();window.removeEventListener('genieGalleryAccess',refresh);
   glass.style.removeProperty('--attach-height');shade.removeAttribute('data-level');
   if(!kept)close();
   if(scope===state)scope=null
  };
  (initial?closeBtn:actions.firstElementChild)?.focus({preventScroll:true});
  return state
 }
 return {mount,sheet,close,supported}
})();
