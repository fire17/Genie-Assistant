// Use the visible sheet itself as SourceGraphic. WebKit can refract this layer
// without copying message nodes, reading pixels, or doing any work on scroll.
// Only the interior of the floating capsule gets displaced. The tab controls,
// hit targets, focused elements and keyboard stay in their original space.
function makeDockOptics(schedule){
 const dock=by('appDock'),page=by('dockPage');
 const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
 const supported=typeof SVGFEImageElement!=='undefined'&&typeof SVGFEDisplacementMapElement!=='undefined';
 const ns='http://www.w3.org/2000/svg';
 const make=(tag,attrs={})=>{
  const el=document.createElementNS(ns,tag);
  for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
  return el
 };
 let active=null,geometry='',effect=null,failed=false;
 const atlas=new Map();
 let sequence=0,follow=null;
 solid.addEventListener('change',schedule);
 function reset(){
  active?.removeAttribute('data-dock-optics');
  active?.style.removeProperty('--dock-optics');
  follow=null;active=null;geometry='';effect?.remove();effect=null
 }
 // This tiny texture contains capsule geometry only. Its two channels are
 // lookup offsets along the normal. Give the short travelling lens
 // curvature on both axes, including the straight part of the capsule.
 function texture(w,h,thumb=false){
  const size=w+'x'+h+(thumb?'t':'');
  if(atlas.has(size))return atlas.get(size);
  const canvas=document.createElement('canvas'),q=2;
  canvas.width=w*q;canvas.height=h*q;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(canvas.width,canvas.height);
  const data=pixels.data,r=h/2;
  for(let y=0,i=0;y<canvas.height;y++){
   const dy=(y+.5)/q-r;
   for(let x=0;x<canvas.width;x++,i+=4){
    const u=(x+.5)/q,dx=u-Math.max(r,Math.min(w-r,u));
    const distance=Math.sqrt(dx*dx+dy*dy);
    if(distance>=r)continue;
    const t=distance/r;
    // A gradual slope through the centre keeps motion visible even
    // when only the middle of one line of text passes under the lens.
    const k=255*(thumb?.29+.18*t*t:.155+.31*t*t*t)/r;
    const lateral=thumb?.68*(u-w/2)*h/w+.32*dx:dx;
    data[i]=127.5-lateral*k;
    data[i+1]=127.5-dy*k;
    data[i+3]=255*Math.min(1,(r-distance)*q)
   }
  }
  ctx.putImageData(pixels,0,0);
  const url=canvas.toDataURL();
  canvas.width=canvas.height=1;
  if(!url.startsWith('data:image/png'))throw Error('No lens texture');
  if(atlas.size>=4)atlas.delete(atlas.keys().next().value);
  atlas.set(size,url);return url
 }
 function mount(surface,bounds,slot,origin){
  // WebKit can reuse a filter's old bounds when a safe inset arrives
  // late. Give each new geometry its own reference, even within a frame.
  const id='genie-dock-refraction-'+(++sequence);
  const {width,height}=bounds,src=texture(width,height);
  const svg=make('svg',{width:0,height:0,'aria-hidden':true,focusable:false});
  svg.style.cssText='position:absolute;pointer-events:none';
  const filter=make('filter',{id,x:0,y:0,width:1,height:1,filterUnits:'objectBoundingBox',
   primitiveUnits:'userSpaceOnUse','color-interpolation-filters':'sRGB'});
  const map=make('feImage',{...bounds,preserveAspectRatio:'none',result:'lens'});
  map.addEventListener('error',()=>{if(effect===svg){failed=true;reset()}},{once:true});
  map.setAttributeNS('http://www.w3.org/1999/xlink','href',src);
  const merge=make('feMerge');
  merge.append(make('feMergeNode',{in:'SourceGraphic'}),make('feMergeNode',{in:'glass'}));
  filter.append(map,
   make('feDisplacementMap',{...bounds,in:'SourceGraphic',in2:'lens',scale:height/2,
    xChannelSelector:'R',yChannelSelector:'G',result:'bent'}),
   make('feGaussianBlur',{...bounds,in:'bent',stdDeviation:.49,edgeMode:'duplicate',result:'soft'}),
   make('feComposite',{...bounds,in:'soft',in2:'lens',operator:'in',result:'glass'}),merge);
  // Translate a precomputed mask over the already refracted scene. Only
  // the offset changes per drag frame. Never capture or clone inbox pixels.
  const h=height-4,w=Math.min(width,Math.max(h,slot+4));
  const thumb=make('feImage',{x:bounds.x,y:bounds.y+2,width:w,height:h,
   preserveAspectRatio:'none',result:'thumb'});
  thumb.setAttributeNS('http://www.w3.org/1999/xlink','href',texture(w,h,true));
  const shift=make('feOffset',{...bounds,in:'thumb',dx:0,dy:0,result:'track'});
  // WebKit caches the filter graph. Inserting a primitive mid-gesture
  // can leave the lens invisible. Keep its geometry resident but neutral
  // at rest. Moving the image wholly outside the filter can blank the page.
  const lift=make('feDisplacementMap',{...bounds,in:'soft',in2:'track',scale:0,
   xChannelSelector:'R',yChannelSelector:'G',result:'lift'});
  merge.before(thumb,shift,lift,
   make('feComposite',{...bounds,in:'lift',in2:'track',operator:'in',result:'floating'}));
  merge.append(make('feMergeNode',{in:'floating'}));
  let moving=false;
  follow=center=>{
   if(center==null){
    if(moving){lift.setAttribute('scale',0);shift.setAttribute('dx',0);moving=false}
    return
   }
   shift.setAttribute('dx',Math.max(0,Math.min(width-w,center+origin-w/2)).toFixed(1));
   if(!moving){lift.setAttribute('scale',h*.52);moving=true}
  };
  svg.append(filter);document.body.append(svg);effect=svg;
  active=surface;surface.setAttribute('data-dock-optics','');
  surface.style.setProperty('--dock-optics','url(#'+id+')')
 }
 function sync(){
  if(!supported||failed||document.hidden||solid.matches||stage.dataset.liquid!=='liquid'||
     stage.matches('.webWide,[data-ime],[data-dock-ime],[data-line-surface],[data-wa-screen],[data-ringing]')||
     glass.matches('.thread,[data-picking]')||!by('chatInfo').hidden||!dock.offsetHeight)return reset();
  // Both sheets fill the same untransformed layout slot. On return from a
  // thread, the inbox's visual rect is still sliding in from one side.
  // Its size never changes again, so a ResizeObserver cannot fix a lens
  // rejected on that frame. Compute the final position from the slot.
  const surface=page.hidden?by('inbox'):page.querySelector(':scope > .pageList')&&page;
  if(!surface?.clientHeight||!surface.clientWidth)return reset();
  const slotBox=surface.offsetParent;
  if(!slotBox?.offsetWidth)return reset();
  const s=slotBox.getBoundingClientRect(),d=dock.getBoundingClientRect(),css=getComputedStyle(dock,'::before');
  const scale=s.width/slotBox.offsetWidth;
  const left=s.left+(surface.offsetLeft+slotBox.clientLeft)*scale;
  const top=s.top+(surface.offsetTop+slotBox.clientTop)*scale;
  const x=Math.round((d.left+parseFloat(css.left)-left)/scale);
  const y=Math.round((d.top+parseFloat(css.top)-top)/scale);
  const width=Math.round(parseFloat(css.width)/scale),height=Math.round(parseFloat(css.height)/scale);
  if(!(x>=0&&y>=0&&width>=height&&width<=1200&&height>=32&&height<=88&&
   x+width<=surface.clientWidth+1&&y+height<=surface.clientHeight+1))return reset();
  const tabs=dock.querySelector('.dockTabs'),slot=tabs.querySelector('button[aria-current=page]')?.offsetWidth;
  if(!slot)return reset();
  const origin=(tabs.getBoundingClientRect().left-left)/scale-x;
  const key=[x,y,width,height,slot,origin].join('/');
  if(active===surface&&geometry===key)return;
  reset();
  try{mount(surface,{x,y,width,height},slot,origin);geometry=key}
  catch{failed=true;reset()}
 }
 function status(){
  if(stage.dataset.liquid!=='liquid')return 'off';
  if(solid.matches)return 'contrast';
  if(!supported)return 'unsupported';
  if(failed)return 'failed';
  if(active)return getComputedStyle(active).filter.includes('url(')?'on':'failed';
  if(!page.hidden&&page.querySelector('.workForm,.pageList>.empty:only-child'))return 'covered';
  return dock.offsetHeight&&!glass.matches('.thread,[data-picking]')?'geometry':'covered'
 }
 return {sync,reset,status,move:center=>follow?.(center),get solid(){return solid.matches}}
}
