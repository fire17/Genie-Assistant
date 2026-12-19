// Rotation is clockwise in quarter turns. The crop rectangle is normalized
// against the rotated image. Both preview and export use the same rectangle.
function mediaCrop(media,preview,original,state,l,resize){
 const frame=node('div','meFrame'),guide=node('div','meGuide');
 const full=()=>({turn:0,x:0,y:0,w:1,h:1});
 let draft,drag;
 media.before(frame);frame.append(media,guide);guide.hidden=true;
 const rect=()=>draft||state.crop||full();
 function natural(r){
  return r.turn%2?[original.height,original.width]:[original.width,original.height]
 }
 function size(){
  const r=rect(),[w,h]=natural(r);
  return draft?[w,h]:[Math.max(1,Math.round(w*r.w)),Math.max(1,Math.round(h*r.h))]
 }
 function position(){
  const r=draft;
  Object.assign(guide.style,{left:r.x*100+'%',top:r.y*100+'%',width:r.w*100+'%',height:r.h*100+'%'})
 }
 function fit(width,height){
  const r=rect(),[w,h]=natural(r),sx=width/(draft?1:r.w),sy=height/(draft?1:r.h);
  frame.style.width=width+'px';frame.style.height=height+'px';
  Object.assign(media.style,{
   width:original.width*sx/w+'px',height:original.height*sy/h+'px',
   left:sx*(draft ? .5 : .5-r.x)+'px',top:sy*(draft ? .5 : .5-r.y)+'px',
   transform:'translate(-50%,-50%) rotate('+r.turn*90+'deg)'
  });
  if(draft)position()
 }
 function render(ctx,width,height){
  const r=rect(),[w,h]=natural(r);
  ctx.save();
  ctx.scale(width/(w*r.w),height/(h*r.h));
  ctx.translate((.5-r.x)*w,(.5-r.y)*h);
  ctx.rotate(r.turn*Math.PI/2);
  ctx.drawImage(media,-original.width/2,-original.height/2,original.width,original.height);
  ctx.restore()
 }
 const bound=(n,min,max)=>Math.min(max,Math.max(min,n));
 function move(x,y){
  const {base:r,edge}=drag;
  const min=.09;
  if(!edge){
   draft.x=bound(r.x+x,0,1-r.w);draft.y=bound(r.y+y,0,1-r.h)
  }else{
   if(edge.includes('w')){draft.x=bound(r.x+x,0,r.x+r.w-min);draft.w=r.x+r.w-draft.x}
   if(edge.includes('e'))draft.w=bound(r.w+x,min,1-r.x);
   if(edge.includes('n')){draft.y=bound(r.y+y,0,r.y+r.h-min);draft.h=r.y+r.h-draft.y}
   if(edge.includes('s'))draft.h=bound(r.h+y,min,1-r.y)
  }
  position()
 }
 guide.onpointerdown=e=>{
  if(!draft||drag)return;
  const r=guide.getBoundingClientRect(),q=frame.getBoundingClientRect();
  const dx=Math.min(25,r.width/3),dy=Math.min(25,r.height/3);
  const edge=(e.clientX<r.left+dx?'w':e.clientX>r.right-dx?'e':'')+(e.clientY<r.top+dy?'n':e.clientY>r.bottom-dy?'s':'');
  drag={id:e.pointerId,base:{...draft},x:e.clientX,y:e.clientY,edge,q};
  guide.setPointerCapture(e.pointerId)
 };
 guide.onpointermove=e=>{
  if(drag?.id===e.pointerId)move((e.clientX-drag.x)/drag.q.width,(e.clientY-drag.y)/drag.q.height)
 };
 guide.onpointercancel=guide.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null};
 function end(){
  draft=drag=null;guide.hidden=true;resize()
 }
 function open(add,finish){
  draft={...rect()};guide.hidden=false;resize();
  add(l('ביטול','Cancel'),l('ביטול','Cancel'),finish);
  add(l('סיבוב','Rotate'),'↻',()=>{
   const {x,y,w,h,turn}=draft;
   draft={x:1-y-h,y:x,w:h,h:w,turn:(turn+1)%4};resize()
  }).classList.add('meRotate');
  add(l('איפוס','Reset'),l('איפוס','Reset'),()=>{draft=full();resize()});
  add(l('סיום','Done'),['local'],()=>{
   state.crop=draft.turn||draft.w<1||draft.h<1?draft:null;
   finish()
  }).classList.add('meCropDone')
 }
 return {open,end,render,size,fit}
}
