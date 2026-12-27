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
 let active=null,geometry='',atlas=null,effect=null,failed=false;
 let sequence=0;
 solid.addEventListener('change',schedule);
 function reset(){
  active?.removeAttribute('data-dock-optics');
  active?.style.removeProperty('--dock-optics');
  active=null;geometry='';effect?.remove();effect=null
 }
 // This tiny texture contains capsule geometry only. Its two channels are
 // lookup offsets along the normal. Near the rim the rate of change tends
 // to one, stretching the background. The centre has unit magnification.
 function texture(w,h){
  if(atlas?.w===w&&atlas.h===h)return atlas.url;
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
    const k=.46*255*distance/(r*r);
    data[i]=127.5-dx*k;
    data[i+1]=127.5-dy*k;
    data[i+3]=255*Math.min(1,(r-distance)*q)
   }
  }
  ctx.putImageData(pixels,0,0);
  const url=canvas.toDataURL();
  canvas.width=canvas.height=1;
  if(!url.startsWith('data:image/png'))throw Error('No lens texture');
  atlas={w,h,url};return url
 }
 function mount(surface,bounds){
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
  svg.append(filter);document.body.append(svg);effect=svg;
  active=surface;surface.setAttribute('data-dock-optics','');
  surface.style.setProperty('--dock-optics','url(#'+id+')')
 }
 function sync(){
  if(!supported||failed||document.hidden||solid.matches||stage.dataset.liquid!=='liquid'||
     stage.matches('.webWide,[data-ime],[data-dock-ime],[data-line-surface],[data-wa-screen],[data-ringing]')||
     glass.matches('.thread,[data-picking]')||!by('chatInfo').hidden||!dock.offsetHeight)return reset();
  // Use the sheet's origin on both axes. A filter anchored to the inner
  // scroller would drift by the height of the landscape header in WebKit.
  const surface=page.hidden?by('inbox'):page.querySelector(':scope > .pageList')&&page;
  if(!surface?.clientHeight||!surface.clientWidth)return reset();
  const s=surface.getBoundingClientRect(),d=dock.getBoundingClientRect(),css=getComputedStyle(dock,'::before');
  const scale=s.width/surface.offsetWidth;
  const x=Math.round((d.left+parseFloat(css.left)-s.left)/scale);
  const y=Math.round((d.top+parseFloat(css.top)-s.top)/scale);
  const width=Math.round(parseFloat(css.width)/scale),height=Math.round(parseFloat(css.height)/scale);
  if(!(x>=0&&y>=0&&width>=height&&width<=1200&&height>=32&&height<=88&&
   x+width<=surface.clientWidth+1&&y+height<=surface.clientHeight+1))return reset();
  const key=[x,y,width,height].join('/');
  if(active===surface&&geometry===key)return;
  reset();
  try{mount(surface,{x,y,width,height});geometry=key}
  catch{failed=true;reset()}
 }
 return {sync,reset}
}
