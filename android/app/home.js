function sizeDevice(){stage.style.setProperty('--device-height',innerHeight/(innerWidth*2242/968))}
sizeDevice();window.addEventListener('resize',sizeDevice);
function deviceTile(parent,name,run){
 const b=document.createElement('button'),label=document.createElement('span');
 b.className='tile';b.setAttribute('aria-label',name);label.textContent=name;b.onclick=run;
 b.append(label);by(parent).append(b);return b;
}
function loadDevice(){
 by('deviceDate').textContent=new Date().toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'});
 const apps=JSON.parse(GenieHost.apps());
 for(const [i,app] of apps.entries()){
  const img=new Image();img.src='data:image/png;base64,'+app.icon;
  deviceTile('deviceApps',app.name,()=>GenieHost.launch(i)).prepend(img);
 }
 const tiles=[['Messages','bubble','appChat'],['Alarm','alarm','appClock'],['Actions','agents','dailyStudio'],['Calendar','calendar','appCalendar'],['Settings','settings','appPreferences']];
 for(const [name,icon,id] of tiles){
   const el=document.createElement('i');
   const art=lineArt[icon]||({alarm:'M12 5a8 8 0 1 0 .01 0M12 9v4l3 2M3 5l3-3M21 5l-3-3',calendar:'M3 5h18v16H3ZM3 10h18M8 3v4M16 3v4',settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7ZM13 15h4v4h-4Z'})[icon];
   el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+art+'"/></svg>';
   deviceTile('deviceDock',name,()=>by(id).click()).prepend(el);
 }
 by('roles').onclick=()=>{by('deviceRoles').hidden=!by('deviceRoles').hidden;roleState()};
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#roles,#deviceRoles'))by('deviceRoles').hidden=true});
 roleState();
}
function roleState(){
 for(const [id,home,label] of [['asAssistant',false,'Assistant'],['asHome',true,'Home']]){
   const el=by(id),held=GenieHost.selected(home);
   el.textContent=(held?'✓ ':'Set as ')+label;el.disabled=held;el.onclick=()=>GenieHost.select(home);
 }
}
window.deviceBack=()=>{
 if(call)stop();
 else if(!by('deviceRoles').hidden)by('deviceRoles').hidden=true;
 else if(!by('utilities').hidden)exitUtilities();
 else if(stage.classList.contains('in-chat'))closeMessages();
 else return false;
 return true
};
loadDevice();
