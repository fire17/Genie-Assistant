// Offline diagnostic. Examples from the project root:
// node android/test-chat-soak.cjs
// node android/test-chat-soak.cjs --cycles=100 --pages=4 --sample=10 --idle-ms=5000
// node android/test-chat-soak.cjs --cycles=4 --pages=32 --idle-ms=0
// Timing and GC numbers describe this Chromium process, not Android hardware.
const {chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {parseArgs}=require('node:util');
const {values}=parseArgs({options:{
 ...Object.fromEntries(['cycles','pages','sample','idle-ms','direction'].map(k=>[k,{type:'string'}])),
 'mixed-text':{type:'boolean'},chrome:{type:'boolean'}
}});
const direction=values.direction||'rtl',mixed=!!values['mixed-text'];
assert(['rtl','ltr'].includes(direction),'Expected --direction=rtl or --direction=ltr');
function setting(name,fallback,min,max){
 const n=Number(values[name]??fallback);
 assert(Number.isInteger(n)&&n>=min&&n<=max,`--${name} must be an integer between ${min} and ${max}`);
 return n
}
const cycles=setting('cycles',6,1,5000),pages=setting('pages',2,1,32);
const sample=setting('sample',3,1,5000),idle=setting('idle-ms',400,0,60000);
function packaged(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-soak-'));
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file]);
  return fs.readFileSync(file,'utf8')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
// Playwright serializes these functions into the page. Keep only current
// scene state, a bounded synthetic draft map and weak probes for retired rows.
function fixture({direction,mixed}){
 localStorage.setItem('genie.ui.direction',JSON.stringify(direction));
 const chats=Array.from({length:48},(_,i)=>({jid:i+'@s.whatsapp.net',name:'Fixture '+i,
  at:Date.now()-7*86400000-i*100000,text:'Preview '+i}));
 const drafts=new Map();
 let layers=[],version=0;
 const test=window.soak={drafts,layer:k=>layers.find(l=>l.kind===k),weak:[],recent:0,pages:0,scenes:0,
  states:0,rev:1,failed:false,unexpected:0};
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
  shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},panelArt(){},panelBounds:()=>true,panelTray:()=>true,
  panelGlyphs:q=>'1'.repeat(JSON.parse(q).length),clearPanels(){test.failed=true},
  panels(raw){
   const scene=JSON.parse(raw);test.scenes++;
   if(scene.base&&scene.base!==version)throw Error('Stale native scene');
   version=scene.rev;
   layers=scene.layers.map(l=>{
    if(typeof l!=='number'&&!l.boundsOf)return l;
    const prev=layers.find(old=>old.id===(l.boundsOf||l));
    if(!prev)throw Error('Missing retained layer');
    return l.boundsOf?{...prev,b:l.b,top:l.top}:prev
   });
   return true
  }};
 window.GenieWhatsApp={request(id,raw){
  const q=JSON.parse(raw);
  let reply={};
  if(q.op==='state'){test.states++;reply={phase:'online',linked:true,rev:test.rev}}
  else if(q.op==='list')reply={chats};
  else if(q.op==='saveDraft')drafts.set(q.jid,q.text);
  else if(q.op==='thread'&&q.checkIDs)reply={blocked:[]};
  else if(q.op==='thread'){
   const chat=chats.find(c=>c.jid===q.jid),number=k=>Number(k.slice(1));
   const end=q.before?number(q.before)-1:12400;
   const count=Math.min(q.phase==='recent'?24:q.phase==='page'?32:80,end-(q.id?number(q.id)-1:0));
   if(q.phase==='recent')test.recent++;
   if(q.phase==='page')test.pages++;
   reply={draft:drafts.get(q.jid),more:end>count,messages:Array.from({length:count},(_,i)=>{
    const n=end-i;
    const text=mixed?(n%3?'שלום טקסט '+n+' ':'New day '+n+' ').repeat(n%14+1):' שלום '+n;
    return {id:'m'+n,kind:'text',at:chat.at-(12400-n)*1000,text:chat.name+text,mine:n%2===1}
   })}
  }else if(q.op==='earlier'||q.op.startsWith('send'))test.unexpected++;
  queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
 }};
}
async function cycle({index,pages}){
 const $=k=>document.getElementById(k),h=$('history'),list=$('contacts'),draft=$('draft');
 const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const check=(ok,msg)=>{if(!ok)throw Error('Cycle '+index+': '+msg)};
 const until=async(test,msg)=>{
  const start=performance.now();
  while(!test()){
   check(performance.now()-start<5000,msg);
   await new Promise(resolve=>requestAnimationFrame(resolve))
  }
 };
 const recent=soak.recent,loaded=soak.pages,scenes=soak.scenes;
 const chat=waChat.rows[index%2?43:1],contact=document.querySelector('[data-contact="'+chat.id+'"]');
 check(contact,'Missing inbox entry');
 list.scrollTop=contact.offsetTop-40;await frame();
 const started=performance.now();
 contact.click();
 const rows=()=>h.querySelectorAll('.post[data-wa-id]');
 await until(()=>rows().length===24,'Expected one recent page');
 const opened=performance.now()-started;
 await until(()=>soak.layer('history'),'Native history missing');
 const settled=performance.now()-started;
 check($('who').textContent.includes(chat.name)&&draft.value===(soak.drafts.get(chat.jid)||''),'Wrong room or draft');
 const scroll=y=>{
  const layer=soak.layer('history');
  if(layer)panelClient.action(layer.id,'scroll',y);
  else h.scrollTop=y
 };
 let drift=0,sharedFrom=0;
 const begin=performance.now();
 for(let i=0;i<pages;i++){
  const first=rows()[0];
  scroll(64);
  const offset=()=>first.getBoundingClientRect().top-h.getBoundingClientRect().top;
  const top=offset();
  await until(()=>soak.pages>loaded+i,'Scroll did not load history');
  await frame();
  if(!sharedFrom&&!soak.layer('history'))sharedFrom=i+1;
  check(first.isConnected,'Page lost its anchor');
  drift=Math.max(drift,Math.abs(offset()-top))
 }
 const paging=performance.now()-begin;
 const posts=rows(),last=posts[posts.length-1];
 check(posts.length===24+32*pages&&[...posts].every((r,i)=>r.dataset.waId==='m'+(12401-posts.length+i)),'Duplicate or missing history');
 check(last.textContent.includes(chat.name)&&drift<2,'Wrong chat or page drift '+drift);
 soak.weak.push({post:new WeakRef(last),contact:new WeakRef(contact)});if(soak.weak.length>32)soak.weak.shift();
 // Verify the non-animated Android path while reading away from the end.
 scroll(Math.floor(h.scrollHeight/2));await frame();
 const reading=h.scrollTop;
 if(index===0&&pages>=12&&CSS.supports('content-visibility','auto')&&CSS.supports('overflow-clip-margin','96px')){
  const measured=h.querySelectorAll('.post[data-measured]');
  check(measured.length>=300,'Deep text was not measured');
  const total=h.scrollHeight,bubble=measured[Math.floor(measured.length/2)].firstElementChild;
  bubble.scrollIntoView({block:'center',behavior:'instant'});await frame();
  const row=bubble.parentNode,paint=()=>getComputedStyle(row).contentVisibility;
  check(paint()==='auto','Skipped rendering is unavailable');
  const top=row.getBoundingClientRect().top;
  chatSelection.nativeHold(bubble);await frame();
  check(row.classList.contains('picked')&&paint()==='visible','Selection highlight was clipped');
  check(Math.abs(row.getBoundingClientRect().top-top)<1,'Selection shifted');
  chatSelection.close();await frame();
  bubble.focus({preventScroll:true});await frame();
  check(paint()==='visible','Focus clipped');bubble.blur();
  row.dataset.jump='';await frame();check(paint()==='visible','Jump outline clipped');delete row.dataset.jump;
  // Compare the exact same mounted rows with and without skipped layout.
  const y=h.scrollTop,style=document.createElement('style');
  style.textContent='#history>.post{content-visibility:visible!important}';document.head.append(style);await frame();
  check(Math.abs(y-h.scrollTop)<2&&Math.abs(total-h.scrollHeight)<2,'Intrinsic sizes changed the scroll range');
  style.remove();await frame();h.scrollTop=reading;await frame()
 }
 // The line uses a stage flag. The panel observer and emoji drawer still
 // need the matching room state on both animated and direct inset changes.
 const checkKeyboard=ime=>{
  const shown=ime>24;
  check($('stage').hasAttribute('data-thread-ime')===shown&&$('glass').classList.contains('typing')===shown,
   'Keyboard state disagrees between line and chat')
 };
 for(const ime of [300,0]){
  deviceInsets(390,900,32,24,ime);await frame();
  checkKeyboard(ime);
  check(Math.abs(h.scrollTop-reading)<2,'Keyboard moved a reader away from their message')
 }
 scroll(h.scrollHeight);await frame();
 const text='draft '+index+' שלום';
 draft.focus({preventScroll:true});draft.value=text;draft.dispatchEvent(new Event('input',{bubbles:true}));
 // Time the synchronous inset handler plus layout at the end of each
 // animation. This includes forced geometry but excludes paint and vsync.
 let imeOpen,imeClose;
 for(const ime of [120,300,150,0]){
  const tracking=ime===120||ime===150,start=performance.now();
  deviceInsets(390,900,32,24,ime,0,0,-1,tracking);
  const gap=h.scrollHeight-h.clientHeight-h.scrollTop;
  const elapsed=performance.now()-start;
  if(!tracking){
   checkKeyboard(ime);
   check(gap<3,'Keyboard lost latest message when settling');
   if(ime)imeOpen=elapsed;else imeClose=elapsed
  }
  await frame();
  check(document.activeElement===draft&&draft.value===text,'Keyboard interrupted editing')
 }
 check(h.scrollHeight-h.clientHeight-h.scrollTop<3,'Keyboard lost latest message');
 draft.blur();
 const states=soak.states;
 deviceEvent('pause','');
 Object.defineProperty(document,'hidden',{value:true,configurable:true});
 document.dispatchEvent(new Event('visibilitychange'));await frame();
 soak.rev++;
 delete document.hidden;
 document.dispatchEvent(new Event('visibilitychange'));deviceEvent('resume','');
 await until(()=>soak.states>states,'No foreground refresh');await frame();
 check(soak.recent===recent+1&&soak.pages===loaded+pages&&rows().length===posts.length,'Unexpected window fetch or reset');
 check(draft.value===text&&last.isConnected,'Resume lost draft or replaced timeline');
 const native=!!soak.layer('history'),closing=performance.now();
 if(index%2)deviceBack();else $('leaveRoom').click();
 await until(()=>!$('glass').classList.contains('thread')&&!rows().length&&soak.layer('contacts'),'Closed history or native inbox missing');
 check(soak.drafts.get(chat.jid)===text,'Draft was not stored');
 check(waChat.rows.every(t=>t.posts.length<=1),'Closed room retained full message data');
 check(!soak.failed&&!soak.unexpected,'Renderer failure or unexpected upstream request');
 return {opened,settled,paging,imeOpen,imeClose,closed:performance.now()-closing,drift,rows:posts.length,sharedFrom,native,scenes:soak.scenes-scenes}
}
async function run(){
 const html=packaged(),url='https://appassets.androidplatform.net/index.html';
 const browser=await chromium.launch({channel:values.chrome?'chrome':undefined,headless:true,args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const cdp=await p.context().newCDPSession(p);
  let error;
  p.on('pageerror',e=>{error??=e});
  await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(fixture,{direction,mixed});
  await p.goto(url);
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await (await p.waitForFunction(()=>window.waChat?.rows.length===48&&!!soak.layer('contacts'),null,{timeout:8000})).dispose();
  await p.evaluate(()=>document.fonts.ready);
  const measure=async after=>{
   // The history retirement timer can remove rows just ahead of the
   // browser’s paint. Let that paint and outstanding observers drain.
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await cdp.send('HeapProfiler.collectGarbage');
   const {documents,nodes,jsEventListeners}=await cdp.send('Memory.getDOMCounters');
   const {usedSize}=await cdp.send('Runtime.getHeapUsage');
   const dom=await p.evaluate(()=>({elements:document.querySelectorAll('*').length,
    probes:soak.weak.length,oldMessages:soak.weak.filter(w=>w.post.deref()?.isConnected===false).length,
    oldContacts:soak.weak.filter(w=>w.contact.deref()?.isConnected===false).length}));
   const snapshot={after,documents,nodes,jsEventListeners,heapKiB:Math.round(usedSize/1024),...dom};
   console.log('After GC',JSON.stringify(snapshot));
   return snapshot
  };
  console.log('Chat soak',JSON.stringify({chromium:browser.version(),direction,mixed,cycles,pages,sample,idleMs:idle}));
  // Warm each room once to include initialization, icon decodes and drafts.
  for(const index of [0,1])await p.evaluate(cycle,{index,pages});
  const baseline=await measure(0),times=[];
  let latest;
  for(let i=1;i<=cycles;i++){
   if(idle)await p.waitForTimeout(idle);
   times.push(await p.evaluate(cycle,{index:i+1,pages}));
   if(error)throw error;
   if(i%sample===0||i===cycles)latest=await measure(i)
  }
  const timings={};
  for(const field of ['opened','settled','paging','imeOpen','imeClose','closed']){
   const values=times.map(t=>t[field]).sort((a,b)=>a-b);
   timings[field]=[.5,.95].map(q=>+values[Math.ceil(values.length*q)-1].toFixed(1))
  }
  const delta={};
  for(const key of ['documents','nodes','jsEventListeners','heapKiB','elements'])delta[key]=latest[key]-baseline[key];
  console.log('Result',JSON.stringify({p50p95Ms:timings,delta,activeRows:times[0].rows,firstSharedPage:times[0].sharedFrom||null,nativeCycles:times.filter(t=>t.native).length,
   maxDriftPx:Math.max(...times.map(t=>t.drift)),maxScenes:Math.max(...times.map(t=>t.scenes))}));
  // Delayed observers or a single reusable row should not be diagnosed as
  // an accumulating leak. Retry after a quiet interval before failing.
  if(latest.oldMessages||latest.oldContacts){
   await p.waitForTimeout(1000);
   const quiet=await measure(cycles);
   assert.ok(quiet.oldMessages<=1,'Closed message rows remain reachable after GC');
   assert.ok(quiet.oldContacts<=1,'Replaced contacts remain reachable after GC')
  }
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
