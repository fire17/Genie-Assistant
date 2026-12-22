// Lives in the signed page. Only a committed gesture changes the actual
// audience. The shared inbox still owns its source, scroll and saved view.
function makeInboxGlass(){
 const bar=chatKinds,slot=bar.parentElement,lens=node('i','kindLens'),key='genie.inbox.selector';
 const prefs=localRead(key,null),l=inboxLabel,rtl=()=>stage.dir==='rtl';
 let layout=['open','compact'].includes(prefs?.layout)?prefs.layout:'auto';
 let edge=['left','center','right'].includes(prefs?.edge)?prefs.edge:'auto';
 let labels=prefs?.labels===true,expanded=layout==='open',selected=kindKeys.indexOf(chatKind);
 // Use the physical titlebar centre when it fits, then clamp to the
 // space between the other controls (notably in landscape).
 let midpoint=96;
 // Only the signed renderer translates the named preview values to coordinates.
 // No remote frame writes the permanent alignment preference.
 const gaps=new Map([['near',0],['small',8],['wide',30],['far',44]]);
 const preview=()=>glass.getAttribute('data-rt-selectorgap');
 let gap=preview();
 const placement=(base=gap)=>base==='center'?'center':gaps.has(base)?'auto':edge;
 const readShift=()=>Number(glass.getAttribute('data-rt-shift'))||0;
 let shift=readShift();
 function anchor(width,base){
  const free=Math.max(0,available-width);
  const align=placement(base);
  if(align==='center')return Math.min(free,Math.max(0,midpoint-width/2));
  if(align==='auto'){
   const inset=Math.min(gaps.get(base)??18,free/2);
   return rtl()?free-inset:inset
  }
  return align==='right'?free:0
 }
 // Store the fine adjustment relative to the chosen anchor. Clamp every
 // frame as the selector opens, rotates or changes size. No invisible overshoot.
 function bounded(width,base,n){
  const x=anchor(width,base),free=Math.max(0,available-width);
  return Math.min(256,Math.floor(free-x),Math.max(-256,Math.ceil(-x),n))
 }
 function offset(width){
  return anchor(width,gap)+bounded(width,gap,shift)
 }
 function nudge(base,n,delta){
  const width=expanded?total:widths[selected]+6;
  return bounded(width,base,bounded(width,base,n)+delta)
 }
 const clamp=x=>Math.min(1,Math.max(0,x)),ease=t=>t*t*(3-2*t);
 const px=x=>x+'px',index=()=>kindKeys.indexOf(chatKind);
 let frame=0,drag=null,ignoreClick=false,lastLocale;
 lens.setAttribute('aria-hidden','true');bar.append(lens,...kindButtons);
 const hintBox=node('span','kindHint'),base=node('span'),withWord=node('span'),tail=node('span');
 const words=[node('span'),node('span')];
 hintBox.setAttribute('aria-hidden','true');tail.append(...words);
 hintBox.append(base,withWord,tail);search.after(hintBox);
 function hint(enabled){
  hintBox.hidden=!enabled;
  if(!enabled)return;
  const prefix=l('חיפוש בשיחות','Search chats'),withText=l('עם','with');
  const terms=[l('אנשים','people'),l('סוכנים','agents')];
  if(base.textContent!==prefix){
   base.textContent=prefix;withWord.textContent=withText;
   words.forEach((word,i)=>word.textContent=terms[i])
  }
  search.placeholder=chatKind==='both'?prefix:prefix+' '+withText+' '+terms[index()-1]
 }
 // Fixed words have no animation. The two endings occupy the same grid cell.
 function crossfade(a,b,t){
  const departing=1-ease(clamp(t/.47)),arriving=ease(clamp((t-.25)/.65));
  const opacity=(was,is)=>was&&is?1:was?departing:is?arriving:0;
  withWord.style.opacity=opacity(a,b);
  words.forEach((word,i)=>word.style.opacity=opacity(a===i+1,b===i+1))
 }
 let available=192,widths,left,total;
 function measure(){
  const rect=slot.getBoundingClientRect(),header=slot.parentElement.getBoundingClientRect();
  if(rect.width)midpoint=(header.left+header.width/2-rect.left)*available/rect.width;
  const room=Math.min(available,labels?222:168);
  const first=labels?Math.max(40,(room-6)*.23):Math.min(68,room-90);
  const rest=(room-6-first)/2;
  widths=[first,rest,rest];total=room;
  left=rtl()?[room-3-first,3+rest,3]:[3,3+first,3+first+rest];
  bar.toggleAttribute('data-labels',labels);
  bar.toggleAttribute('data-tight',room<194)
 }
 function gleam(el,dir,t){
  el.style.setProperty('--sweep',dir*(150*t-75)+'%');
  el.style.setProperty('--shine',dir&&!reduced.matches&&t>0&&t<1 ? .82*Math.sin(t*Math.PI)**1.25 : 0)
 }
 // openness runs from 0 to 1. The rail gleam follows the moving edge,
 // and the lens gleam follows physical travel even across the wrap point.
 function paint(a,b,t,openness,swipe=0,shift=0,x=null){
  const wave=Math.sin(t*Math.PI),delta=left[b]-left[a],wrap=swipe&&Math.sign(delta)!==swipe;
  const w=widths[a]+(widths[b]-widths[a])*t;
  const width=w+6+(total-w-6)*openness;
  const bend=openness*wave*wave*(swipe?4:Math.abs(delta)*.14);
  bar.style.width=px(width);bar.style.left=px(x??offset(width));
  bar.style.setProperty('--track',ease(openness));
  lens.style.left=px(3+(left[a]+delta*t-3)*openness-bend/2);
  lens.style.width=px(w+bend);
  lens.style.transform='scaleY('+(1+(reduced.matches?0:.065*wave+.04*Math.sin(Math.PI*openness)))+')';
  const sweep=wrap&&openness===1;
  // Centred glass opens in both directions. A drag always follows
  // the finger, including a swipe across the last/first boundary.
  bar.toggleAttribute('data-split',!sweep&&placement()==='center'&&openness>0&&openness<1);
  const towardLeft=placement()==='right'||placement()==='auto'&&rtl();
  gleam(bar,sweep?swipe:towardLeft?-1:1,sweep?t:openness);
  gleam(lens,sweep?0:shift||swipe||Math.sign(delta),t);
  kindButtons.forEach((button,k)=>{
   const origin=(width-widths[k])/2;
   const phase=k===a?t:t-1;
   const shown=a===b?Number(k===a):k===a?1-t:k===b?t:0;
   button.style.width=px(widths[k]);button.style.left=px(origin+(left[k]-origin)*openness);
   button.style.opacity=shown+(1-shown)*ease(clamp(openness*1.45));
   button.style.transform='translateX('+px((1-openness)*swipe*phase*28)+') scale('+
    (1-(1-shown)*(1-openness)*.15)+')'
  });
  crossfade(a,b,t)
 }
 function rest(){
  cancelAnimationFrame(frame);frame=0;
  paint(selected,selected,1,Number(expanded))
 }
 function animate(duration,fn){
  cancelAnimationFrame(frame);
  if(reduced.matches)return rest();
  const start=performance.now();
  function tick(now){
   const t=clamp((now-start)/duration);
   if(t===1)return rest();
   fn(t);frame=requestAnimationFrame(tick)
  }
  tick(start)
 }
 function sync(){
  bar.dataset.kind=chatKind;bar.setAttribute('aria-expanded',String(expanded));
  bar.setAttribute('role',expanded?'radiogroup':'group');
  kindButtons.forEach((b,k)=>{
   const current=k===selected;
   b.disabled=!current&&!expanded;b.tabIndex=current?0:-1;
   b.setAttribute('aria-hidden',String(b.disabled));
   if(expanded){b.setAttribute('role','radio');b.setAttribute('aria-checked',String(current));b.removeAttribute('aria-expanded')}
   else{
    b.removeAttribute('role');b.removeAttribute('aria-checked');
    if(layout==='auto')b.setAttribute('aria-expanded','false');else b.removeAttribute('aria-expanded')
   }
  })
 }
 function open(value,focus=false){
  if(expanded===value)return;
  expanded=value;sync();
  if(focus)kindButtons[selected].focus({preventScroll:true});
  animate(345,t=>paint(selected,selected,1,value?ease(t):1-ease(t)))
 }
 function back(){
  if(layout!=='auto'||!expanded)return false;
  open(false);return true
 }
 function render(names,group){
  const changed=lastLocale!==stage.dir;
  if(changed){
   lastLocale=stage.dir;bar.setAttribute('aria-label',group);
   kindButtons.forEach((button,k)=>{
    const type=kindKeys[k];button.setAttribute('aria-label',names[type]);
    button.replaceChildren(...(k?[iconEl(type)]:[iconEl('people'),iconEl('agents')]),
     node('b','',k?names[type]:l('יחד','Both')));
    syncKindTitle(button)
   });
   measure()
  }
  if(changed||index()!==selected){
   drag=null;selected=index();sync();rest()
  }
  bar.title=kindButtons[selected].title
 }
 function select(b){
  const focused=bar.contains(document.activeElement);
  selected=b;selectChatKind(kindKeys[b],true);selected=index();sync();
  if(focused)kindButtons[selected].focus({preventScroll:true})
 }
 function choose(b){
  const a=selected;
  if(layout==='auto'&&!expanded)return open(true,true);
  if(layout==='compact')return settle({dir:rtl()?-1:1,progress:0},true);
  if(layout==='auto')expanded=false;
  select(b);
  if(a===b){if(!expanded)animate(330,t=>paint(a,a,1,1-ease(t)));else rest();return}
  animate(expanded?350:675,t=>{
   const slide=ease(clamp(t*(expanded?1:2)));
   paint(a,b,slide,expanded?1:1-ease(clamp(t*2-1)))
  })
 }
 const neighbor=(a,d)=>(a+(rtl()?-d:d)+3)%3;
 function settle(d,commit){
  const a=selected,b=neighbor(a,d.dir);
  if(commit)select(b);
  animate(commit?245:170,t=>paint(a,b,d.progress+((commit?1:0)-d.progress)*(1-(1-t)**3),Number(expanded),d.dir))
 }
 kindButtons.forEach((b,k)=>b.onclick=e=>{
  if(ignoreClick&&e.detail){ignoreClick=false;return}
  choose(k)
 });
 // While folding, the finger can land in the gap between moving buttons.
 bar.onclick=e=>{
  if(e.target!==bar||ignoreClick)return;
  if(!expanded)choose(selected);else rest()
 };
 bar.onkeydown=e=>{
  if(e.key==='Escape'&&back()){e.preventDefault();e.stopPropagation();return}
  const dir={ArrowLeft:-1,ArrowRight:1}[e.key];
  const vertical={ArrowDown:1,ArrowUp:-1,Home:0,End:0};
  if(!dir&&!(e.key in vertical))return;
  e.preventDefault();e.stopPropagation();
  if(dir)return settle({dir,progress:0},true);
  if(!expanded&&layout==='auto')return open(true,true);
  const i=kindButtons.indexOf(e.target);
  const next=e.key==='Home'?0:e.key==='End'?2:(i+vertical[e.key]+3)%3;
  if(expanded)kindButtons[next].focus({preventScroll:true});
  else {select(next);rest()}
 };
 bar.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  // Freeze the hit geometry under the finger. Snapping to the final
  // width here would send a second tap during folding to the parent.
  cancelAnimationFrame(frame);frame=0;
  ignoreClick=false;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:performance.now(),dir:0,
   distance:Math.min(72,Math.max(44,bar.getBoundingClientRect().width*.70))}
 };
 bar.onpointermove=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.x,y=Math.abs(e.clientY-drag.y),x=Math.abs(dx);
  if(!drag.dir){
   if(y>8&&y>x){drag=null;ignoreClick=true;rest();return}
   if(x<6||x<y*1.16)return;
   ignoreClick=true;bar.setPointerCapture(e.pointerId)
  }
  drag.dir=Math.sign(dx)||drag.dir;drag.progress=clamp((x-4)/drag.distance);
  if(!reduced.matches)paint(selected,neighbor(selected,drag.dir),drag.progress,Number(expanded),drag.dir)
 };
 function finish(e,cancel){
  if(!drag||e.pointerId!==drag.id)return;
  const d=drag;drag=null;
  if(!d.dir){if(cancel)rest();return}
  const length=Math.abs(e.clientX-d.x);
  settle(d,!cancel&&(length>=23||(length>=13&&length/(performance.now()-d.start)>.32)))
 }
 bar.onpointerup=e=>finish(e,false);
 bar.onpointercancel=bar.onlostpointercapture=e=>{if(e.type==='pointercancel'||e.target===bar)finish(e,true)};
 document.addEventListener('pointerdown',e=>{if(expanded&&!bar.contains(e.target))back()},true);
 bar.addEventListener('focusout',e=>{if(e.relatedTarget&&!bar.contains(e.relatedTarget))back()});
 const resize=new ResizeObserver(()=>{
  if(slot.offsetWidth<132)return;
  available=slot.offsetWidth;measure();rest()
 });
 resize.observe(slot);resize.observe(slot.parentElement);
 function realign(fine=false){
  if(drag)return;
  const from=parseFloat(bar.style.left),to=offset(parseFloat(bar.style.width));
  if(!Number.isFinite(from+to)||Math.abs(to-from)<.1)return;
  animate(fine?72:290,t=>paint(selected,selected,t,Number(expanded),0,Math.sign(to-from),from+(to-from)*ease(t)))
 }
 new MutationObserver(()=>{
  const next=preview(),n=readShift(),fine=next===gap;
  if(!fine||n!==shift){gap=next;shift=n;realign(fine)}
 }).observe(glass,{attributes:true,attributeFilter:['data-rt-selectorgap','data-rt-shift']});
 function settings(){
  const trigger=by('inboxMore');
  function group(title,choices,value,change){
   const row=node('div','kindGroup'),options=node('div');
   row.append(node('strong','',title),options);
   options.setAttribute('role','group');options.setAttribute('aria-label',title);
   for(const [v,text] of choices){
    const button=btn(text,'',()=>{
     change(v);
     try{localStorage.setItem(key,JSON.stringify({layout,labels,edge}))}catch{}
     for(const b of options.children)b.setAttribute('aria-pressed',String(b===button))
    });
    button.setAttribute('aria-pressed',String(value===v));options.append(button)
   }
   return row
  }
  popMenu(trigger,[
   group(l('תצוגה','Appearance'),[[false,l('סמלים','Icons')],[true,l('עם טקסט','With text')]],labels,v=>{labels=v;measure();rest()}),
   group(l('מצב הבורר','Selector mode'),[['auto',l('משתנה','Auto')],['compact',l('מכווץ','Compact')],['open',l('פתוח','Open')]],layout,v=>{
    layout=v;open(v==='open');sync()
   }),
   group(l('עיגון','Alignment'),[['left',l('שמאל','Left')],['center',l('מרכז','Center')],['right',l('ימין','Right')],['auto',l('לפי שפה','Auto')]],edge,v=>{
    edge=v;realign()
   })
  ])
 }
 return {render,back,hint,settings,nudge}
}
