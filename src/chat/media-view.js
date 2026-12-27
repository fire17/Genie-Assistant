// Viewer controls only traverse this thread's rendered media. Opening the
// next file reuses the same authorization, progress and recovery as a tap.
 function viewerControls(){
  const nav=node('div','waViewNav'),points=new Map();
  let scale=1,x=0,y=0,start=null,pinch=null,lastTap=null,current=null;
  const en=()=>stage.dir==='ltr',direction=()=>en()?1:-1;
  function key(glyph,run){
   const b=button(glyph,e=>{e.stopPropagation();run()},'waViewKey');
   nav.append(b);return b
  }
  const prev=key('‹',()=>step(-1)),counter=node('bdi','waViewCount');nav.append(counter);
  const next=key('›',()=>step(1));
  let source=null;
  lineArt.waSaveVisual='M12 3v12m-5-5 5 5 5-5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3';
  const save=button('',async e=>{
   e.stopPropagation();
   const params=source,target=current;
   const isOpen=()=>source===params&&current===target&&!viewer.hidden&&viewerKey===params.id;
   if(!e.isTrusted||!params||!isOpen()||save.disabled)return;
   save.disabled=true;save.setAttribute('aria-busy','true');
   try{
    if(params.telegram)await window.telegramMedia.save(target,params.telegram,params.blob);
    else if(params.direct)await window.genieFriends.saveAttachment(params.direct);
    else await window.waDocument.saveVisual(target,params,ask,isOpen,save)
   }
   finally{save.disabled=false;save.removeAttribute('aria-busy')}
  },'waViewKey waViewerSave');
  save.append(iconEl('waSaveVisual'));nav.append(save);
  // Export the current ordinary still only, without file metadata, paths or chat IDs.
  const mac=button('',event=>{
   event.stopPropagation();
   if(!event.isTrusted||mac.hidden||!source||!current||viewer.hidden||still.hidden||viewerKey!==source.id||
      !still.complete||!still.naturalWidth||!still.naturalHeight||!window.GenieHost?.hasMacViewer?.())return;
   const canvas=document.createElement('canvas'),factor=Math.min(1,2048/Math.max(still.naturalWidth,still.naturalHeight));
   canvas.width=Math.max(1,Math.round(still.naturalWidth*factor));
   canvas.height=Math.max(1,Math.round(still.naturalHeight*factor));
   try{
    canvas.getContext('2d').drawImage(still,0,0,canvas.width,canvas.height);
    const url=canvas.toDataURL('image/jpeg',0.84);
    if(url.startsWith('data:image/jpeg;base64,'))window.GenieHost.openMacPhoto(url.split(',')[1])
   }finally{canvas.width=canvas.height=0}
  },'waViewKey');
  mac.textContent='Mac';mac.style.fontSize='13px';mac.hidden=true;nav.append(mac);
  const zoom=key('+',()=>toggle(0,0));
  nav.setAttribute('role','group');counter.setAttribute('aria-live','polite');
  viewer.append(nav);nav.hidden=true;
  nav.onclick=e=>e.stopPropagation();
  const items=()=>Array.from(stream.querySelectorAll('.waPreview:not(.waSticker,[data-spoiler])')).filter(b=>!b.disabled);
  function step(by){
   if(!current||viewer.hidden||glass.dataset.picking)return;
   const all=items(),index=all.indexOf(current),target=all[index+by];
   if(index<0||!target)return;
   viewer.hidden=true;window.waPlayback.closeViewer();dismissMedia();
   window.revealAlbumItem(target.closest('.post'));
   target.scrollIntoView({block:'nearest'});target.click()
  }
  // CSS transforms don't change the image's layout box. Keep the geometry
  // for this gesture only, including the stage's scale on desktop.
  let gestureBox=null;
  function measure(){
   const r=viewer.getBoundingClientRect();
   return {cx:r.left+r.width/2,cy:r.top+r.height/2,width:r.width,height:r.height,
    sx:viewer.offsetWidth/r.width||1,sy:viewer.offsetHeight/r.height||1,
    photoWidth:still.offsetWidth,photoHeight:still.offsetHeight}
  }
  function invalidate(){gestureBox=null}
  function cancelGesture(){
   start=pinch=lastTap=null;points.clear();invalidate()
  }
  still.addEventListener('load',invalidate);
  window.addEventListener('resize',()=>{
   // A release relative to the new center must not navigate or dismiss.
   const pulling=start?.pull;
   cancelGesture();
   if(pulling&&!viewer.hidden)paint()
  });
  // Reapply pan limits after the phone lays out the rotated stage.
  new ResizeObserver(()=>{
   invalidate();
   if(scale>1&&!viewer.hidden&&!still.hidden)paint()
  }).observe(viewer);
  function paint(){
   const box=gestureBox||measure();
   const dx=Math.max(0,(box.photoWidth*scale/box.sx-box.width)/2);
   const dy=Math.max(0,(box.photoHeight*scale/box.sy-box.height)/2);
   x=Math.max(-dx,Math.min(x,dx))||0;y=Math.max(-dy,Math.min(y,dy))||0;
   still.style.transform='translate3d('+(x*box.sx)+'px,'+(y*box.sy)+'px,0) scale('+scale+')';
   const glyph=scale>1?'−':'+',label=scale>1?(en()?'Reset zoom':'איפוס תקריב'):(en()?'Zoom in':'הגדלה');
   if(zoom.textContent!==glyph)zoom.textContent=glyph;
   if(zoom.getAttribute('aria-label')!==label)zoom.setAttribute('aria-label',label)
  }
  function toggle(cx,cy){
   still.classList.remove('waReturning');
   const z=scale>1?1:2.5;x=cx*(1-z);y=cy*(1-z);scale=z;paint()
  }
  function pos(e){
   gestureBox??=measure();
   return {x:e.clientX-gestureBox.cx,y:e.clientY-gestureBox.cy}
  }
  function pair(){
   const [a,b]=points.values();
   return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
  }
  still.addEventListener('dragstart',e=>e.preventDefault());
  still.addEventListener('click',e=>{if(current)e.stopPropagation()});
  still.addEventListener('pointerdown',e=>{
   if(!current||e.button!==0||points.size>=2)return;
   still.classList.remove('waReturning');
   still.setPointerCapture(e.pointerId);
   const p=pos(e);points.set(e.pointerId,p);
   if(points.size===2){
    if(start?.pull)paint();
    pinch={...pair(),tx:x,ty:y,scale};start=lastTap=null
   }else start={...p,tx:x,ty:y,time:performance.now()}
  });
  // Draw only the open photo. A vertical pull must never open a neighbour,
  // even when the finger drifts sideways or a second finger starts a pinch.
  const downward=(dx,dy)=>dy>1.5*Math.abs(dx);
  still.addEventListener('pointermove',e=>{
   if(!points.has(e.pointerId))return;
   const p=pos(e);points.set(e.pointerId,p);
   if(pinch&&points.size===2){
    const a=pair();scale=Math.min(6,Math.max(1,pinch.scale*a.d/pinch.d));
    x=a.x-(pinch.x-pinch.tx)*scale/pinch.scale;
    y=a.y-(pinch.y-pinch.ty)*scale/pinch.scale;paint()
   }else if(scale>1&&start){x=start.tx+p.x-start.x;y=start.ty+p.y-start.y;paint()}
   else if(start){
    const dx=p.x-start.x,dy=p.y-start.y;
    if(!start.drag&&Math.hypot(dx,dy)>10){
     start.drag=true;start.pull=downward(dx,dy);lastTap=null
    }
    if(start.pull){
     const drop=Math.max(0,dy);
     still.style.transform='translate3d(0,'+drop*gestureBox.sy+'px,0) scale('+(1-Math.min(.12,drop/1000))+')'
    }
   }
  });
  function end(e){
   if(!points.delete(e.pointerId))return;
   // Continue panning from the remaining finger without starting a fresh
   // tap, swipe or pull when the pinch ends.
   if(pinch&&points.size===1&&scale>1&&e.type==='pointerup'&&!viewer.hidden){
    const [finger]=points.values();
    start={...finger,tx:x,ty:y,drag:true};pinch=null;return
   }
   const a=start,b=a&&!viewer.hidden&&pos(e);start=pinch=null;
   if(!points.size)invalidate();
   if(!b)return;
   const dx=b.x-a.x,dy=b.y-a.y,time=performance.now();
   if(a.pull){
    if(e.type==='pointerup'&&scale===1&&dy>75&&downward(dx,dy))viewer.hidden=true;
    else{still.classList.add('waReturning');paint()}
    return
   }
   if(e.type!=='pointerup'){lastTap=null;return}
   if(scale===1&&Math.abs(dx)>52&&Math.abs(dx)>1.5*Math.abs(dy))return step(dx<0?direction():-direction());
   if(a.drag||Math.hypot(dx,dy)>10||time-a.time>360)return;
   if(lastTap&&time-lastTap.time<340&&Math.hypot(lastTap.x-b.x,lastTap.y-b.y)<32){
    lastTap=null;toggle(b.x,b.y)
   }else lastTap={...b,time}
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])still.addEventListener(type,end);
  viewer.addEventListener('keydown',e=>{
   if(!current||e.target.closest('video'))return;
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();step(e.key==='ArrowRight'?direction():-direction())
   }
  });
  return {
   open(button,video,params){
    source=params;save.hidden=!source;
    mac.hidden=!!(video||!params||!params.id||button?.closest('[data-spoiler],[data-view-once]')||!window.GenieHost?.hasMacViewer?.());
    mac.title=en()?'View on Mac':'הצגה במק';mac.setAttribute('aria-label',mac.title);
    save.title=en()?(video?'Save video':'Save photo'):(video?'שמירת סרטון':'שמירת תמונה');
    save.setAttribute('aria-label',save.title);
    current=button;viewer.classList.add('waViewing');
    const all=items(),index=all.indexOf(button);
    nav.hidden=false;nav.dir=stage.dir;zoom.hidden=video;
    nav.setAttribute('aria-label',en()?'Media controls':'פקדי מדיה');
    prev.disabled=index<=0;next.disabled=index<0||index+1>=all.length;
    prev.textContent=en()?'‹':'›';next.textContent=en()?'›':'‹';
    prev.setAttribute('aria-label',en()?'Previous media':'מדיה קודמת');
    next.setAttribute('aria-label',en()?'Next media':'מדיה הבאה');
    prev.hidden=next.hidden=counter.hidden=index<0||all.length<2;
    counter.textContent=(index+1)+' / '+all.length;
    if(!video)paint()
   },
   reset(){
    if(viewer.hidden&&viewer.contains(document.activeElement))current?.focus({preventScroll:true});
    source=current=null;scale=1;x=y=0;cancelGesture();
    still.classList.remove('waReturning');still.style.transform='';nav.hidden=true;viewer.classList.remove('waViewing')
   }
  }
 }
 const gallery=viewerControls();
