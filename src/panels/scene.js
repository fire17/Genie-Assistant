// Platform-neutral display records. Read layout only on a data/layout change.
// A client receives logical geometry, never screen captures.
function geniePanels(host){
 // The clock face and the rest of its button have different destinations.
 // Preserve the clicked descendant for the shared delegated handler.
 const alarmTime='#opalFace[data-kind="alarm"] .opPrimary > .opValue';
 // Nested targets such as a video play button get their own native hit box.
 // A long press on them still belongs to the enclosing message.
 const portraitTap='#chatRows .contact .face,#who .face';
 const canHold=e=>!!e.closest('#chatRows .contact[data-contact],#history .post .bubble')||e.matches('#history .post');
 const glyphSupport=new Map();
 // One small composer painting, independent of the text and the transcript.
 // Hold display primitives only. The draft stays in its real native editor.
 let trayCache=null,publishedLayout;
 const emoji=/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
 const clusters=host.glyphs&&typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
 // Probe only new emoji clusters, together in one call. Keep the affected
 // list in the shared renderer when Android would show boxes or split a ZWJ.
 function canPaintText(paint){
  if(!host.glyphs)return true;
  const pending=new Set();
  for(const {k,value} of paint){
   if(k!=='text'||!emoji.test(value))continue;
   if(!clusters)return false;
   for(const {segment} of clusters.segment(value)){
    if(!emoji.test(segment))continue;
    if(glyphSupport.get(segment)===false||segment.length>64)return false;
    if(!glyphSupport.has(segment))pending.add(segment);
    if(pending.size>128)return false
   }
  }
  if(!pending.size)return true;
  const query=[...pending],bits=host.glyphs(query);
  if(!bits||bits.length!==query.length)return false;
  if(glyphSupport.size+query.length>512)glyphSupport.clear();
  query.forEach((key,i)=>glyphSupport.set(key,bits[i]==='1'));
  return !bits.includes('0')
 }
 const ids=new WeakMap(),images=new Map(),edits=new WeakMap(),painted=new Map();
 // IDs in a delta refer only to the preceding accepted scene. Hold at
 // most one measured list (history or inbox), and discard it as soon as it changes.
 let previous=new Map(),listCache=null;
 let reference=false,targets=new Map(),seq=0,version=0,raf=0,disabled=false,settling=0;
 const id=el=>{if(!ids.has(el))ids.set(el,++seq);return ids.get(el)};
 const round=n=>Math.round(n*100)/100;
 const px=x=>parseFloat(x)||0;
 const style=e=>getComputedStyle(e);
 const rgb=color=>{
  const [r,g,b,a=1]=color.match(/[\d.]+/g)?.map(Number)||[];
  return (Math.round(255*a)<<24)|(r<<16)|(g<<8)|b
 };
 function schedule(){
  if(!disabled&&!document.hidden&&!raf)raf=requestAnimationFrame(()=>{raf=0;try{publish()}catch(e){fallback()}})
 }
 function expose(next){
  for(const e of painted.keys())if(!next.has(e)){e.removeAttribute('data-platform-paint');painted.delete(e)}
  for(const [e,v] of next)if(painted.get(e)!==v){if(!reference)e.setAttribute('data-platform-paint',v);painted.set(e,v)}
 }
 function fallback(){
  disabled=true;expose(new Map());targets.clear();previous.clear();listCache=null;host.clear()
 }
 // Return ownership in the same mutation turn that starts navigation.
 // Waiting for rAF can leave the previous native list above a moving page.
 function release(){
  expose(new Map());targets.clear();listCache=null;
  if(!previous.size)return;
  const raw=JSON.stringify({rev:version+1,base:version,layers:[]});
  if(host.show(raw)===false){fallback();return}
  previous.clear();version++
 }
 // Rasterise individual bundled SVG icons once. Never transmit a screenshot,
 // an attachment, an account ID or the contents of a hidden field.
 function icon(e,c){
  const svg=e.cloneNode(true),view=e.viewBox.baseVal;
  for(const prop of ['color','fill','stroke','stroke-width','stroke-linecap','stroke-linejoin'])
   svg.style.setProperty(prop,c.getPropertyValue(prop));
  svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
  const w=Math.max(1,Math.min(192,Math.round((view.width||24)*3)));
  const h=Math.max(1,Math.min(192,Math.round((view.height||24)*3)));
  svg.setAttribute('width',w);svg.setAttribute('height',h);
  const raw=new XMLSerializer().serializeToString(svg);
  return asset(raw,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(raw),w,h)
 }
 function asset(key,src,w=144,h=144){
  if(images.has(key))return images.get(key);
  if(images.size>=160)throw Error('Icon capacity');
  const index='i'+images.size,img=new Image();
  images.set(key,null);
  img.onload=()=>{
   try{
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    canvas.getContext('2d').drawImage(img,0,0,w,h);
    host.asset(index,canvas.toDataURL().split(',')[1]);images.set(key,index);schedule()
   }catch{fallback()}
  };
  img.onerror=fallback;img.src=src;return null
 }
 const photoIds=new Map(Object.entries(photos).map(([key,data])=>[data,key]));
 // Only local, size-limited previews may enter the list painter. Keep the
 // original media and playback controls in the shared viewer. A scene holds
 // opaque image IDs, never the base64 strings or contact identifiers.
 const avatars=new Map(),previews=new Map();
 function thumbnail(e,src){
  if(!glass.hasAttribute('data-wa'))return null;
  const avatar=e.matches('.face img');
  if(!avatar&&!e.matches('.waPreview img.waThumb'))return null;
  if(src.length>(avatar?174800:349560)||!/^data:image\/(jpeg|png|webp);base64,/.test(src))return null;
  const cache=avatar?avatars:previews;
  if(cache.has(src))return cache.get(src);
  const key=(avatar?'a':'p')+(++seq);
  host.asset(key,src.slice(src.indexOf(',')+1));
  if(cache.size>=(avatar?96:16))cache.delete(cache.keys().next().value);
  cache.set(src,key);return key
 }
 function image(e,c){
  if(e instanceof SVGElement)return icon(e,c);
  const src=e.src;
  if(photoIds.has(src))return photoIds.get(src);
  if(src.startsWith('data:image/svg+xml'))return asset(src,src);
  return thumbnail(e,src)
 }
 // Preserve line breaks and the visible width used by ellipsized labels.
 function runs(n,c,append){
  if(!n.textContent.trim())return;
  const r=new Range();r.selectNodeContents(n);
  const boxes=Array.from(r.getClientRects()).filter(x=>x.width>.1);
  if(!boxes.length)return;
  const box=r.getBoundingClientRect(),value=n.textContent;
  if(box.height<=boxes[0].height*1.5){append(value,box);return}
  let start=0;
  while(start<value.length){
   if(value[start]==='\n'){start++;continue}
   r.setStart(n,start);r.setEnd(n,start+1);
   const y=r.getBoundingClientRect().y;
   let lo=start+1,hi=value.indexOf('\n',start);if(hi<0)hi=value.length;
   while(lo<hi){
    const m=Math.ceil((lo+hi)/2);r.setStart(n,m-1);r.setEnd(n,m);
    if(Math.abs(r.getBoundingClientRect().y-y)<1)lo=m;else hi=m-1
   }
   r.setStart(n,start);r.setEnd(n,lo);append(value.slice(start,lo),r.getBoundingClientRect());start=lo
  }
 }
 function fill(c){
  const raw=c.backgroundImage.match(/^linear-gradient\(([\d.]+)deg, (.+)\)$/);
  if(!raw)return null;
  const colors=[],stops=[];
  for(const stop of raw[2].matchAll(/(rgba?\([^)]+\))(?: ([\d.]+)%)?/g)){colors.push(rgb(stop[1]));stops.push(stop[2]?Number(stop[2])*.01:null)}
  if(colors.length<2)return null;
  return [+raw[1],colors,stops.map((v,i)=>v??i/(colors.length-1))]
 }
 function publish(){
  // Android owns the moving layers. Publish changed data once the exact
  // final viewport arrives, while navigation can still release immediately.
  if(stage.imeSliding&&glass.classList.contains('thread'))return;
  const next=new Map(),nodes=new Map(),layers=[],scale=stage.deviceLayout?.landscape?1/stage.deviceLayout.ratio:390/innerWidth;
  const layoutWidth=stage.deviceLayout?.landscape?innerWidth*scale:390;
  let measured=null;
  const frame=el=>el.getBoundingClientRect();
  const bind=e=>{nodes.set(id(e),e);return id(e)};
  const visible=e=>e&&e.isConnected&&!e.closest('[hidden],[inert]')&&e.getClientRects().length&&style(e).visibility==='visible';
  function layer(root,kind,full=false,scroll=false,omit=''){
   if(!visible(root))return;
   // Labels are part of the moving glass. Leave them on the same surface
   // as their icons throughout a slide. Native hit targets still own input.
   const tray=kind==='tray';
   const controls=kind==='header'||kind==='dock'||kind==='compose';
   const r=frame(root),s=scroll?root.scrollTop:0;
   if(!r.width||!r.height)return;
   const bounds=[r.x*scale,r.y*scale,r.width*scale,r.height*scale].map(round);
   const box=b=>[(b.x-r.x)*scale,(b.y-r.y)*scale+s,b.width*scale,b.height*scale].map(round);
   const layer={id:bind(root),kind,b:bounds,content:scroll?Math.max(root.scrollHeight,bounds[3]):0,
    top:round(s),paint:[],taps:[],edit:[],dials:[]};
   // The floating compose icon stays with its background and shadow. Android
   // excludes this rounded footprint from the overlying list, retaining taps.
   if(kind==='compose')layer.radius=px(style(root).borderTopLeftRadius);
   // Mixed-source Send stays on the raw gesture surface for long press.
   // Its hit area travels with the editor during keyboard animations.
   if(kind==='draft'&&glass.hasAttribute('data-feed-route')){
    const send=by('send');
    if(!send.disabled&&visible(send))layer.sendHit=box(frame(send))
   }
   let trayKey;
   if(tray){
    const draft=by('draft'),send=by('send'),rec=by('record');
    trayKey=[bounds[2],bounds[3],stage.dir,innerWidth,layoutWidth,!!stage.deviceLayout?.landscape,!!draft.value,draft.placeholder,
     glass.dataset.feedRoute??'none',send.hidden,send.disabled,rec.hidden,rec.disabled,draft.readOnly,
     ...['camera','photo','happy','record'].map(id=>{const e=by(id);return Number(e.hidden)+2*Number(e.disabled)+4*Number(e.hasAttribute('data-blocked'))}),by('happy').dataset.i].join('|');
    if(trayCache?.key===trayKey){
     layer.paint=trayCache.paint;layers.push(layer);next.set(root,'all');return
    }
   }
   // Typing and selection updates usually leave the scroll surface intact.
   // Do not force style/range measurement for every message on each key.
   // List items use coordinates relative to their own scroll surface.
   // An IME frame changes the viewport, not the size of the rows.
   const key=kind==='history'||kind==='contacts'?JSON.stringify([kind,layer.id,bounds[2],layer.content,stage.dir,innerWidth,layoutWidth,!!stage.deviceLayout?.landscape]):null;
   // A native list hides the DOM outline. Hand the list back for keyboard
   // focus, keeping its geometry only until a real mutation or resize.
   const focused=document.activeElement;
   // Programmatic focus after a cancelled press can match :focus-visible.
   // Match the same keyboard navigation policy as the shared UI.
   if(key&&stage.hasAttribute('data-key-nav')&&root.contains(focused)&&focused.matches(':focus-visible:not(input,textarea)')){
    if(key===listCache?.key)measured=listCache;
    return
   }
   if(key&&key===listCache?.key){
    measured=listCache;
    if(measured.shared)return;
    for(const [k,el] of measured.targets)nodes.set(k,el);
    const spec=measured.layer;
    const unchanged=layer.top===spec.top&&bounds.every((v,i)=>v===spec.b[i]);
    layers.push(unchanged?spec:{...spec,b:bounds,top:layer.top});
    next.set(root,'all');return
   }
   // A structural refusal stays valid for exactly the same lifetime as the
   // drawing cache. Do not walk thousands of rows again on each key or IME
   // frame. Pending icon decodes, unlike structural limits, remain retryable.
   const sharedList=()=>{if(key)measured={key,shared:true}};
   const layerBudget=1400;
   if(key&&root.childElementCount>layerBudget)return sharedList();
   // Deep text history will exceed the native layer budget even before
   // decoration. Count only ordinary row elements, without measuring a
   // single glyph. Recheck after the list shrinks or its contents change.
   if(kind==='history'&&root.childElementCount>layerBudget/6&&
      root.querySelectorAll('.post,.bubble,.caption,.stamp,time,.waReceipt').length>layerBudget)return sharedList();
   if(full&&root.querySelector('.waFading'))return sharedList();
   if(full&&(root.querySelectorAll('.face img').length>96||root.querySelectorAll('.waPreview img.waThumb').length>24))return sharedList();
   let ready=true,steps=0;
   const add=(k,b,other)=>layer.paint.push({k,b,...other});
   function visit(e,opacity=1){
    // Pending rows are visible but cannot be selected, swiped or acted on.
    if(steps>layerBudget||e.hidden||e.inert&&!(kind==='history'&&e.matches('.post[data-outgoing-state]'))||omit&&e.matches(omit))return;
    const c=style(e);
    if(c.display==='none'||c.visibility!=='visible')return;
    const rect=frame(e),b=box(rect);
    if(e!==root)opacity*=Number(c.opacity);
    if(opacity<.01||++steps>layerBudget){if(steps>layerBudget)ready=false;return}
    const alpha=v=>{const x=rgb(v);return (Math.round((x>>>24)*opacity)<<24)|(x&0xffffff)};
    const face={size:px(c.fontSize),weight:+c.fontWeight||400,color:alpha(c.color),rtl:c.direction==='rtl',spacing:px(c.letterSpacing)};
    if(e.matches('input,textarea')){
     if(tray){
      if(e.id==='draft'&&!e.value&&e.placeholder){
       const left=px(c.paddingLeft),right=px(c.paddingRight),hint=getComputedStyle(e,'::placeholder');
       add('text',[b[0]+left,b[1],b[2]-left-right,b[3]],{...face,composer:true,value:e.placeholder,
        color:rgb(hint.color),rtl:c.textAlign==='right',ellipsis:true})
      }
      return
     }
     if(e.matches('input:not([type]),input:is([type=text],[type=search],[type=tel],[type=number]),textarea')&&!e.disabled&&!e.readOnly&&rect.width){
      const state=edits.get(e)||{v:0};
      layer.edit.push({id:bind(e),b,...face,hint:e.placeholder,search:e.id==='searchBox'||undefined,value:e.value,name:e.getAttribute('aria-label')||e.placeholder,
       composer:e.id==='draft'||undefined,lineHeight:e.id==='draft'?px(c.lineHeight):undefined,
       uiRtl:e.id==='searchBox'||e.id==='draft'?stage.dir==='rtl':undefined,
       hintColor:0,v:state.v,max:e.maxLength,number:e.type==='number',lines:e.tagName==='TEXTAREA',
       start:e.selectionStart,end:e.selectionEnd,focus:e===document.activeElement,
       pad:[c.paddingLeft,c.paddingTop,c.paddingRight,c.paddingBottom].map(px)})
     }
     return
    }
    if(e.classList.contains('awWheel')&&e.setNativeValue){
     const digit=style(e.querySelector('.awCenter')||e.firstElementChild);
     layer.dials.push({id:bind(e),b,label:e.getAttribute('aria-label'),size:px(digit.fontSize),weight:+digit.fontWeight,
      color:rgb(digit.color),spacing:px(digit.letterSpacing),v:edits.get(e)?.v||0,count:+e.getAttribute('aria-valuemax')+1,value:+e.getAttribute('aria-valuenow')});
     return
    }
    if(e instanceof SVGElement||e.tagName==='IMG'){
     if(!full)return;
     const src=image(e,c);if(!src){ready=false;return}
     const rad=e.closest('.face')?b[2]/2:e.closest('.picture')?16:e.matches('.waThumb')?px(style(e.closest('.waPreview')).borderTopLeftRadius):0;
     add('image',b,{src,rad,opacity,flip:c.transform.startsWith('matrix(-1'),contain:c.objectFit==='contain'||undefined});return
    }
    if(full&&rect.width>0){
     const color=alpha(c.backgroundColor),gradient=fill(c);
     const stroke=c.boxShadow.match(/rgba?\([^)]+\)(?=[^,]*?inset)/)?.[0];
     const radius=x=>x.includes('%')?Math.min(b[2],b[3])/2:px(x);
     const radii=[c.borderTopLeftRadius,c.borderTopRightRadius,c.borderBottomRightRadius,c.borderBottomLeftRadius].map(radius);
     if(color||gradient||stroke){
      const inset=stroke&&(tray||kind==='history'&&e.matches('.bubble'));
      add('box',b,{color,gradient,radii,stroke:stroke?alpha(stroke):0,inset:inset||undefined})
     }
     // The quote rail is a logical CSS border, independent of the reply's
     // own text direction. Use the resolved side, including on mixed rows.
     if(kind==='history'&&e.matches('.waQuote,.bubble > .snippet')){
      const left=px(c.borderLeftWidth),w=left||px(c.borderRightWidth);
      if(w){
       const x=left?b[0]:round(b[0]+b[2]-w);
       add('box',[x,b[1],w,b[3]],{color:alpha(left?c.borderLeftColor:c.borderRightColor),
        rail:left?radii[0]:-radii[1],radii:[w/2,w/2,w/2,w/2]})
      }
     }
     if(e.matches('.contact:not(:last-child)')){
      const d=getComputedStyle(e,'::after');
      add('box',[b[0]+px(d.left),b[1]+b[3]-1,b[2]-px(d.left)-px(d.right),1],{color:alpha(d.backgroundColor),gradient:fill(d)})
     }
    }
    if(e.matches(alarmTime)&&b[2]&&b[3]){
     // Match the height of the primary row while keeping the separate
     // top grip and the label's list action outside the digit target.
     const row=box(frame(e.parentElement)),top=Math.max(22,row[1]);
     layer.taps.push({id:bind(e),b:[b[0],top,b[2],Math.max(b[3],row[1]+row[3]-top)],label:'עריכת השעון '+e.textContent})
    }
    const portrait=e.matches(portraitTap);
    const interactive=(portrait||e.matches('button,a[href],[role=button],.bubble,[role=switch]'))&&
      !e.disabled&&c.pointerEvents!=='none'&&b[2]&&b[3];
    if(interactive&&!tray&&!(kind==='history'&&e.closest('.post[inert]'))){
     const bubble=kind==='history'&&canHold(e)&&window.chatSelection?.canSwipe(e)?e.closest('.bubble'):null;
     // Put a hold/swipe-only target behind the original controls. A tap
     // in the gutter must never activate a media or download button.
     let hit=b;
     if(kind==='history'&&e.matches('.bubble')&&bubble&&!e.closest('[data-album]')){
      // The reaction hangs below the fill but travels with it during a swipe.
      if(e.lastElementChild?.classList.contains('waReactions')){
       const badge=box(frame(e.lastElementChild));
       hit=[...b];hit[3]=Math.max(b[3],badge[1]+badge[3]-b[1])
      }
      layer.taps.push({id:bind(e.closest('.post')),b:[0,b[1],bounds[2],hit[3]],hold:true,bubble:bind(bubble)})
     }
     layer.taps.push({id:bind(e),b:hit,hold:canHold(e)||undefined,bubble:bubble?bind(bubble):undefined,
      label:portrait?(stage.dir==='ltr'?'Profile photo':'תמונת פרופיל'):(e.getAttribute('aria-label')||e.innerText||e.title||'').slice(0,220),
      checked:e.getAttribute('aria-pressed')||e.getAttribute('aria-checked')})
    }
    for(const n of e.childNodes){
     if(n.nodeType===1)visit(n,opacity);
     if(!controls&&n.nodeType===3)runs(n,c,(value,range)=>{
      const b=box(range);
      let ellipsis=false;
      if(c.textOverflow==='ellipsis'&&range.width>rect.width+.5){
       b[0]=box(rect)[0];b[2]=round(rect.width*scale);ellipsis=true
      }
      if(c.whiteSpace==='normal'||c.whiteSpace==='nowrap')value=value.replace(/\s+/g,' ').trim();
      if(value)add('text',b,{...face,value,ellipsis,composer:kind==='history'&&!!e.closest('.caption')||undefined})
     })
    }
    if(full&&e.matches('.callEvent')){
     const rtl=c.direction==='rtl',cx=rtl?b[0]+16:b[0]+b[2]-16;
     add('chevron',[cx-2,b[1]+b[3]/2-4,4,8],{color:rgb(getComputedStyle(e,'::after').borderLeftColor),rtl});
     const t=box(frame(e.querySelector('time')));
     add('box',[rtl?t[0]+t[2]-1:t[0],t[1],1,t[3]],{color:0x44e8efff})
    }
    if(full&&e.matches('.face.online')){
     const d=getComputedStyle(e,'::before'),w=px(d.width)+4;
     add('dot',[b[0]+px(d.left),b[1]+b[3]-w-px(d.bottom),w,w],{color:rgb(d.backgroundColor),stroke:rgb(d.borderColor)})
    }
   }
   visit(root);
   if(steps>layerBudget)return sharedList();
   if(!ready)return;
   if((kind==='history'||kind==='contacts')&&!canPaintText(layer.paint)){
    nodes.delete(layer.id);
    for(const tap of layer.taps)nodes.delete(tap.id);
    return sharedList()
   }
   if(full&&scroll&&layer.paint.length===0)return;
   if(tray)trayCache={key:trayKey,paint:layer.paint};
   // scrollHeight is padded to the viewport. Short threads must not
   // scroll an empty area when the keyboard starts to cover the screen.
   if(kind==='history'){
    layer.natural=layer.content;
    if(root.scrollHeight<=root.clientHeight){
     let last=root.lastElementChild;
     while(last&&(!last.getClientRects().length||style(last).position==='absolute'))last=last.previousElementSibling;
     layer.natural=last?round((frame(last).bottom-r.top)*scale+s+px(style(last).marginBottom)+px(style(root).paddingBottom)):0
    }
   }
   if(key&&!layer.edit.length&&!layer.dials.length)measured={key,layer,targets:layer.taps.map(t=>[t.id,nodes.get(t.id)])};
   layers.push(layer);next.set(root,controls?'controls':full?'all':'ink');
  }
  const hidden=id=>!by(id)||by(id).hidden;
  const q=s=>document.querySelector(s);
  // CSS transitions can start a frame later on a busy renderer. Never
  // transfer coordinates from a sheet that is still sliding in.
  let moving=false,nativeHistory=false;
  if(stage.classList.contains('in-chat')&&glass.dataset.page==='chat'){
   const sheet=by(glass.classList.contains('thread')?'room':'inbox');
   // The content can reach final bounds before the background clip opens.
   // Android text must never float over the launcher during that interval.
   const sliding=a=>['clip-path','transform','opacity'].includes(a.transitionProperty)&&(a.pending||a.playState==='running'||a.playState==='paused');
   moving=glass.getAnimations().some(sliding)||sheet.getAnimations().some(sliding)||
    Math.abs(frame(sheet).left-frame(glass).left)>.45||Number(style(sheet).opacity)<.995;
   if(moving)setTimeout(schedule,48)
  }
  const statusVisible=!hidden('phoneToast')||!hidden('notice');
  const gated=document.body.hasAttribute('data-web-modal')||!!glass.querySelector('.rtShade')||document.body.hasAttribute('data-lab')||glass.hasAttribute('data-reordering')||stage.hasAttribute('data-wa-screen')||moving||floatLayer.hasAttribute('data-arriving')||floatLayer.hasAttribute('data-motion')||floatLayer.hasAttribute('data-leaving')||document.hidden||stage.hasAttribute('data-setup')||!hidden('clockAlert')||
   !hidden('menu')||!hidden('picture')||!hidden('pickBar')||!hidden('localHideUndo')||!hidden('waUpload')||!hidden('chatActions')||!hidden('emojis')||!hidden('chatInfo')||!hidden('agentPanel')||!hidden('gcLayer');
  if(!gated&&performance.now()>=settling){
   if(statusVisible){
    // A delivery notice needs the browser history beneath it. Keep the
    // existing native editor and Send target if the bar is unobstructed.
    if(painted.has(by('draft'))&&hidden('floatLayer')&&hidden('voiceNote')){
     const bar=frame(by('sendForm'));
     if(['phoneToast','notice'].every(id=>hidden(id)||frame(by(id)).bottom<=bar.top||frame(by(id)).top>=bar.bottom)){
      layer(by('draft'),'draft');
      if(!glass.hasAttribute('data-feed-route'))layer(by('send'),'send')
     }
    }
   }else if(!hidden('floatLayer')&&!floatLayer.hasAttribute('data-motion')){
    // Preserve the animated opal material, shaded grips and privileged controls.
    if(widgetKind!=='settings'&&hidden('floatPill')){
     if(floatLayer.hasAttribute('data-compact')){
      const face=by('opalFace');
      // The compositor may report its final transform on the next vsync.
      // Never bind stationary controls to an intermediate slide position.
      if(style(face).transform!=='none')schedule();
      else layer(face,'card',false,false,'.upGrip')
     }else{
      layer(by('opalHeading'),'heading');
      const skip='.awOthers,.plBody,.wxSlider,.awEditScroll,.plScroll';
      layer(by('utilityHost'),'widget',false,false,skip);
      for(const el of by('utilityHost').querySelectorAll(skip)){
       if(el.matches('.awOthers,.plBody')&&!el.querySelector('input,textarea,select,.awWheel')&&el.scrollHeight>el.clientHeight+2)
        layer(el,'rows',true,true);
       else layer(el,'controls')
      }
      layer(by('quickRequest'),'request',false,false,'#quickVoice')
     }
    }
   }else if(stage.classList.contains('in-chat')&&glass.dataset.page==='chat'){
    if(glass.classList.contains('thread')){
     // Native snapshots cannot animate the live dots. Hand the entire
     // subtitle and its touch targets back to the WebView until idle.
     if(!q('#who small[data-activity]'))layer(q('#room .roomHead'),'header');
     const history=by('history');
     // Keep linked message text on the same surface as the system-font inbox.
     const sharedText=host.rawInbox&&(active?.wa||active?.feed);
     nativeHistory=!sharedText&&hidden('recentShot')&&history.querySelectorAll('.waPreview .waThumb').length<=16&&
      !history.querySelector('.post[data-outgoing-media],.sendPop,audio,canvas,.mediaAlbum,.waShared,.post[data-feed=telegram] .waVisual,.post[data-feed=telegram] .waDoc,.waFormatted,.waPoll,.waDocText,.waMedia,.notePlayer,.voiceBubble,[data-jump],[data-quote-focus]');
     if(nativeHistory)layer(history,'history',true,true);
     if(!hidden('waScrollDate'))layer(by('waScrollDate'),'dateChip',true);
     // Native history renders above the WebView. Give the latest button
     // the same overlay and keyboard movement as the reply return target.
     if(!hidden('waQuoteBack')&&!by('waQuoteBack').closest('.waHistoryControls'))layer(by('waQuoteBack'),'returnJump',true);
     else if(!hidden('jumpLatest'))layer(by('jumpLatest'),'returnJump',true);
     if(hidden('voiceNote')){
      // Paint only. Transparent form targets still own raw pointer streams
      // including press / hold / drag on Record. No cloned field or action.
      if(host.tray&&hidden('recentShot')&&hidden('quoteBox')&&hidden('dictationBar')&&
         !by('room').hasAttribute('data-recording')&&!by('composeArea').hasAttribute('data-morph'))
       layer(by('sendForm'),'tray',true);
      layer(by('draft'),'draft');
      // A native tap proxy cannot distinguish a release after a hold.
      // Keep mixed-source Send on the original raw gesture surface.
      if(!glass.hasAttribute('data-feed-route'))layer(by('send'),'send');
      layer(by('happy'),'emoji')
     }
    }else{
     // A native proxy calls el.click(). Keep the selector's raw swipe
     // and trusted gestures (e.g. starting microphone capture) in WebView.
     layer(q('#inbox .titlebar'),'header',false,false,'.kindSlot,[data-web-gesture]');
     layer(by('searchBox'),'search');
     // The native list scrolls vertically. Keep the whole surface in the
     // browser for a horizontal rail, editable lists or rich-text ellipsis.
     const rail=q('#inbox .filters');
     const interactiveRail=rail.clientWidth&&(rail.scrollWidth>rail.clientWidth||rail.querySelector('.customFilter'));
     // A native long-click callback has already consumed the finger when
     // the hold becomes a drag. Keep contact gestures on the same surface
     // as their drag preview. Legacy hosts can still use native row taps.
     const shared=host.rawInbox&&mode!=='new'||by('contacts').querySelector('.waFormatted,.stackHeader,.summary[data-activity]');
     if(!interactiveRail&&!shared&&hidden('quickChatAction')&&hidden('quickChatUndo'))layer(by('contacts'),'contacts',true,true);
     if(hidden('quickChatAction'))layer(by('compose'),'compose');
     layer(q('#appDock .dockTabs'),'dock')
    }
   }
  }
  // Keep the previous renderer for the entire thread until all of the
  // local artwork is decoded. Do not expose half of a conversation.
  if(layers.some(l=>l.kind==='draft')&&!layers.some(l=>l.kind==='history')&&
     nativeHistory&&
     by('history').querySelector('img[src^="data:"]')&&[...images.values()].some(x=>x===null)){
    layers.length=0;nodes.clear();next.clear()
  }
  listCache=measured;
  if(!layers.length&&!previous.size)return;
  // Reused layers cost one numeric ID. Still transmit order/removals and
  // enforce the original budget on the complete, reconstructed scene.
  const records=new Map(),order=previous.keys(),parts=[];
  const layoutKey=[innerWidth,devicePixelRatio,layoutWidth,!!stage.deviceLayout?.landscape].join('/');
  let changed=layers.length!==previous.size||layoutKey!==publishedLayout,length=0;
  for(const layer of layers){
   const prior=previous.get(layer.id);
   // Only a scroll surface measured by this renderer can reuse display
   // records. Older platform clients still receive complete layers.
   const old=prior?.layer;
   const resize=host.bounds&&old&&old.paint===layer.paint&&old.taps===layer.taps&&
    old.content===layer.content&&old.content>0;
   const sameFrame=resize&&old.top===layer.top&&old.b.every((v,i)=>v===layer.b[i]);
   const wire=resize?prior.wire:(old===layer?prior.wire:JSON.stringify(layer));
   const same=resize?sameFrame:!!prior&&!prior.resized&&wire===prior.wire;
   if(layer.id!==order.next().value||!same)changed=true;
   parts.push(same?String(layer.id):resize?JSON.stringify({boundsOf:layer.id,b:layer.b,top:layer.top}):wire);
   length+=wire.length+1;
   records.set(layer.id,{layer,wire,resized:!!(resize&&(!same||prior.resized))})
  }
  if(!changed)return;
  // innerWidth is rounded to CSS pixels by WebView. Carry the scale it
  // actually paints at so the bottom of the screen doesn't jump on handoff.
  const raw='{"rev":'+(version+1)+',"base":'+(previous.size?version:0)+',"cssWidthPx":'+(innerWidth*devicePixelRatio)+',"layoutWidth":'+layoutWidth+',"landscape":'+!!stage.deviceLayout?.landscape+',"layers":['+parts.join(',')+']}';
  expose(next);
  if(length>767940||host.show(raw)===false){fallback();return}
  version++;previous=records;targets=nodes;publishedLayout=layoutKey
 }
 function input(key,value,rev,start,end,commit=false){
  const e=targets.get(key);
  if(!e?.isConnected||!e.matches('textarea,input')||e.disabled||e.readOnly)return;
  const before=edits.get(e)?.v||0;
  if(rev<before)return;
  // A native text change advances the revision. Selection-only callbacks
  // can still carry the old string after Send or a draft switch.
  if(e.id==='draft'&&rev===before&&value!==e.value)return;
  edits.set(e,{v:rev});
  if(value!==e.value){
   e.value=e.maxLength>0?value.slice(0,e.maxLength):value;
   if(e.selectionStart!=null)e.setSelectionRange(start,end);
   e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}))
  }else if(e.selectionStart!=null)e.setSelectionRange(start,end);
  if(commit)e.form?.requestSubmit();
  schedule()
 }
 function action(key,type,value,rev=0){
  const el=targets.get(key);
  if(!el?.isConnected||el.closest('[inert],[hidden]')||el.disabled)return;
  if(type==='scroll'){
   if(Math.abs(el.scrollTop-value)>1)el.scrollTop=value;
   return
  }
  if(type==='dial'&&el.setNativeValue){
   if(rev<(edits.get(el)?.v||0))return;
   edits.set(el,{v:rev});el.setNativeValue(value)
  }
  else if(type==='chatSwipe'&&canHold(el))window.chatSelection?.revealChat(el,value);
  else if(type==='quote'&&canHold(el))window.chatSelection?.swipe(el);
  // Android consumes the release. It does not send a fresh DOM pointerdown
  // that would reset the browser's context-menu deduplication on the next hold.
  else if(type==='hold'&&canHold(el)&&!el.closest('button:disabled'))window.chatSelection?.nativeHold(el);
  else if(type==='tap'&&el.matches('button,a[href],[role=button],.bubble,[role=switch],'+alarmTime+','+portraitTap)&&!el.closest('button:disabled'))el.click();
  else if(type==='blur')el.dispatchEvent(new Event('change',{bubbles:true}));
  schedule()
 }
 let timer;
 function settle(time){
  try{release()}catch{fallback();return}
  settling=performance.now()+time;clearTimeout(timer);
  timer=setTimeout(schedule,time+18);schedule()
 }
 // Only one scroll surface can own the measured list. Switching pages
 // already releases it. Background sync in the other list must not force
 // a fresh layout and serialization of every row in the visible one.
 const measuredHistory=by('history'),contacts=by('contacts');
 const inactiveList=()=>glass.classList.contains('thread')?contacts:measuredHistory;
 const observer=new MutationObserver(records=>{
  // An unlink may change the page and the session marker in the same turn.
  // Purge before any navigation branch can return early.
  if(!glass.hasAttribute('data-wa')&&records.some(m=>m.target===glass&&m.attributeName==='data-wa'&&m.oldValue!==null)){
   avatars.clear();previews.clear();glyphSupport.clear();settle(0);
   host.asset('purge','');return
  }
  let dirty=false;
  const inactive=inactiveList();
  for(const m of records){
   if(m.attributeName==='data-platform-paint'||inactive?.contains(m.target))continue;
   if(m.type==='attributes'&&m.target.getAttribute(m.attributeName)===m.oldValue)continue;
   // Focus and the keyboard only move the viewport. A true list change
   // still invalidates this cache below, including text and media loads.
   if(m.target===glass&&m.attributeName==='class'&&
      (m.oldValue||'').split(/\s+/).filter(x=>x!=='typing').join(' ')===
      [...glass.classList].filter(x=>x!=='typing').join(' ')){schedule();continue}
   if(m.target===glass||m.target===by('room')||m.target===by('inbox')||
    contacts?.contains(m.target)||measuredHistory?.contains(m.target))listCache=null;
   if(m.target===stage){
    if(m.attributeName==='data-ime'||m.attributeName==='data-key-nav'){schedule();continue}
    if(!['class','data-setup','data-wa-screen','dir','data-compact'].includes(m.attributeName))continue;
    listCache=null;
    if(m.attributeName==='class'&&m.oldValue?.includes('in-chat')!==stage.classList.contains('in-chat')){settle(365);return}
   }
   if(m.target===glass&&m.attributeName==='class'&&m.oldValue?.split(/\s+/).includes('thread')!==glass.classList.contains('thread')){settle(250);return}
   if((m.target===document.body&&(m.attributeName==='data-lab'||m.attributeName==='data-web-modal'))||
      (m.target===glass&&(m.attributeName==='data-page'||m.attributeName==='data-reordering'))||
      (m.target===stage&&m.attributeName==='data-wa-screen')||
      (m.attributeName==='hidden'&&!m.target.hidden&&m.target.matches('#pickBar,#localHideUndo,#picture,#chatActions,#emojis,#waUpload'))){settle(0);return}
   if(m.target===by('opalFace')&&m.attributeName==='style'||m.target.closest?.('.awDigit'))continue;
   dirty=true
  }
  if(dirty)schedule()
 });
 observer.observe(stage,{attributes:true,attributeOldValue:true});
 observer.observe(document.body,{attributes:true,attributeOldValue:true,attributeFilter:['data-lab','data-web-modal']});
 for(const el of [glass,floatLayer,by('clockAlert'),by('phoneToast'),by('gcLayer')]){
  if(el)observer.observe(el,{attributes:true,childList:true,characterData:true,subtree:true,attributeOldValue:true,
   attributeFilter:['class','dir','hidden','disabled','aria-pressed','aria-checked','data-compact','data-motion','data-arriving','data-leaving','data-expanded','data-page','data-reordering','data-jump','data-quote-focus','data-write','data-recording','inert','placeholder','aria-valuenow','src','data-wa','data-feed-route','data-activity']})
 }
 function remeasure(){trayCache=null;listCache=null;schedule()}
 // A keyboard inset can settle after the last animation frame. Commit
 // final thread bounds and the pinned scroll offset together after layout.
 const layoutObserver=new ResizeObserver(()=>{
  if(!disabled&&measuredHistory?.isConnected&&painted.has(measuredHistory)){
   if(raf){cancelAnimationFrame(raf);raf=0}
   try{publish()}catch{fallback()}
  }
 });
 if(measuredHistory)layoutObserver.observe(measuredHistory);
 // Native search can receive the next tap before the WebView's next rAF.
 // Publish only the two dock visibility edges synchronously. Intermediate
 // keyboard positions still coalesce, including on long conversations.
 const searchField=by('searchBox'),dockTabs=document.querySelector('#appDock .dockTabs');
 stage.addEventListener('deviceviewport',()=>{
  if(!disabled&&!document.hidden&&painted.has(searchField)&&
     painted.has(dockTabs)===stage.hasAttribute('data-ime')){
   if(raf){cancelAnimationFrame(raf);raf=0}
   try{publish()}catch{fallback()}
  }else schedule()
 });
 measuredHistory?.addEventListener('load',()=>{if(inactiveList()!==measuredHistory)remeasure()},true);
 // A portrait fills an already measured square. Its insertion changed the
 // scene once, and decoding the same pixels cannot change list geometry.
 contacts?.addEventListener('load',e=>{if(inactiveList()!==contacts&&!e.target.matches('.face img.waPortrait'))remeasure()},true);
 document.fonts.addEventListener('loadingdone',remeasure);
 stage.addEventListener('scroll',e=>{if(!['contacts','history'].includes(e.target.id))schedule()},true);
 for(const type of ['input','change','focusin','focusout','transitionend','animationend'])stage.addEventListener(type,e=>{
  if(inactiveList()?.contains(e.target))return;
  const focusOnly=(type==='focusin'||type==='focusout')&&!e.target.matches?.('input,textarea');
  if(!focusOnly&&(measuredHistory?.contains(e.target)||contacts?.contains(e.target)))listCache=null;
  schedule()
 },true);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){cancelAnimationFrame(raf);raf=0;listCache=null}else remeasure()
 });
 document.fonts.ready.then(remeasure);
 return {action,input,fallback,trimImages(){
  // Both sides of the bitmap ID table must forget a key together. The
  // current drawing owns its visible bitmaps until the next scene commits.
  avatars.clear();previews.clear();listCache=null;host.asset('purge','')
 },travel(){
  if(disabled)return;
  try{publish()}catch{fallback()}
 },reference(enabled){
  reference=enabled;
  for(const [e,kind] of painted){
   if(enabled)e.removeAttribute('data-platform-paint');
   else e.setAttribute('data-platform-paint',kind)
  }
  return [...painted.keys()].every(e=>!enabled||!e.hasAttribute('data-platform-paint')&&(!e.matches('#history,#contacts')||Number(style(e).opacity)>.9))
 },refresh(){previous.clear();remeasure()}}
}
