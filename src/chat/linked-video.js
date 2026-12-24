// Signed chat document only. Never resolve a URL just because a message arrived.
// A model may choose an operation, not an arbitrary URL, extractor or command.
const linkedVideo=(()=>{
 const jobs=new Map(),key='genie.video.preference.v1';
 const host=()=>location.origin==='https://appassets.androidplatform.net'&&typeof window.GenieHost?.linkedVideo==='function';
 function canonical(text){
  if(!host()||typeof text!=='string'||text.length>2048||!/^(?:https:\/\/)[a-z0-9.]+\//i.test(text)||/[\\\s]/.test(text))return;
  try{
   const {hostname,pathname:p,searchParams:q}=new URL(text);
   const domain=hostname.replace(/^(www|m)\./,'');
   if(domain==='instagram.com'&&/^\/reels?\/[a-zA-Z0-9_-]{5,64}\/?$/.test(p))
    return 'https://www.instagram.com'+p.replace(/^\/reels\//,'/reel/').replace(/\/?$/,'/');
   if(domain==='tiktok.com'&&/^\/@[a-zA-Z0-9_.]{1,32}\/video\/[0-9]{8,24}\/?$/.test(p))
    return 'https://www.tiktok.com'+p.replace(/\/$/,'');
   const id=hostname==='youtu.be'?p.slice(1).replace(/\/$/,''):domain==='youtube.com'?
    p==='/watch'&&q.getAll('v').length===1?q.get('v'):p.startsWith('/shorts/')?p.slice(8).replace(/\/$/,''):'':'';
   if(/^[a-zA-Z0-9_-]{11}$/.test(id))return 'https://www.youtube.com/watch?v='+id
  }catch{}
 }
 const supports=url=>!!canonical(url);
 let preferred='inline';
 try{if(localStorage.getItem(key)==='original')preferred='original'}catch{}
 function prefer(mode){
  if(!['inline','original'].includes(mode))return;
  preferred=mode;try{localStorage.setItem(key,mode)}catch{}
  window.dispatchEvent(new Event('genieLinkedVideoPreference'))
 }
 window.genieVideoResult=(id,value)=>jobs.get(id)?.receive(value);
 function send(op,value,callback){
  const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  let timer,closed=false,leased=false;
  function cancel(){
   if(closed)return;
   closed=true;clearTimeout(timer);jobs.delete(id);
   try{window.GenieHost.linkedVideo(id,'cancel','')}catch{}
  }
  function timeout(){
   clearTimeout(timer);timer=setTimeout(()=>{cancel();callback({state:'error',error:'unavailable'})},
    op==='status'||op==='settings'?12000:120000)
  }
  function receive(result){
   if(closed||leased)return;
   if(result?.state==='downloading'){timeout();callback(result);return}
   clearTimeout(timer);
   leased=!!result?.src;
   if(!leased){jobs.delete(id);closed=true}
   callback(result)
  }
  jobs.set(id,{receive,cancel});timeout();
  try{window.GenieHost.linkedVideo(id,op,value)}catch{queueMicrotask(()=>receive({state:'error',error:'unsupported'}))}
  return cancel
 }
 window.addEventListener('pagehide',()=>{for(const job of jobs.values())job.cancel()});
 function invalid(callback){
  let cancelled=false;
  queueMicrotask(()=>{if(!cancelled)callback({state:'error',error:'unsupported'})});
  return ()=>{cancelled=true}
 }
 function run(url,action,callback){
  const page=canonical(url);
  if(!page||!['play','status','save','remove','repair'].includes(action))return invalid(callback);
  return send(action,page,callback)
 }
 // Internal capability for a single approved link. Callback payloads for
 // agents contain only progress/state. The local presentation owns the lease.
 function tool(url,{allowed=[],signal,present}={}){
  const page=canonical(url),actions=['status','play','save'].filter(a=>allowed.includes(a)&&(a!=='play'||typeof present==='function'));
  if(!page||!actions.length||!signal||signal.aborted)return null;
  return {
   name:'linked_video',
   parameters:{type:'object',properties:{action:{type:'string',enum:actions.slice()}},required:['action'],additionalProperties:false},
   invoke(args,reply){
    if(signal.aborted||!args||Object.keys(args).length!==1||!actions.includes(args.action))return invalid(reply);
    const cancel=run(page,args.action,({state,percent,error,src})=>{
     if(signal.aborted)return cancel();
     if(src)present(src,stop);
     if(!src&&state!=='downloading')signal.removeEventListener('abort',stop);
     reply({state,percent,error})
    });
    function stop(){signal.removeEventListener('abort',stop);cancel()}
    signal.addEventListener('abort',stop,{once:true});
    return stop
   }
  }
 }
 let dialog;
 window.genieVideoSettingsBack=()=>{if(!dialog)return false;dialog.close();return true};
 function settings(){
  if(dialog||!host())return;
  const en=stage.dir==='ltr',t=(a,b)=>en?a:b,d=dialog=node('dialog','vlPreferences');
  d.dir=en?'ltr':'rtl';d.setAttribute('aria-labelledby','vlHeading');
  const head=node('header'),title=node('h2','',t('Video links','קישורי וידאו'));
  title.id='vlHeading';
  const close=btn('','',()=>d.close());
  close.append(iconEl('x'));close.setAttribute('aria-label',t('Close','סגירה'));
  head.append(title,close);
  const group=node('div','vlChoice');
  function paint(){
   for(const b of group.children)b.setAttribute('aria-pressed',String(b.dataset.mode===preferred))
  }
  for(const [mode,label] of [['inline',t('Play in Genie','ניגון בג׳יני')],['original',t('Open original','פתיחת המקור')]]){
   const b=btn(label,'',()=>{prefer(mode);paint()});
   b.dataset.mode=mode;group.append(b)
  }
  paint();
  const auto=node('input'),days=node('input'),toggle=node('label'),row=node('label');
  auto.type='checkbox';auto.checked=true;days.type='number';days.min='0';days.max='90';days.step='1';days.value='2';days.inputMode='numeric';
  toggle.append(node('span','',t('Update yt-dlp automatically','עדכון yt-dlp אוטומטי')),auto);
  row.append(node('span','',t('Days after a stable release','ימים אחרי פרסום גרסה יציבה')),days);
  const info=node('p','vlInfo'),hint=node('p','',t('Only public videos. Play streams the video. Save keeps a copy on this phone.','לסרטונים ציבוריים בלבד. ניגון בהזרמה, שמירה לעותק בטלפון הזה.'));
  info.setAttribute('role','status');
  let cancel,previous;
  const check=btn(t('Check & update now','בדיקה ועדכון עכשיו'),'vlCheck',()=>apply('update'));
  function apply(op){
   if(!days.validity.valid||days.value==='')days.value=String(previous?.delay??2);
   cancel?.();
   const payload=JSON.stringify({auto:auto.checked,delay:Number(days.value)});
   info.textContent=op==='update'?t('Checking for updates…','בודק עדכונים…'):t('Loading…','בטעינה…');
   check.disabled=auto.disabled=days.disabled=true;
   cancel=send(op,payload,data=>{
    if(dialog!==d)return;
    check.disabled=false;auto.disabled=false;
    if(data.state==='settings')previous=data;
    if(previous){auto.checked=previous.auto;days.value=String(previous.delay)}
    days.disabled=!auto.checked;
    if(data.state!=='settings'){info.textContent=t('Couldn’t check the engine. Try again.','לא ניתן לבדוק את המנוע כרגע. אפשר לנסות שוב.');return}
    const version=data.version?'yt-dlp '+data.version:t('Installs on first use','יותקן בשימוש הראשון');
    const checked=data.checked?new Date(data.checked*1000).toLocaleDateString(en?'en-GB':'he-IL'):'';
    info.textContent=version+(checked?' · '+t('Checked ','נבדק ב־')+checked:'')
   })
  }
  auto.onchange=days.onchange=()=>apply('configure');
  d.append(head,group,hint,toggle,row,info,check);
  d.onclose=()=>{cancel?.();d.remove();dialog=null};
  d.onclick=e=>{if(e.target===d&&!document.elementFromPoint(e.clientX,e.clientY)?.closest('.vlPreferences *')){
   const r=d.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()
  }};
  document.body.append(d);d.showModal();apply('settings')
 }
 return Object.freeze({supports,preference:()=>preferred,prefer,run,tool,settings})
})();
