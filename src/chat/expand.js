// A single reversible timeline drives both a pointer scrub and a tap.
// All coordinates are local to the 390px phone, independent of browser zoom.
let expansion=null,panelDrag=null,blockClickUntil=0;
const downGrip=by('downGrip'),panelShade=by('panelShade');
const opalWrite=by('opalWrite'),opalGrid=by('opalGrid');
opalGrid.innerHTML=graphic('gridOpen');
opalGrid.onclick=quickBack;
opalWrite.onclick=()=>{
 const show=quickSheet.toggleAttribute('data-write');
 opalWrite.setAttribute('aria-expanded',String(show));
 if(show)askField.focus({preventScroll:true})
};
function labelExpanded(){
 const icons={message:'bubble',app:'gridOpen',agenda:'event',actions:'agents'};
 const title=widgetHost?.querySelector('.scClockTitle');
 if(title)title.classList.toggle('isGeneric',title.textContent===dailyLabels[widgetKind]);
 by('opalGlyph').innerHTML=graphic(icons[widgetKind]||widgetKind);
 by('opalLabel').textContent=widgetKind==='actions'?'פעולות מהירות':dailyLabels[widgetKind];
 opalGrid.hidden=opalWrite.hidden=widgetKind==='actions'
}
function resetExpansion(){
 const m=expansion;expansion=null;panelDrag=null;
 m?.effects.forEach(a=>{a.onfinish=null;a.cancel()});
 m?.ghosts.forEach(el=>el.remove());
 floatLayer.removeAttribute('data-expanded');floatLayer.removeAttribute('data-motion');
}
function settleExpansion(open){
 const focus=expansion?.focus,discard=expansion?.fromEditor;
 expansion?.root?.removeAttribute('data-saving');
 resetExpansion();
 if(!widgetHost||floatLayer.hidden)return;
 if(open){
  floatLayer.dataset.expanded='';
  revealSheet(focus);
  if(widgetKind==='actions'&&faceDock.querySelector('input')){
   askField.value=faceDock.querySelector('input').value;askField.oninput()
  }
 }else{
  document.activeElement?.blur();
  widgetHost.resetPrefs?.();
  if(discard)widgetHost.firstElementChild?.alarm?.discard();
  if(!canDock())return showWidget();
  viewportDock.hidden=false;floatLayer.dataset.compact='';quickSheet.inert=true;
  paintWidget();
  if(widgetKind==='actions'&&faceDock.querySelector('input'))faceDock.querySelector('input').value=askField.value;
  if(stage.hasAttribute('data-key-nav')&&document.activeElement===document.body)faceDock.querySelector('.upGrip')?.focus({preventScroll:true})
 }
}
function showDetails(focus=false){
 if(canDock()&&!widgetOpen())return revealSheet(focus);
 if(!expansion)prepareExpansion(true);
 if(expansion)expansion.focus=focus;
 runExpansion(true)
}
function collapseSheet(){
 if(!widgetHost||!floatLayer.hasAttribute('data-expanded'))return;
 if(!expansion)prepareExpansion(false);
 runExpansion(false)
}
downGrip.onclick=collapseSheet;
function prepareExpansion(opening){
 if(!widgetHost||closing||expansion)return;
 stopSlide();swapMotion?.cancel();
 // Release stationary labels in the same turn, before measuring the first
 // moving frame. Waiting for a mutation observer can paint both copies.
 floatLayer.dataset.motion='';
 window.panelClient?.travel?.();
 const plan=widgetHost.firstElementChild?.planner;
 if(opening&&plan){plan.mode(plan.direct);plan.direct=false}
 plan?.settle();
 const alarmView=widgetHost.firstElementChild?.alarm;
 if(opening&&alarmView){alarmView.mode(!!alarmView.direct||!!alarmView.autoOpen);alarmView.direct=alarmView.autoOpen=false}
 alarmView?.settle();
 if(opening&&widgetKind==='actions'){askField.value=faceDock.querySelector('input').value;askField.oninput()}
 if(!opening&&canDock()){paintWidget();if(widgetKind==='actions')faceDock.querySelector('input').value=askField.value}
 labelExpanded();
 const m=expansion={effects:[],ghosts:[],counters:[],fromEditor:!opening&&!!alarmView,progress:opening?0:1,root:widgetHost.firstElementChild,target:opening};
 // The two optional above-line alarm faces already live in the sheet.
 // Measure their compact layout before moving the same text into the opal view.
 const above=!canDock();
 let original;
 if(above){
  floatLayer.removeAttribute('data-expanded');
  const card=widgetHost.querySelector('.alarmTarget');
  card.setAttribute('aria-expanded','false');
  original=[card,...card.querySelectorAll('.scAlarmTime,.scUntil,.scClockTag')].map(el=>[el,el.getBoundingClientRect()]);
  card.setAttribute('aria-expanded','true')
 }
 floatLayer.dataset.expanded='';floatLayer.dataset.motion='';
 floatLayer.removeAttribute('data-compact');viewportDock.hidden=above;
 if(reduced.matches)return;
 const ratio=stage.getBoundingClientRect().width/390;
 const origin=floatLayer.getBoundingClientRect();
 function box(el,text=false){
  let b=el.getBoundingClientRect();
  if(text&&el.childNodes.length===1&&el.firstChild.nodeType===3){
   const range=document.createRange();range.selectNodeContents(el);
   const r=range.getBoundingClientRect();
   if(r.width>0&&r.width<=b.width+1)b=r
  }
  return {x:(b.left-origin.left)/ratio,y:(b.top-origin.top)/ratio,w:b.width/ratio,h:b.height/ratio}
 }
 const to=box(quickSheet);
 const from=above?{y:(original[0][1].top-origin.top)/ratio,h:original[0][1].height/ratio}:box(faceDock);
 const middle=from.y+from.h/2;
 const pivot=Math.min(to.h*.5,Math.max(130,from.h*.5));
 const distance=middle-to.y-pivot;
 const add=(el,frames)=>{
  const anim=el.animate(frames,{duration:480,fill:'both',easing:'linear'});anim.pause();m.effects.push(anim)
 };
 const translate=y=>'translate3d(0,'+y+'px,0)';
 // The whole journey uses the same opaque sheet. Clip from the exact dock
 // bounds and keep its centre tied to the dock face while the two crossfade.
 const insetTop=Math.max(0,pivot-from.h/2),insetBottom=Math.max(0,to.h-pivot-from.h/2);
 const radius=parseFloat(getComputedStyle(faceDock).borderTopLeftRadius)||24;
 const sheet=(p,grow)=>({
  transform:translate(distance*(1-p)),
  clipPath:'inset('+insetTop*(1-grow)+'px 0 '+insetBottom*(1-grow)+'px 0 round '+(radius+(32-radius)*grow)+'px)',
  opacity:1,offset:p
 });
 add(panelShade,[{opacity:0},{opacity:1}]);
 add(quickSheet,[sheet(0,0),sheet(.19,0),sheet(.48,.41),sheet(1,1)]);
 if(!above){
  for(const el of quickSheet.children){
   if(!el.hidden)add(el,[{opacity:0},{opacity:0,offset:.19},{opacity:1,offset:.52},{opacity:1}])
  }
 }
 if(above){
  if(m.root?.alarm){add(m.root.querySelector('.awStudio'),[{opacity:0},{opacity:1,offset:.52},{opacity:1}]);seekExpansion(m.progress);return}
  for(const a of m.effects)a.currentTime=480;
  for(const [el,r] of original.slice(1)){
   const b=el.getBoundingClientRect();
   const x=(r.left+r.width/2-b.left-b.width/2)/ratio,y=(r.top+r.height/2-b.top-b.height/2)/ratio-distance;
   add(el,[{transform:'translate('+x+'px,'+y+'px) scale('+(r.height/b.height)+')',color:'#fff'},{transform:'none',color:getComputedStyle(el).color}])
  }
  for(const el of quickSheet.querySelectorAll('#opalHeading,.pearlDial,.scEntry,.scRowsLabel,.scControls,.scAnother,.scNote'))add(el,[{opacity:0},{opacity:0,offset:.32},{opacity:1}]);
  seekExpansion(m.progress);return
 }

 const frame=(p,alpha,r)=>({transform:translate(-distance*p)+' scaleX('+(1+(to.w/from.w-1)*Math.min(p/.3,1))+')',borderRadius:r+'px',opacity:alpha,offset:p});
 add(faceDock,[frame(0,1,radius),frame(.05,.98,radius),frame(.19,0,radius),frame(1,0,28)]);
 // Move text and icons individually so type never stretches with the sheet.
 const mappings={
  alarm:m.root?.hasAttribute('data-list')?[[ '.awH','.awSelected .awLH'],['.awM','.awSelected .awLM'],['.awSep','.awSelected .awLS'],['.opTitle','.awSelected strong']]:m.root?.alarm?[
   ['.awH','.awWheel .awCenter'],['.awM','.awWheel:last-child .awCenter'],['.awSep','.awColon'],
   ['.opTitle','.awName']
  ]:[['.opValue','.scAlarmTime'],['.opCount','.scCounter'],['.opTitle','.scClockTitle'],['.opMark svg','.pearlDial']],
  reminder:[['.opValue','.scAlarmTime'],['.opCount','.scCounter'],['.opTitle','.scClockTitle'],['.opMark svg','.pearlDial']],
  timer:[['.opCount','.scCounter'],['.opTitle','.scClockTitle,.scSubhead'],['.opPauseKey svg','.scControls .scMain']],
  weather:[['.opValue','.wxTemp'],['.opTitle','.wxPlace b,.wxPicker h3'],['.opClimate','.wxHero .opalSky']],
  event:[['.opTitle','.scEventTitle,.scAsk'],['.opDate','.scPaper']],
  agenda:[['.opTitle','.scRowTitle,.scBlank'],['.opDate','.agendaDay[aria-pressed=true]']],
  calculator:[['.opValue','.qMath output']],app:[['.opTitle','.askPerson']],
  message:[['.opTitle','.askPerson']]
 };
 const pairs=(plan?[
  ['.opTitle',m.root.querySelector('.plSelected .awDetails strong')?'.plSelected .awDetails strong':'.awListHead strong,.plTitle'],['.opDate',m.root.querySelector('.plDay[aria-pressed=true]')?'.plDay[aria-pressed=true]':'.plDate'],['.opCount','.plSelected [data-clock],.plLive [data-clock]'],['.opValue:not(:has(.opCount))','.plSelected .plTimes strong']
 ]:mappings[widgetKind]||[]).map(([a,b])=>{
  const match=widgetHost.querySelector(b);
  return [faceDock.querySelector(a),match?.classList.contains('isGeneric')?by('opalLabel'):match]
 });
 for(const [a,b] of [['.opTile svg','.qTile svg'],['.opContact .face','.quickPerson .face'],['.opChip','.wxOptions button,.externalApp']]){
   const destinations=widgetHost.querySelectorAll(b);
   faceDock.querySelectorAll(a).forEach((el,i)=>pairs.push([el,destinations[i]]))
 }
 if(m.root?.alarm){
  for(const el of faceDock.querySelectorAll('.opMark,.opSub,.awQuick,.upGrip')){
   add(el,[{opacity:1},{opacity:0,offset:.17},{opacity:0}])
  }
  for(const el of m.root.querySelectorAll('.awIcon,.awBand'))add(el,[{opacity:0},{opacity:0,offset:.58},{opacity:1}]);
  for(const el of m.root.querySelectorAll('.awDigit:not(.awCenter),.awMeta,.awLegend,.awRepeat,.awActions,.awOthers,.awHint,.awHead>button')){
   add(el,[{opacity:0},{opacity:0,offset:.42},{opacity:Number(getComputedStyle(el).opacity)}])
  }
 }
 const delayed=quickSheet.querySelectorAll('#opalHeading button,#opalGlyph,.scClockTag,.scUntil,.scRowsLabel,.scNote,.wxReading div,.wxWhen,.wxWeekHead,#quickRequest');
 for(const el of delayed)add(el,[{opacity:0},{opacity:0,offset:.42},{opacity:1,offset:.83},{opacity:1}]);
 const cascade=widgetHost.querySelectorAll('.plWeek,.plNav,.plScope,.plRow:not(.plSelected),.plEvent:not(.plSelected),.plEditor,.plRoot .awActions,.awListHead,.awList .awRow:not(.awSelected),.awLast,.awList .awSwitch,.awList small,.scEntry,.wxWeekDay,.scField,.qTile,.quickPerson,.externalApp,.scControls,.agendaDay,.qMath>div,.wxHours,.scAnother');
 // Geometry must be measured before applying the starting transform.
 for(const a of m.effects)a.currentTime=480;
 const measured=[];
 for(const [source,target] of pairs){
  if(!source||!target)continue;
  const t=box(target,source.matches('.opTitle,.opValue,.opCount'));if(!t.w||!t.h||t.y<to.y||t.y+t.h>to.y+to.h)continue;
  measured.push([source,target,t])
 }
 for(const a of m.effects)a.currentTime=0;
 for(const [source,target,t] of measured){
  const s=box(source,source.matches('.opTitle,.opValue,.opCount'));if(!s.w||!s.h)continue;
  const style=getComputedStyle(source),end=getComputedStyle(target);
  const g=node('span','travelPart');
  const image=source.matches('svg,img')?source:source.querySelector('svg,img');
  if(source.matches('.opDate,.opChip'))g.append(source.cloneNode(true));
  else if(image)g.append(image.cloneNode(true));else g.textContent=source.textContent;
  g.style.cssText='left:'+s.x+'px;top:'+s.y+'px;width:'+s.w+'px;height:'+s.h+'px';
  for(const prop of ['fontFamily','fontSize','fontWeight','letterSpacing','fontVariantNumeric','direction','lineHeight','color','backgroundColor','borderRadius'])g.style[prop]=style[prop];
  g.setAttribute('aria-hidden','true');floatLayer.append(g);m.ghosts.push(g);
  if(source.matches('.opCount'))m.counters.push({g,target});
  const dx=t.x+t.w/2-s.x-s.w/2,dy=t.y+t.h/2-s.y-s.h/2;
  const scale=image?Math.min(1.4,t.h/s.h):Math.min(m.root?.alarm?2:1.65,parseFloat(end.fontSize)/parseFloat(style.fontSize));
  const tr=p=>'translate3d('+dx*p+'px,'+dy*p+'px,0) scale('+(1+(scale-1)*p)+')';
  add(source,[{opacity:0},{opacity:0}]);
  const cross=m.root?.alarm ? .98 : source.matches('.opDate') ? .62 : image ? .5 : .91;
  add(target,[{opacity:0},{opacity:0,offset:cross},{opacity:1}]);
  // Keep the date alongside the title until there is vertical room to
  // move it into the week. The same path works in either text direction.
  const date=source.matches('.opDate')&&plan;
  const lift=date?[{transform:'translate3d(0,'+dy*.4+'px,0) scale(1)',opacity:1,offset:.4}]:[];
  add(g,[{transform:tr(0),opacity:1,color:style.color},...lift,{transform:tr(cross),opacity:1,color:end.color,offset:cross},{transform:tr(1),opacity:0,color:end.color}])
 }
 cascade.forEach((el,i)=>{
  const start=.33+Math.min(i,9)*.024;
  add(el,[{opacity:0,transform:translate(15)},{opacity:0,transform:translate(15),offset:start},{opacity:1,transform:translate(0),offset:.86+Math.min(i,9)*.014},{opacity:1,transform:translate(0)}])
 });
 seekExpansion(m.progress)
}
function seekExpansion(value){
 if(!expansion)return;
 expansion.progress=clamp(value);
 for(const a of expansion.effects)a.currentTime=480*expansion.progress
}
function runExpansion(open){
 const m=expansion;if(!m)return;
 m.target=open;
 if(reduced.matches)return settleExpansion(open);
 const start=m.progress,goal=Number(open),delta=goal-start;
 if(Math.abs(delta)<.002)return settleExpansion(open);
 // Compositor playback shares one document timeline. Only finger tracking
 // scrubs currentTime. A slow JS task cannot jump the next frame to the end.
 const duration=(open?465:405)*Math.sqrt(Math.abs(delta));
 const version=m.version=(m.version||0)+1;
 const linear=CSS.supports('animation-timing-function','linear(0, 1)');
 const easing=linear?'linear('+Array.from({length:31},(_,i)=>
   (start+delta*(1-Math.pow(1-i/30,2.55))).toFixed(6)).join(',')+')':'linear';
 for(const a of m.effects){
  a.onfinish=null;
  a.effect.updateTiming({easing});
  a.playbackRate=480/duration*(linear?1:delta);
  a.currentTime=linear?0:480*start;
  a.play()
 }
 m.effects[0].onfinish=()=>{
  if(expansion===m&&version===m.version)settleExpansion(open)
 }

}
function grabWidget(e){
 if(!e.isPrimary||e.button!==0||expansion||closing||!widgetHost||e.target.closest('input,textarea,select,#clockAlert'))return;
 const up=widgetOpen()||(!canDock()&&!floatLayer.hasAttribute('data-expanded'));
 if(up&&!e.target.closest('#opalFace,#stripe,.alarmTarget'))return;
 if(!up&&(!floatLayer.hasAttribute('data-expanded')||!e.target.closest('#downGrip,#opalHeading,#floatHandle,.awDrag')||e.target.closest('#floatHandle button,#opalHeading button,.awDrag button,.awName')))return;
 panelDrag={id:e.pointerId,up,x:e.clientX,y:e.clientY,scale:stage.getBoundingClientRect().width/390}
}
stage.addEventListener('pointerdown',grabWidget,true);
stage.addEventListener('pointermove',e=>{
 const d=panelDrag;if(!d||d.id!==e.pointerId)return;
 const delta=(d.y-e.clientY)/d.scale*(d.up?1:-1);
 if(!d.started){
  if(Math.abs(e.clientX-d.x)>Math.abs(d.y-e.clientY)+6){panelDrag=null;return}
  if(delta<5)return;
  d.started=true;stage.setPointerCapture(e.pointerId);prepareExpansion(d.up)
 }
 d.amount=clamp(delta/355);seekExpansion(d.up?d.amount:1-d.amount)
},true);
function endPanelDrag(e){
 // On touch, capture moves from the original button to the stage.
 if(e.type==='lostpointercapture'&&e.target!==stage)return;
 const d=panelDrag;if(!d||d.id!==e.pointerId)return;
 panelDrag=null;if(!d.started)return;
 blockClickUntil=clock()+.32;
 const accepted=e.type!=='pointercancel'&&d.amount>.135;
 runExpansion(accepted?d.up:!d.up)
}
for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,endPanelDrag,true);
stage.addEventListener('click',e=>{
 if(clock()<blockClickUntil&&e.detail&&e.target===stage){e.preventDefault();e.stopImmediatePropagation()}
},true);
