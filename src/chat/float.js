// A peer of the home screen and the chat glass. The original screen stays mounted.
const floatLayer=by('floatLayer'),floatPill=by('floatPill'),floatHandle=by('floatHandle');
let lift=0,dragState=null,resizeFrame,swapMotion;
function setLift(offset){
 lift=Math.max(0,Math.min(offset,Math.max(0,653-quickSheet.offsetHeight)));
 floatLayer.style.setProperty('--lift',lift+'px')
}
function floatIn(panel){
 if(reduced.matches)return;
 swapMotion?.cancel();
 swapMotion=panel.animate([
  {transform:'translateY(20px) scale(.83,.7)',opacity:0},
  {transform:'translateY(-2px) scale(1.008)',opacity:1,offset:.76},
  {transform:'none',opacity:1}
 ],{duration:300,easing:'cubic-bezier(.2,.75,.24,1)'})
}
function restoreFloat(animate=true){
 if(!visibleTool)return;
 floatLayer.hidden=quickSheet.hidden=false;floatPill.hidden=true;
 floatLayer.removeAttribute('data-mini');quickSheet.inert=false;
 if(animate)showWidget();
 updateLine()
}
function updatePill(){
 if(floatPill.hidden)return;
 const host=by('utilityHost'),pick=selector=>host.querySelector(selector)?.textContent?.trim();
 const state=scheduleState(),kind=state.kind||visibleTool;
 const timer=pick('.scCounter'),place=pick('.wxPlace b'),temp=pick('.wxTemp');
 const value=timer||place&&temp&&place+' · '+temp||pick('.scEventTitle')||pick('.scAsk')||dailyLabels[kind];
 const label=kind==='actions'?'ג׳יני':value;
 if(floatPill.children[1].textContent!==label){
  floatPill.children[1].textContent=label;floatPill.setAttribute('aria-label','הרחבה · '+label)
 }
}
function minimizeFloat(){
 if(!visibleTool||!floatPill.hidden)return;
 if(floatLayer.hasAttribute('data-expanded'))return collapseSheet();
 if(!widgetOpen()&&canDock()){showWidget();return}
 document.activeElement?.blur();
 quickSheet.inert=true;
 floatLayer.dataset.mini='true';floatPill.hidden=false;
 const icon={event:'event',agenda:'event',alarm:'alarm',timer:'timer',weather:'weather',reminder:'reminder',message:'bubble'};
 floatPill.firstElementChild.innerHTML=graphic(icon[scheduleState().kind||visibleTool]||'agents');
 updatePill();floatIn(floatPill);
 updateLine()
}
const placeWidget=new ResizeObserver(()=>{
 if(floatPill.hidden&&visibleTool&&lift)setLift(lift)
});
placeWidget.observe(quickSheet);
new MutationObserver(()=>{
 if(!visibleTool)return;
 cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{
  if(!visibleTool)return;
  const k=scheduleState().kind;
  if(k&&k!==visibleTool){
   visibleTool=k;floatLayer.dataset.tool=k;by('quickTitle').textContent=dailyLabels[k];by('quickSchedule').hidden=k==='agenda';syncVoiceScreen()
  }
  updatePill()
 })
}).observe(quickSheet,{childList:true,subtree:true,characterData:true});
by('quickMin').onclick=minimizeFloat;floatPill.onclick=()=>restoreFloat();
by('quickChat').onclick=()=>runQuick({kind:'messages'});
floatHandle.onpointerdown=e=>{
 if(floatLayer.hasAttribute('data-expanded')||e.target.closest('button')||e.button!==0)return;
 dragState={id:e.pointerId,y:e.clientY,lift,ratio:stage.getBoundingClientRect().width/390};
 floatHandle.setPointerCapture(e.pointerId);floatLayer.classList.add('dragging')
};
floatHandle.onpointermove=e=>{
 if(dragState?.id!==e.pointerId)return;
 dragState.pull=(e.clientY-dragState.y)/dragState.ratio;
 setLift(dragState.lift-dragState.pull)
};
floatHandle.onlostpointercapture=e=>{
 if(dragState?.id!==e.pointerId)return;
 const pull=dragState.pull||0;
 if(pull>dragState.lift+42)minimizeFloat();
 dragState=null;floatLayer.classList.remove('dragging')
};
stage.addEventListener('pointerdown',e=>{
 if(!visibleTool||!floatPill.hidden||e.target.closest('#gesture,#floatLayer,#stripe,#clockAlert,.micIndicator'))return;
 if(widgetOpen()||floatLayer.hasAttribute('data-expanded'))return;
 if(e.target.closest('.appTarget'))return;
 minimizeFloat()
},true);

// Keep an ongoing task available when the user opens an inbox or goes home.
function leaveWidgetInPlace(){
 if(!visibleTool)return;
 if(visibleTool==='actions'||visibleTool==='message'||visibleTool==='app')hideUtilities();
 else if(widgetOpen())foldWidget();else minimizeFloat()
}
let previousHeight=0;
new ResizeObserver(()=>{
 if(floatLayer.hasAttribute('data-motion')||widgetOpen()||!quickSheet.offsetHeight||!floatPill.hidden){previousHeight=0;return}
 const height=quickSheet.offsetHeight,delta=height-previousHeight;
 if(!reduced.matches&&previousHeight&&Math.abs(delta)>5){
  const host=by('utilityHost');
  host.animate([{opacity:.23,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:185,easing:'ease-out'});
 }
 previousHeight=height;
}).observe(quickSheet);

