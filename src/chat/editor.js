const storageKey='nima.visuals.v2';
const views={
 voices:[],
 light:[
  ['פס האור','אטימות','#c7c6ff',[['idle','קו במנוחה'],['glass','זכוכית'],['edge','שולי הפס'],['halo','הילה'],['wallpaper','רקע המסך']]],
  ['השתקפויות וגחליליות','אטימות','#ffbddd',[['gleams','הברק בגלים'],['inner','ניצוצות בפס'],['outer','גחליליות'],['tap','אור בלחיצה']]]
 ],
 motion:[
  ['תנועת הגלים','','#9de5ff',[['speed','מהירות',25,160],['smoothing','החלקה'],['amplitude','גובה הגלים',0,145],['elasticity','שינוי מרווחים',0,115]]]
 ]
};
const rangeLimits=Object.fromEntries(Object.values(views).flatMap(view=>view.flatMap(g=>g[3].map(([id,name,min=0,max=100])=>[id,[min,max]]))));
const style={...defaults};
// Keep old presets. Each fill formerly inherited the dimmer of its two borders.
function migrate(old){
 const next={...defaults};
 for(const key in next)if(Number.isInteger(old[key]))next[key]=old[key];
 if(Number.isInteger(old.silk))next.waveFill=old.silk;
 for(const channel of ['user','ai']){
   const oldLine=i=>old[channel+i]??defaults[channel+'Line'+i];
   next[channel+'Line']=next[channel+'Fill']=old[channel]??100;
   for(let i=1;i<=3;i++){
     next[channel+'Line'+i]=oldLine(i);
     next[channel+'Fill'+i]=Math.min(oldLine(i),oldLine(i%3+1))
   }
 }
 return next
}
try{
 const stored=JSON.parse(localStorage.getItem(storageKey))||migrate(JSON.parse(localStorage.getItem('nima.visuals.v1'))||{});
 for(const key of Object.keys(style)){
   const [min,max]=rangeLimits[key]||[0,100];
   if(Number.isInteger(stored[key])&&stored[key]>=min&&stored[key]<=max)style[key]=stored[key]
 }
}catch{}
const main=document.querySelector('main'),panel=by('editor'),edit=by('settings'),previewButton=by('preview');
const sliders=by('sliders'),anchors=[...by('tabs').querySelectorAll('button')];
const traceShapes=['M1 8C6 8 5 2 10 2S15 13 21 7','M1 8C4 1 8 12 13 12S16 4 21 6','M1 5C7 13 9 3 14 3S17 10 21 8'];
let silent=false,elapsedMotion=0,feedbackTimer;
function updateControl(input){
 const val=style[input.name];input.value=String(val);
 input.style.setProperty('--fill',100*(val-Number(input.min))/(Number(input.max)-Number(input.min))+'%');
 input.setAttribute('aria-valuetext',val+'%');
 input.nextElementSibling.textContent=val+'%';
}
function save(){
 try{localStorage.setItem(storageKey,JSON.stringify(style))}catch{}
 by('manualCopy').hidden=true;by('feedback').textContent=''
}
function pairedControls(){
 const legend=document.createElement('div');legend.className='pairRow caption';
 for(const name of ['אטימות','מילוי צבעוני','קווים לבנים']){
   const title=document.createElement('span');title.textContent=name;legend.append(title)
 }
 sliders.append(legend);
 const group=(which,text,hue)=>{
   const area=document.createElement('section');area.className='pairGroup';
   area.style.setProperty('--tone',hue);
   for(let i=0;i<=(which==='wave'?0:3);i++){
     const item=document.createElement('div');item.className='pairRow'+(!i?' groupMaster':'');
     const tag=document.createElement(i?'span':'strong');
     tag.textContent=i?'גל '+i:text;
     if(i){
       const tr=document.createElementNS('http://www.w3.org/2000/svg','svg');
       tr.setAttribute('viewBox','0 0 22 14');tr.setAttribute('aria-hidden','true');tr.setAttribute('class','trace');
       const path=document.createElementNS(tr.namespaceURI,'path');path.setAttribute('d',traceShapes[i-1]);tr.append(path);tag.prepend(tr)
     }
     item.append(tag);
     for(const [layer,title] of [['Fill','מילוי צבעוני'],['Line','קווים לבנים']]){
       const key=which+layer+(i||'');
       const cell=document.createElement('label');cell.className='rangeRow part'+layer;
       const slider=document.createElement('input');slider.type='range';slider.name=key;slider.id='opacity-'+key;
       slider.min=0;slider.max=100;slider.step=1;
       slider.setAttribute('aria-label',[text,i?'גל '+i:'כל הגלים',title].join(' · '));
       const out=document.createElement('output');out.setAttribute('for',slider.id);
       cell.htmlFor=slider.id;cell.append(slider,out);item.append(cell);
       updateControl(slider);
       slider.oninput=()=>{style[key]=slider.valueAsNumber;updateControl(slider);save()}
     }
     area.append(item);
   }
   sliders.append(area)
 };
 group('wave','הכול','#cbc5ff');
 group('user','הקול שלך','#8bedf5');
 group('ai','נימה','#ffbead')
}
function showView(key){
 for(const el of anchors)el.setAttribute('aria-pressed',String(el.dataset.key===key));
 sliders.dataset.key=key;
 sliders.replaceChildren();
 if(key==='voices')return pairedControls();
 for(const [heading,units,color,params] of views[key]){
   const section=document.createElement('section');
   section.className='group';section.style.setProperty('--tone',color);
   const h=document.createElement('h3');h.textContent=heading;
   const small=document.createElement('small');small.textContent=units;h.append(small);
   section.append(h);
   for(const [id,text,min=0,max=100] of params){
     const row=document.createElement('label');row.className='rangeRow';row.htmlFor='opacity-'+id;
     const name=document.createElement('b');name.textContent=text;
     const slider=document.createElement('input');slider.type='range';slider.name=id;slider.id=row.htmlFor;
     slider.min=min;slider.max=max;slider.step=1;
     slider.setAttribute('aria-label',[heading,units,text].filter(Boolean).join(' · '));
     const output=document.createElement('output');output.setAttribute('for',slider.id);
     row.append(name,slider,output);section.append(row);
     updateControl(slider);
     slider.oninput=()=>{
       style[id]=slider.valueAsNumber;
       updateControl(slider);save()
     };
   }
   sliders.append(section)
 }
}
function showFeedback(text){
 clearTimeout(feedbackTimer);by('feedback').textContent=text;
 feedbackTimer=setTimeout(()=>by('feedback').textContent='',2000)
}
function appearance(){
 return {version:2,opacityPercent:Object.fromEntries(Object.entries(style).filter(([id])=>!views.motion[0][3].some(([k])=>k===id))),
 motionPercent:Object.fromEntries(views.motion[0][3].map(([id])=>[id,style[id]]))}
}
by('reset').onclick=()=>{
 Object.assign(style,defaults);sliders.querySelectorAll('input').forEach(updateControl);
 save();showFeedback('הגדרות ברירת המחדל שוחזרו')
};
by('copy').onclick=async()=>{
 const json=JSON.stringify(appearance(),null,2);
 const manual=by('manualCopy');
 let ok=false;
 try{await navigator.clipboard.writeText(json);ok=true}catch{
   manual.value=json;manual.hidden=false;manual.focus();manual.select();
   try{ok=document.execCommand('copy')}catch{}
 }
 if(ok){manual.hidden=true;by('copy').focus({preventScroll:true});showFeedback('ההגדרות הועתקו')}
 else{manual.hidden=false;manual.select();showFeedback('אפשר להעתיק את הטקסט המסומן')}
};
let wasNear=false;
function setPanel(show){
 if(show){if(stage.classList.contains('in-chat'))closeMessages();wasNear=main.classList.contains('closeup');setScale(true)}
 else if(!panel.hidden){setScale(wasNear);if(!wasNear)requestAnimationFrame(focusPhone)}
 panel.hidden=!show;edit.setAttribute('aria-expanded',String(show));main.classList.toggle('editing',show);
 if(!show&&silent)preview(false);
 if(!show&&document.activeElement!==document.body)edit.focus({preventScroll:true})
}
function preview(on){
 if(call&&on)return;
 silent=on;previewButton.setAttribute('aria-pressed',String(on));
 if(on){opened=clock();elapsedMotion=0;inputs=meters();touched=195;label('תצוגה שקטה','#c6d6ff');hint.textContent='תצוגה מקדימה ללא קול. המיקרופון כבוי.'}
 else if(!call){label('במנוחה');hint.textContent=idle}
 ui()
}
function silentMix(t){
 const k=2*Math.PI*t/9;
 const m=.5+.5*Math.cos(k);
 return [(.19+.76*curve(m*1.5))*(.74+.24*Math.sin(2.65*t)),(.19+.76*curve((1-m)*1.5))*(.78+.21*Math.sin(2.38*t+.7))]
}
previewButton.onclick=()=>preview(!silent);
edit.onclick=()=>setPanel(panel.hidden);
for(const anchor of anchors)anchor.onclick=()=>showView(anchor.dataset.key);
showView('voices');setPanel(false);
// A desktop browser can restore a magnified viewport on reload. Leave its
// zoom untouched and reserve room for both sets of controls at that size.
function layoutForViewport(){
 const v=window.visualViewport;
 const mobileTyping=innerWidth<821&&/INPUT|TEXTAREA/.test(document.activeElement?.tagName);
 if(!mobileTyping)document.documentElement.style.setProperty('--view-h',(v?.height||innerHeight)+'px');
 if(!v||innerWidth<=890||v.scale<=1.01){
   main.style.removeProperty('--visualWidth');main.style.removeProperty('zoom');return
 }
 const available=v.width-Math.abs(innerWidth-v.width-2*v.offsetLeft);
 const shrink=Math.max(.5,Math.min(1,available/(main.classList.contains('closeup')?1050:850)));main.style.zoom=shrink;document.documentElement.style.setProperty('--view-h',v.height/shrink+'px');
 main.style.setProperty('--visualWidth',Math.round(Math.max(790,available-8))+'px');
}
layoutForViewport();window.addEventListener('resize',layoutForViewport);
window.addEventListener('pageshow',layoutForViewport);
window.visualViewport?.addEventListener('resize',layoutForViewport);
