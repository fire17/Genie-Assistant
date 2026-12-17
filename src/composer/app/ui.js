const by=id=>document.getElementById(id),draft=by('draft'),panel=by('panel');
const mac=document.body.classList.contains('mac'),portable=document.body.classList.contains('public');
const iconPaths={
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6',
 stop:'M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
 read:'M3 9h4l5-5v16l-5-5H3zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
 redo:'M21 9H9a6 6 0 0 0 0 12h4M16 4l5 5-5 5',undo:'M3 9h12a6 6 0 0 1 0 12h-4M8 4 3 9l5 5',
 history:'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
 copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
 down:'M5 9l7 7 7-7',selection:'M9 4H5v4m0 8v4h4m6 0h4v-4m0-8V4h-4M12 7v10M10 7h4m-4 10h4',
 insert:'M20 5v8H4m6-6-6 6 6 6',share:'M8 12H5q-2 0-2 2v5q0 2 2 2h14q2 0 2-2v-5q0-2-2-2h-3M12 15V3m-4 4 4-4 4 4'
};
function icon(b,k){
 if(!b.querySelector('svg'))b.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path/></svg>');
 b.querySelector('path').setAttribute('d',iconPaths[k]);b.setAttribute('aria-label',b.title)
}
for(const b of document.querySelectorAll('button[data-icon]'))icon(b,b.dataset.icon);
let toastTimer;
function phoneToast(text){
 clearTimeout(toastTimer);by('notice').textContent=text;by('notice').hidden=false;
 toastTimer=setTimeout(()=>by('notice').hidden=true,4400)
}
const prefs={};
for(const name of ['direction','language','streaming']){
 const input=by(name);let saved;
 try{saved=localStorage.getItem('composer.'+name)}catch{}
 if(name==='streaming')input.checked=saved!=='false';
 else if(saved)input.value=saved;
 input.onchange=()=>{
  prefs[name]=name==='streaming'?input.checked:input.value;
  try{localStorage.setItem('composer.'+name,prefs[name])}catch{}
  draft.dir=prefs.direction||'auto'
 };
 input.onchange()
}
const geniePrefs={streaming:()=>prefs.streaming};
const active={draft:''};
let call=null,dictate=null,choices=[],readJob,installPrompt,confirmStream;
function saveChat(){active.draft=draft.value}
const wave=(()=>{
 const canvas=by('waves'),ctx=canvas.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion:reduce)');
 let frame=0,amplitude=0,last=0,user=0,reply=0;
 function paint(ms){
  frame=0;
  const motion=!!(call||readJob)&&!reduce.matches&&!document.hidden;
  if(motion)frame=requestAnimationFrame(paint);
  if(motion&&ms-last<31)return;
  last=ms;
  const scale=Math.min(devicePixelRatio||1,2),w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  if(canvas.width!==w*scale||canvas.height!==h*scale){canvas.width=w*scale;canvas.height=h*scale}
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);
  const gradient=ctx.createLinearGradient(0,0,w,0);
  ['#69ffef','#8befff','#a7bdff','#e1a5ff','#ffd3ad'].forEach((color,i)=>gradient.addColorStop(i/4,color));
  ctx.lineCap='round';ctx.strokeStyle=ctx.shadowColor='#b6dfff';ctx.strokeStyle=gradient;
  ctx.globalAlpha=.72;ctx.shadowBlur=8;ctx.lineWidth=1.25;ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
  if(!call&&!readJob){amplitude=0;return}
  const t=ms*.002;
  amplitude+=(user-amplitude)*.22;user*=.93;reply+=(Number(!!readJob)-reply)*.14;
  const nativeCount=genieCore?.e.compact(w,t,amplitude,reply);
  let point=0;
  for(let k=0;k<6;k++){
   const ai=k>=3,i=k%3,level=ai?reply:amplitude;
   ctx.beginPath();
   for(let x=0;x<=w+2;x+=2){
    if(nativeCount){ctx.lineTo(x,h/2+genieCore.q[point++]);continue}
    const u=x/w-.5,freq=20+i*3+Math.sin(t*.73+i)*3;
    const y=(2.1+level*10)*Math.pow(Math.max(0,Math.cos(u*Math.PI)),2)*Math.sin(u*freq+(ai?-t:t)+i*2.1);
    ctx.lineTo(x,h/2+y)
   }
   ctx.shadowBlur=3;ctx.globalAlpha=(ai ? .15 : .36)+level*.46;ctx.lineWidth=1;
   ctx.strokeStyle=ai?'#f5c0ff':'#92fff2';ctx.stroke()
  }
 }
 const refresh=()=>{if(!frame)frame=requestAnimationFrame(paint)};
 new ResizeObserver(refresh).observe(canvas);document.addEventListener('visibilitychange',refresh);
 return {refresh,level:n=>{user=Math.min(1,n)}}
})();
function render(){
 const w=editor,empty=!draft.value.trim(),on=!!call;
 panel.dataset.live=String(on);
 by('listen').querySelector('b').textContent=on?'Stop':portable?'Dictate':'Listen';
 icon(by('listen'),on?'stop':'mic');
 by('listen').disabled=!!call?.closing;
 by('state').textContent=call?.closing?'Finishing…':readJob?'Reading aloud':on?(!w.ready?'Connecting…':w.current?'Editing…':w.clarification?'Quick question':'Listening'):(portable?'Device dictation':empty?'Ready':'Draft ready');
 by('count').textContent=empty?'':draft.value.trim().split(/\s+/).length+' w';
 by('language').disabled=by('streaming').disabled=on;
 by('read').disabled=empty||!!call?.closing||(!readJob&&w.busy);
 by('read').setAttribute('aria-pressed',String(!!readJob));
 icon(by('read'),readJob?'stop':'read');
 by('undo').disabled=!w.past.length;by('redo').disabled=!w.future.length;
 by('insert').disabled=by('share').disabled=empty||on;by('copy').disabled=empty;
 by('source').disabled=on;by('clear').disabled=empty||on;
 const box=by('caption'),buttons=by('choices');
 box.replaceChildren();buttons.replaceChildren();
 const choice=(title,fn)=>{
  const b=document.createElement('button');b.textContent=title;b.dir='auto';b.onclick=fn;buttons.append(b)
 };
 if(confirmStream){
  box.textContent='Turn live captions '+(confirmStream.enabled?'on':'off')+' next time?';
  choice('Confirm',e=>{if(!e.isTrusted||!document.hasFocus()||performance.now()>confirmStream.expires)return;
   by('streaming').checked=confirmStream.enabled;by('streaming').onchange();confirmStream=null;render()});
  choice('Cancel',()=>{confirmStream=null;render()})
 }else if(prefs.streaming&&w.caption){
  for(const p of previewParts(w.caption)){
   const n=document.createElement('span');n.dataset.kind=p.kind;n.textContent=p.content;box.append(n)
  }
 }else if(w.clarification){
  box.textContent=w.clarification;
  for(const option of choices)choice(option,()=>{change(option);w.clarification='';render()});
  if(!choices.length)choice('Edit directly',()=>{w.clarification='';render();draft.focus()})
 }
 by('feedback').hidden=!box.textContent;by('feedback').scrollTop=by('feedback').scrollHeight;
 wave.refresh();
 if(call?.drained&&!w.busy)end()
}
function selection(){return draft.selectionStart===draft.selectionEnd?null:[draft.selectionStart,draft.selectionEnd]}
function change(value){
 if(value.length>draft.maxLength)return phoneToast('Draft limit reached.');
 const old=draft.value;editor.manual();editor.past.push(old);draft.value=value;
 saveChat();composeTrace.manual(active);render()
}
function togglePrefs(show){
 by('prefs').hidden=!show;by('settings').setAttribute('aria-expanded',String(show));
 for(const n of panel.children)if(n.id!=='prefs'&&n.id!=='notice')n.inert=show;
 if(show)by('done').focus();else by('settings').focus()
}
by('settings').onclick=()=>togglePrefs(true);by('done').onclick=()=>togglePrefs(false);
by('privacy').textContent=portable?'Device mode uses browser speech recognition. Try “change Monday to Friday”, “add a red heart”, “undo” or “read it back”. Full Genie editing requires the connected version.':('Voice uses your Genie service and APIPlan. Audio and editing history stay in local Replay.'+(mac?'  ⇧⌥Space toggles listening. ⌘↩ inserts.':''));
by('clear').onclick=()=>{change('');togglePrefs(false);draft.focus()};
by('notice').onclick=()=>by('notice').hidden=true;
by('undo').onclick=()=>editor.travel();by('redo').onclick=()=>editor.travel(true);
by('listen').onclick=()=>call?finish():start();
by('read').onclick=()=>readJob?stopReading():readBack(draft.value.slice(draft.selectionStart,draft.selectionEnd)||draft.value);
by('copy').onclick=async()=>{
 try{
  if(mac)await bridge('copy',draft.value);else await navigator.clipboard.writeText(draft.value);
  phoneToast('Copied')
 }catch{draft.select();phoneToast('Use your device’s Copy command.')}
};
if(!mac&&navigator.share){
 by('share').hidden=false;
 by('share').onclick=async()=>{try{await navigator.share({text:draft.value})}catch(e){if(e.name!=='AbortError')phoneToast('Sharing unavailable')}}
}
draft.oninput=()=>{editor.manual();saveChat();composeTrace.manual(active)};
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  if(!by('prefs').hidden)togglePrefs(false);
  else if(call)finish();else if(mac)by('fold').click()
 }
 if(mac&&e.metaKey&&e.key==='Enter'&&!e.repeat&&by('prefs').hidden&&!by('insert').disabled)by('insert').click()
});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;by('install').hidden=false});
by('install').onclick=async()=>{await installPrompt?.prompt();by('install').hidden=true};
