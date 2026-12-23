// The notes and the installed version always belong to the host. Films are
// optional, independently published, display-only assets. Never load scripts.
function createReleaseFilms(l){
 const root='https://raw.githubusercontent.com/fire17/Genie-Assistant/genie-release-media/v1/';
 const target=()=>window.genieWebRelease?'web':'android';
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const tier=state=>state.development||window.genieBeta?.filmRole?.()?'beta':'public';
 let current=0,previous=0,dispose=()=>{};
 function observe(state){
  if(!positive(state.current)||state.preview||current===state.current)return;
  const key='genie.film.install.1.'+target();
  let saved;
  try{saved=JSON.parse(localStorage.getItem(key))}catch{}
  const from=current||saved?.current;
  const old=from===state.current?saved?.previous:from;
  // A fresh installation has no upgrade. An offer, dismissed notes and a
  // pending download must never move this cursor. Downgrades reset it.
  current=state.current;
  const prior=positive(old)?old:state.previous;
  previous=positive(prior)&&prior<current?prior:0;
  try{localStorage.setItem(key,JSON.stringify({current,previous}))}catch{}
 }
 async function bytes(file,max,signal,timeout){
  const stop=new AbortController(),cancel=()=>stop.abort();
  if(signal.aborted)throw Error('closed');
  signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  try{
   const res=await fetch(root+file,{signal:stop.signal,credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',cache:file.endsWith('.json')?'no-cache':'default'});
   if(!res.ok||Number(res.headers.get('Content-Length'))>max||!res.body)throw Error('unavailable');
   const reader=res.body.getReader(),chunks=[];let n=0;
   while(true){
    const {done,value}=await reader.read();if(done)break;
    n+=value.byteLength;if(n>max){stop.abort();throw Error('limit')}
    chunks.push(value)
   }
   return new Blob(chunks,{type:'video/mp4'})
  }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
 }
 async function manifest(os,audience,signal){
  const json=JSON.parse(await (await bytes(os+'/'+audience+'.json',262144,signal,5000)).text());
  if(json.format!==1||json.target!==os||json.audience!==audience)throw Error('catalog');
  const items=new Map();
  for(const [key,m] of Object.entries(json.clips||{})){
   if(!/^[1-9]\d{0,8}$/.test(key)||typeof m?.id!=='string'||!/^[a-f0-9]{64}$/.test(m.id)||
    !positive(m.bytes)||m.bytes>8388608||!positive(m.revision)||!['en','he','both'].includes(m.lang))continue;
   items.set(+key,m)
  }
  const omitted=new Set(Array.isArray(json.omitted)?json.omitted.filter(positive):[]);
  const revisions=new Map(Object.entries(json.revisions||{}).filter(([,n])=>positive(n)).map(([k,n])=>[+k,n]));
  return {items,omitted,revisions}
 }
 async function load(m,signal){
  const blob=await bytes(m.id+'.mp4',m.bytes,signal,12000);
  if(blob.size!==m.bytes)throw Error('size');
  const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
  if([...sum].map(x=>x.toString(16).padStart(2,'0')).join('')!==m.id)throw Error('changed');
  return blob
 }
 function mount(sheet,body,state,notes){
  dispose();if(!notes.length)return;
  const os=target(),lang=sheet.lang,admin=()=>window.genieBeta?.filmRole?.()==='owner';
  const all=[...notes].reverse(),head=notes[0].version;
  let audience=tier(state),from=previous||head-1,items=new Map(),revisions=new Map(),omitted=new Set(),active=null,disposed=false;
  const shell=node('section','releaseFilms'),headRow=node('div','rfTop'),title=node('strong'),status=node('span','rfStatus');
  const choose=node('select','rfSince'),stage=node('div','rfScreen'),actions=node('div','rfActions');
  const start=btn('','rfStart',()=>run(range())),watch=node('div','rfWatch');
  const label=l('מה התחדש מאז','What’s new since');
  choose.setAttribute('aria-label',l('יצירת טריילר מאז גרסה','Make a trailer since version'));
  const opts=new Set([from,...all.slice(0,-1).map(n=>n.version),0]);
  for(const v of [...opts].sort((a,b)=>b-a)){
   const text=!v?l('כל הגרסאות','All releases'):!previous&&v===head-1?l('הגרסה הנוכחית','Current release'):label+' '+v;
   choose.add(new Option(text,String(v)))
  }
  choose.value=String(from);
  const selected=()=>all.filter(n=>n.version>from);
  const range=()=>selected().filter(n=>audience==='beta'||admin()||!omitted.has(n.version));
  const line=node('div','rfHead'),accent=node('span','rfKicker');
  accent.textContent=l('טריילר העדכונים','Release trailer');title.textContent='Genie '+head;
  line.append(accent,title);headRow.append(line);
  const lanes=node('select','rfLane');
  if(admin()){
   lanes.setAttribute('aria-label',l('קהל','Audience'));
   lanes.add(new Option(l('בטא','Beta'),'beta'));lanes.add(new Option(l('קהל רחב','Public'),'public'));
   lanes.value=audience;headRow.append(lanes)
  }
  const info=node('div','rfInfo');info.append(choose,status);status.setAttribute('role','status');
  const controls=node('div','rfControls'),back=btn('‹','rfBack',()=>go(-1)),next=btn('›','rfNext',()=>go(1));
  const pause=btn('','rfPause',toggle),counter=node('bdi','rfCount');
  const stop=btn('×','rfStop',()=>reset());
  for(const [b,he,en] of [[back,'הקודם','Previous'],[next,'הבא','Next'],[stop,'סגירה','Close']])b.setAttribute('aria-label',l(he,en));
  controls.dir='ltr';controls.append(stop,back,pause,next,counter);
  const scrub=node('input','rfScrub');
  scrub.type='range';scrub.min='0';scrub.step='0.05';scrub.hidden=true;
  scrub.setAttribute('aria-label',l('מיקום בסרטון','Seek in film'));scrub.dir='ltr';
  scrub.oninput=()=>{
   if(!active?.video)return;
   active.video.currentTime=Number(scrub.value);active.ended=false;controlsState(active)
  };
  const review=node('div','rfReview');watch.hidden=true;watch.append(stage,scrub,controls,review);
  const available=()=>all.filter(n=>items.has(n.version)).slice(-10);
  const latest=btn('','rfSingle rfLatest',()=>run(available()));
  latest.hidden=true;
  actions.append(start);shell.append(headRow,info,actions,latest,watch);
  const hero=body.querySelector('.releaseHero');hero.after(shell);
  const only=btn(l('רק הגרסה הזו','Just this release'),'rfSingle',()=>run([notes[0]]));
  actions.append(only);
  const expanded=new Map(),lifetime=new AbortController();
  function historyRow(row){
   if(!row.open||expanded.has(row))return;
   const note=all.find(n=>n.version===Number(row.dataset.version));if(!note)return;
   const b=btn('','rfSingle',()=>run([note],row));
   expanded.set(row,{b,note});row.append(b);paint()
  }
  function paint(){
   const list=range(),count=list.filter(n=>items.has(n.version)).length;
   only.hidden=!!active||list.length<=1||head!==state.current||!list.includes(notes[0]);
   const films=count===1?'סרטון אחד':count+' סרטונים';
   if(list.length===1)status.textContent=count?l('סרטון מוכן','Film ready'):l('תקציר הגרסה','Release recap');
   else status.textContent=count?l(films+' · '+list.length+' גרסאות',count+' on film · '+list.length+' releases'):
    l('תקציר · '+list.length+' גרסאות','Recap · '+list.length+' releases');
   const ready=available();
   latest.hidden=count>0||!ready.length||!!active;
   if(!latest.hidden){
    const span=ready.length===1?String(ready[0].version):ready[0].version+'–'+ready.at(-1).version;
    latest.textContent='▶  '+l('סרטונים שכבר עלו','Latest films')+' · '+span
   }
   start.disabled=!list.length;
   if(!list.length)status.textContent=l('אין פרקים לקהל הרחב בטווח הזה','No public chapters in this range');
   start.textContent='▶  '+(count?l('צפייה בטריילר','Watch trailer'):l('צפייה בתקציר','Watch recap'));
   for(const {b,note} of expanded.values())b.textContent='▶  '+(items.has(note.version)?l('לסרטון','Watch demo'):l('לתקציר','Watch recap'))
  }
  let timer,pending,delay=30000;
  function refresh(){
   if(disposed||document.hidden||state.preview||state.check==='disabled'||navigator.onLine===false||pending)return;
   clearTimeout(timer);const job=pending=new AbortController(),lane=audience;
   job.ready=manifest(os,lane==='public'&&admin()?'review':lane,job.signal).then(found=>{
    if(job!==pending||disposed)return;
    ({items,revisions,omitted}=found);paint()
   }).catch(()=>{}).finally(()=>{
    if(job!==pending||disposed)return;
    pending=null;timer=setTimeout(refresh,delay);delay=Math.min(delay*2,300000)
   })
  }
  function reload(){
   pending?.abort();pending=null;delay=30000;items.clear();omitted.clear();revisions.clear();paint();refresh()
  }
  function visible(){
   if(document.hidden){clearTimeout(timer);pending?.abort();pending=null;if(active&&!active.paused)setPause(true)}
   else refresh()
  }
  function reset(){
   if(active){
    active.abort.abort();clearTimeout(active.clock);active.clear?.();active=null
   }
   stage.replaceChildren();review.replaceChildren();watch.hidden=true;start.hidden=false;
   shell.append(watch);if(!disposed)paint()
  }
  function run(list,row){
   if(!list.length||disposed)return;
   reset();
   if(row)row.append(watch);else start.hidden=true;
   watch.hidden=false;only.hidden=latest.hidden=true;
   active={list,index:0,abort:new AbortController(),jobs:new Map(),paused:false,ended:false};
   show(active);
   watch.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  function request(a,i){
   const note=a.list[i],film=note&&items.get(note.version);
   if(!film||state.check==='disabled')return null;
   let job=a.jobs.get(i);
   if(job&&job.film.id!==film.id){job.cancel();job=null}
   if(!job){
    const op=new AbortController();
    const cancel=()=>op.abort();
    a.abort.signal.addEventListener('abort',cancel,{once:true});
    job={film,cancel,done:load(film,op.signal).catch(()=>null).finally(()=>a.abort.signal.removeEventListener('abort',cancel))};
    a.jobs.set(i,job)
   }
   return job
  }
  function runClock(a){
   a.mark=performance.now();
   a.clock=setTimeout(()=>{if(active===a&&!a.paused)go(1)},a.left)
  }
  function setPause(paused){
   const a=active;if(!a||a.paused===paused)return;
   a.paused=paused;
   if(a.video){
    if(paused)a.video.pause();else a.video.play().catch(()=>{if(a===active&&a.video)setPause(true)})
   }else if(a.left!=null){
    if(paused){clearTimeout(a.clock);a.left=Math.max(1,a.left-(performance.now()-a.mark))}
    else runClock(a)
   }
   controlsState(a)
  }
  function toggle(){
   const a=active;if(!a)return;
   if(a.ended){a.index=0;a.ended=a.paused=false;show(a)}
   else setPause(!a.paused)
  }
  function go(delta){
   const a=active;if(!a)return;
   if(delta>0&&a.page+1<a.pages.length){a.page++;card(a);return}
   if(delta<0&&a.page>0){a.page--;a.ended=false;card(a);return}
   if(a.index+delta<0)return;
   if(a.index+delta>=a.list.length){
    a.ended=true;setPause(true);controlsState(a);return
   }
   a.index+=delta;a.ended=false;show(a)
  }
  function controlsState(a){
   back.disabled=!a.index&&!a.page;next.disabled=a.ended;
   pause.textContent=a.ended?l('שוב','Replay'):a.paused?l('ניגון','Play'):l('השהיה','Pause');
   counter.textContent=a.list.length===1?'Genie '+a.list[0].version:(a.index+1)+' / '+a.list.length;
   if(a.pages.length>1)counter.textContent+=' · '+(a.page+1)+'/'+a.pages.length
  }
  function panel(a){
   const el=node('div','rfCard'),note=a.list[a.index];
   el.append(node('bdi','rfVersion','Genie '+note.version));
   return el
  }
  function cut(el){
   const last=stage.lastElementChild;
   if(last&&last.tagName==='CANVAS'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    stage.replaceChildren(el,last);
    const blend=last.animate([{opacity:1},{opacity:0}],{duration:360,easing:'ease-in-out'});
    blend.onfinish=()=>last.remove()
   }else stage.replaceChildren(el)
  }
  function hold(video){
   if(!video||video.readyState<2||!video.isConnected)return;
   const still=node('canvas','rfStill');
   still.width=Math.min(video.videoWidth,960);still.height=Math.round(still.width*9/16);
   try{still.getContext('2d').drawImage(video,0,0,still.width,still.height);stage.replaceChildren(still)}catch{}
  }
  function card(a){
   clearTimeout(a.clock);const el=panel(a);
   const text=a.pages[a.page],line=node('strong','',text);
   el.append(line);cut(el);
   a.left=Math.min(13000,Math.max(3500,text.length*58));
   if(!a.paused)runClock(a);controlsState(a)
  }
  function feedback(a,film){
   review.replaceChildren();
   const lab=window.genieLab;
   if(!admin()||!lab?.filmReview||!lab?.betaAccount())return;
   const account=lab.betaAccount(),note=a.list[a.index],lane=audience;
   const revision=film?.revision||revisions.get(note.version);
   if(!revision)return;
   if(film&&film.staged===true)review.append(node('small','rfPreview',l('תצוגה מקדימה · ממתין לאישור','Preview · awaiting approval')));
   const box=node('details'),field=node('textarea'),message=node('small');
   field.placeholder=l('מה לשנות בעריכה?','What should change?');field.setAttribute('aria-label',field.placeholder);
   field.dir='auto';field.maxLength=950;
   const ok=btn(l('אהבתי','Looks good'),'rfOK',()=>send('approve'));
   const fix=btn(l('להחזיר לעריכה','Request changes'),'rfFix',()=>send('revise'));
   const to=lab.filmDestination(),destination=to.label;
   ok.hidden=!film;
   const omit=btn(l('לדלג לקהל הרחב','Omit from public recap'),'rfOmit',()=>send('omit'));
   omit.hidden=lane!=='public';
   async function send(verdict){
    if(active!==a||!admin()||!box.isConnected||ok.disabled)return;
    if(revisions.get(note.version)!==revision||items.get(note.version)?.id!==film?.id){
     message.textContent=l('העריכה השתנתה. פתחו את הסרטון מחדש','This cut has changed. Reopen the film');return
    }
    if(verdict==='revise'&&!field.value.trim()){field.focus();return}
    ok.disabled=fix.disabled=omit.disabled=true;
    try{
     const id=film?film.id:'notes';
     const text=['Genie release film v1',os+'/'+note.version+'/'+lane,'revision '+revision,'asset '+id,'decision '+verdict,field.value.trim()].join('\n');
     await lab.filmReview(account,to,text);
     field.disabled=true;
     message.textContent=destination?l('נוסף לתור המעבדה','Queued for Lab'):l('נשמר במעבדה במכשיר','Saved in Lab on this device')
    }catch{
     ok.disabled=fix.disabled=omit.disabled=false;message.textContent=l('בדקו את יעד המעבדה ונסו שוב','Check your Lab destination and retry')
    }
   }
   box.ontoggle=()=>{if(box.open&&active===a)setPause(true)};
   box.append(node('summary','',l('משוב למפיק הטריילר','Film feedback')),
    node('small','',destination?l('למעבדה · ','To Lab · ')+destination:l('שמירה במעבדה המקומית','Save in local Lab')),field,ok,fix,omit,message);
   review.append(box)
  }
  async function show(a){
   clearTimeout(a.clock);hold(a.video);a.clear?.();a.clear=null;a.left=null;a.video=null;scrub.hidden=true;a.page=0;a.pages=[];
   const i=a.index,note=a.list[i],ticket=a.ticket={};
   for(const [k,j] of a.jobs)if(k!==i&&k!==i+1){j.cancel();a.jobs.delete(k)}
   review.replaceChildren();controlsState(a);
   const here=()=>active===a&&a.ticket===ticket;
   function summary(){
    a.clear?.();a.clear=null;a.video=null;scrub.hidden=true;
    const lines=note.changes[lang];
    a.pages=lines.flatMap(line=>line.match(/.{1,112}(?:\s+|$)|.{1,112}/gu)||[line]);
    if(!a.pages.length)a.pages=[note.title[lang]];
    card(a);feedback(a,null);
    if(!a.paused&&!navigator.connection?.saveData)request(a,i+1)
   }
   if(!items.size&&pending){
    await Promise.race([pending.ready,new Promise(resolve=>setTimeout(resolve,700))]);
    if(!here())return
   }
   const job=request(a,i);
   if(!job)return summary();
   const waiting=setTimeout(()=>{
    if(!here())return;
    const wait=panel(a);wait.append(node('strong','',l('מכינים את הסרטון…','Preparing film…')));stage.replaceChildren(wait)
   },420);
   const blob=await job.done;clearTimeout(waiting);if(!here())return;
   if(!blob)return summary();
   const video=node('video','rfVideo'),url=URL.createObjectURL(blob);
   video.muted=true;video.playsInline=true;video.disablePictureInPicture=true;
   video.setAttribute('aria-label',note.title[lang]);
   video.setAttribute('lang',job.film.lang==='both'?lang:job.film.lang);
   let guard=setTimeout(()=>{if(here())summary()},5000);
   a.clear=()=>{
    clearTimeout(guard);video.ontimeupdate=video.onended=video.onerror=video.onloadeddata=null;
    video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url)
   };
   video.onerror=()=>{if(here())summary()};
   video.onended=()=>{if(here())go(1)};
   video.onloadeddata=()=>{
    if(!here())return;
    clearTimeout(guard);
    if(!Number.isFinite(video.duration)||video.duration>60||video.duration<=0)return summary();
    a.video=video;cut(video);feedback(a,job.film);
    scrub.max=String(video.duration);scrub.value='0';scrub.hidden=false;
    video.ontimeupdate=()=>{if(here()&&a.video===video)scrub.value=String(video.currentTime)};
    if(!a.paused)video.play().catch(()=>{if(here()&&a.video===video)setPause(true)});
    if(!a.paused&&!navigator.connection?.saveData)request(a,i+1)
   };
   video.src=url
  }
  choose.onchange=()=>{reset();from=+choose.value;paint()};
  lanes.onchange=()=>{if(admin()){reset();audience=lanes.value;reload()}};
  function changed(e){
   const row=e.target;
   if(!row.matches('details[data-version]'))return;
   if(row.open)historyRow(row);else if(row.contains(watch))reset()
  }
  body.addEventListener('toggle',changed,true);
  for(const row of body.querySelectorAll('details[open][data-version]'))historyRow(row);
  const cleanup=new MutationObserver(()=>{if(!shell.isConnected)close()});
  for(const el of [body,sheet,sheet.parentElement,sheet.parentElement?.parentElement])if(el)cleanup.observe(el,{childList:true});
  function close(){
   if(disposed)return;
   disposed=true;clearTimeout(timer);pending?.abort();lifetime.abort();
   cleanup.disconnect();body.removeEventListener('toggle',changed,true);reset();
   if(dispose===close)dispose=()=>{}
  }
  dispose=close;
  document.addEventListener('visibilitychange',visible,{signal:lifetime.signal});
  window.addEventListener('online',refresh,{signal:lifetime.signal});
  window.addEventListener('pagehide',close,{once:true,signal:lifetime.signal});
  paint();refresh()
 }
 return {observe,mount}
}
