// Offline Android UI. Every event and audio byte comes from the fixture below.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const origin='https://appassets.androidplatform.net',index=origin+'/index.html';

function silence(seconds){
 const n=seconds*32000,buf=Buffer.alloc(44+n);
 buf.write('RIFF');buf.writeUInt32LE(36+n,4);buf.write('WAVEfmt ',8);buf.writeUInt32LE(16,16);
 buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(16000,24);
 buf.writeUInt32LE(32000,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);
 buf.write('data',36);buf.writeUInt32LE(n,40);
 return buf
}
function fixture(){
 window.GenieHost={
  callRecAutoAvailable:()=>true,callRecRepeatAvailable:()=>true,openCalls(){window.wrongRoute=true},storyEnabled:()=>false,story(){},pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,
  selected:()=>false,paired:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,
  sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
 };
 window.statusAt=[];window.ops=[];window.phase='idle';window.rows=[];window.failures={};
 const now=Date.now(),day=86400000;
 let repeat=false,automatic=false,serial=1;
 function add(n,title,note,at,duration,source){
  rows.push({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),title,note,at,duration,
   source,bytes:duration*32000,silent:n===2,imported:source==='import',starred:false})
 }
 window.callSaved=()=>{
  add(++serial+10,'Cellular '+serial,'',Date.now()+serial,21,'mic');
  phase='armed'
 };
 window.GenieHost.callRec=raw=>{
  const {request,op,...args}=JSON.parse(raw);
  ops.push({op,...args});
  const item=rows.find(r=>r.id===args.id);
  let data={ok:true};
  if(failures[op]){data={error:failures[op]};delete failures[op]}
  else switch(op){
   case 'status':statusAt.push(performance.now());data.capture={phase,playbackAllowed:phase==='armed',duration:12100,level:57,source:window.audioSource||'mic',repeat,automatic,ready:automatic&&phase!=='idle',
    cellular:!window.noSim,id:String(serial),until:repeat&&!automatic?now+8*3600000:0};break;
   case 'list':{
    if(args.links)data.linked=rows.filter(r=>args.links.includes(r.recordingKey));
    const found=rows.filter(r=>(!args.starred||r.starred)&&(r.title+' '+r.note).includes(args.query));
    found.sort((a,b)=>args.sort==='duration'?b.duration-a.duration:args.sort==='oldest'?a.at-b.at:b.at-a.at);
    data.items=found.slice(args.offset,args.offset+2);data.total=found.length;break
   }
   case 'start':
    repeat=args.repeat===true;automatic=args.persistent===true;phase=args.nextCall?'armed':'recording';
    if(repeat&&!document.querySelector('.crPrompt[data-repeat=true]'))window.wrongRoute=true;
    break;
   case 'stop':
    if(phase==='recording')add(1,'Demo <b>one</b>','',now,12,'mic');
    repeat=automatic=false;phase='idle';break;
   case 'import':
    add(2,'ישן','בדיקה',now-day*12,3661,'import');
    add(3,'Clip','',now-day*2,3,'import');
    data.count=2;data.skipped=1;break;
   case 'edit':Object.assign(item,args);break;
   case 'delete':rows.splice(rows.indexOf(item),1);break;
   case 'share':data={error:'cancelled'};break;
   case 'play':data.url=window.badURL||'https://appassets.androidplatform.net/callrec/'+item.id;break;
   default:window.wrongRoute=true;data={error:'unsupported'}
  }
  const result=structuredClone(data);
  setTimeout(()=>genieCallRec(request,result),op==='play'&&window.delayPlay?300:5)
 }
}
async function test(browser,html,dir,width,height){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 const errors=[],blocked=[],audio=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5500);
 await p.route('**/*',route=>{
  const r=route.request(),url=r.url();
  if(url===index&&r.resourceType()==='document')return route.fulfill({contentType:'text/html',body:html});
  if(r.method()==='GET'&&r.resourceType()==='media'&&url.startsWith(origin+'/callrec/')){
   audio.push(url);
   const clip=silence(12),start=Number(/^bytes=(\d+)-/.exec(r.headers().range)?.[1]||0);
   return route.fulfill({status:206,contentType:'audio/wav',headers:{
    'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+(clip.length-1)+'/'+clip.length
   },body:clip.subarray(start)})
  }
  blocked.push(url);return route.abort()
 });
 await p.addInitScript(fixture);
 const q=s=>p.locator(s),tap=s=>q(s).tap(),back='#dockPage .titlebar button.next',dock='[data-dock=calls]';
 const shot=async name=>{
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'callrec-'+name+'-'+dir+'.png')})
 };
 const events=op=>p.evaluate(op=>ops.filter(r=>r.op===op),op);
 const layout=async()=>{
  const over=await q('#dockPage,.crBar,.crRow,.crPrompt,.crFilters,.crPlayer,.crButtons,.crLibrary').evaluateAll(
   all=>all.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className));
  assert.deepEqual(over,[])
 };
 const fail=(op,reason)=>p.evaluate(([k,v])=>failures[k]=v,[op,reason]);
 const hasError=()=>q('.crError:not(:empty)').waitFor();
 const saved=q('.crItem').filter({hasText:'Demo'});
 try{
  await p.goto(index);
  await p.evaluate(([d,w,h])=>{deviceInsets(w,h,26,23,0);document.querySelector('#stage').dir=d},[dir,width,height]);
  await tap(dock);await q('.crRecord').waitFor();
  assert.equal(await q('.crBar').count(),1);
  assert.equal(await q('.callRow').count(),0); // Unlinked devices must not show demo calls.
  assert.equal(await q('.crRecord').getAttribute('aria-label'),dir==='rtl'?'הקלטה ידנית':'Record manually');
  await layout();await shot('calls');
  await tap(dock);
  await q('.crRecord').evaluate(b=>b.click());
  assert.equal(await q('.crPrompt').count(),0);
  await tap('.crRecord');await q('.crEmpty').waitFor();await q('.crPrompt').waitFor();
  await layout();await shot('prompt');
  assert.equal(await p.evaluate(()=>window.genieRecVisible()),true);
  const beforeOverlay=(await events('status')).length;
  await p.evaluate(()=>document.querySelector('#stage').dataset.waScreen='calling');
  assert.equal(await p.evaluate(()=>window.genieRecVisible()),false);
  await p.evaluate(()=>document.querySelector('#stage').removeAttribute('data-wa-screen'));
  await p.waitForFunction(n=>statusAt.length>n,beforeOverlay);
  assert.equal(await p.evaluate(()=>window.genieRecVisible()),true);
  assert.deepEqual(await events('start'),[]);
  await tap('.crCancel');
  // A UI update on an older host must never offer an unsupported scope.
  await p.evaluate(()=>delete GenieHost.callRecRepeatAvailable);
  await tap('.crArm');await q('.crPrompt').waitFor();assert.equal(await q('.crRepeat').count(),0);
  await tap('.crCancel');await p.evaluate(()=>GenieHost.callRecRepeatAvailable=()=>true);
  await tap('.crArm');await q('.crPrompt').waitFor();
  assert.equal(await q('.crSingle').getAttribute('aria-pressed'),'true');
  await tap('.crRepeat');await q('.crPrompt[data-repeat=true]').waitFor();
  assert.equal(await q('.crRepeat').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await events('start'),[]);
  await layout();await shot('repeat');
  await tap('.crCancel');await tap('.crArm');
  assert.equal(await q('.crPrompt').getAttribute('data-repeat'),null);
  assert.equal(await q('.crSingle').getAttribute('aria-pressed'),'true');
  await tap('.crRepeat');await tap('.crSingle');
  assert.equal(await q('.crPrompt').getAttribute('data-repeat'),null);
  await tap('.crStart');await q('.crBar[data-phase=armed]').waitFor();
  assert.deepEqual(await events('start'),[{op:'start',nextCall:true}]);
  await tap('.crStop');await q('.crBar[data-phase=idle]').waitFor();
  await fail('start','permission');await tap('.crRecord');await hasError();
  assert.deepEqual(await events('start'),[{op:'start',nextCall:true},{op:'start',nextCall:false}]);
  await tap('.crRecord');await q('.crBar[data-phase=recording]').waitFor();
  assert.equal(await q('.crClock').innerText(),'0:12');
  await layout();await shot('live');
  // Resuming repeatedly must leave just one poller. Detaching a view stops its timers.
  await p.evaluate(()=>{
   for(let i=0;i<3;i++)document.dispatchEvent(new Event('visibilitychange'));
   statusAt.length=0
  });
  await p.waitForFunction(()=>statusAt.length>=2);
  const times=await p.evaluate(()=>statusAt);
  assert(times.slice(1).every((t,i)=>t-times[i]>=200));
  await tap('[data-dock=chat]');
  assert.equal(await p.evaluate(()=>window.genieRecVisible()),false);
  const paused=(await events('status')).length;
  await p.waitForTimeout(450);
  assert.equal((await events('status')).length,paused);
  await tap(dock);await q('.crBar[data-phase=recording]').waitFor();
  await tap('.crOpen');await q('.crBar[data-phase=recording]').waitFor();
  await tap('.crStop');await saved.waitFor();
  assert.equal(await p.evaluate(()=>window.genieRecVisible()),true);
  assert.equal(await q('.crItem b').count(),0);
  assert.equal(await q('.crDuration').first().innerText(),'0:12');
  // A cancelled system picker leaves the list and its state unchanged.
  await fail('import','cancelled');await tap('.crImport');await q('.crImport:enabled').waitFor();
  assert.equal(await q('.crError').innerText(),'');
  assert.equal(await q('.crItem').count(),1);
  await tap('.crImport');await q('.crResult').waitFor();await tap('.crMore');
  await q('.crOlder').waitFor();assert.equal(await q('.crOlder[open]').count(),0);
  assert.equal(await q('.crItem:visible').count(),2);
  await tap('.crOlder summary');await q('.crOlder .crItem').waitFor();
  assert.equal(await q('.crOlder .crDuration').innerText(),'1:01:01');
  await layout();await shot('library');
  await q('.crSearch').fill('בדיקה');await q('.crMore,.crOlder').first().waitFor({state:'detached'});
  assert.equal(await q('.crItem').count(),1);
  await tap('.crItem');await q('.crSilent').waitFor();await tap(back);
  assert.equal(await q('.crSearch').inputValue(),'בדיקה');
  await p.evaluate(()=>{rows.find(r=>r.note==='בדיקה').title='Updated';document.dispatchEvent(new Event('visibilitychange'))});
  await q('.crItem').filter({hasText:'Updated'}).waitFor();
  assert.equal(await q('.crSearch').inputValue(),'בדיקה');
  await p.evaluate(()=>{rows.find(r=>r.note==='בדיקה').title='ישן'});
  await q('.crSearch').fill('');await saved.waitFor();
  await q('.crSort').selectOption('oldest');await q('.crItem').filter({hasText:'ישן'}).waitFor();
  assert((await q('.crItem').first().innerText()).includes('ישן'));
  await q('.crSort').selectOption('newest');await saved.waitFor();
  await q('.crRow .crStar').first().tap();await q('.crStar[aria-pressed=true]').waitFor();
  await tap('.crFilter');await q('.crMore').waitFor({state:'detached'});
  assert.equal(await q('.crItem').count(),1);
  await saved.tap();await q('.crPlayer').waitFor();
  assert.deepEqual(await events('play'),[]);
  await tap('.crEdit');await q('.crTitle').fill('Discarded');await tap('.crCancel');
  assert.equal(await q('.crPlayer h3').innerText(),'Demo <b>one</b>');
  await tap('.crEdit');await q('.crTitle').fill('  שלום  ');await q('.crNote').fill('One <img>');await tap('.crSave');
  await q('.crMemo').waitFor();
  assert.equal(await q('.crPlayer h3').innerText(),'שלום');
  assert.equal(await q('.crMemo').innerText(),'One <img>');
  assert.equal(await q('.crMemo img').count(),0);
  await layout();await shot('detail');
  // No external player, escaped host path, preloading or repeated URL borrows.
  await p.evaluate(()=>window.badURL='https://appassets.androidplatform.net/callrec/../other');
  await tap('.crPlay');await hasError();assert.deepEqual(audio,[]);
  await p.evaluate(()=>window.badURL='');await tap('.crPlay');
  await q('.crSeek:enabled').waitFor();
  const play=dir==='rtl'?'השמעה':'Play',pause=dir==='rtl'?'השהיה':'Pause';
  await tap('.crPlay[aria-label="'+pause+'"]');await q('.crPlay[aria-label="'+play+'"]').waitFor();
  await tap('.crSpeed');assert.equal(await q('.crSpeed').innerText(),'1.25×');
  await q('.crSeek').press('Home');await tap('.crAhead');
  await p.waitForFunction(()=>+document.querySelector('.crSeek').value>=10);
  await tap('.crJump:not(.crAhead)');await p.waitForFunction(()=>+document.querySelector('.crSeek').value<1);
  assert.equal((await events('play')).length,2);assert(audio.length);
  assert.deepEqual(await events('share'),[]);await tap('.crShare');await q('.crShare:enabled').waitFor();
  assert.equal((await events('share')).length,1);assert.equal(await q('.crError').innerText(),'');
  await tap('.crDelete');await tap('.crCancel');
  assert.deepEqual(await events('delete'),[]);
  await tap('.crDelete');await fail('list','storage');await tap('.crConfirm');
  await hasError();await tap('.crMore');await q('.crEmpty').waitFor();
  assert.equal(await q('.crError').innerText(),'');
  await tap('.crFilter');await q('.crOlder').waitFor();
  assert.equal(await q('.crItem').count(),2);
  // End one call and miss another entirely while still armed. Both
  // completed recordings must appear without leaving the library.
  await tap('.crArm');await tap('.crRepeat');await tap('.crStart');
  await q('.crBar[data-repeat][data-phase=armed]').waitFor();
  assert.deepEqual((await events('start')).at(-1),{op:'start',nextCall:true,repeat:true});
  assert.equal(await q('.crStop').innerText(),dir==='rtl'?'סיום הסבב':'End session');
  await layout();await shot('waiting');
  await p.evaluate(()=>{phase='recording';document.dispatchEvent(new Event('visibilitychange'))});
  await q('.crBar[data-repeat][data-phase=recording]').waitFor();
  await layout();await shot('repeat-live');
  await p.evaluate(()=>callSaved());await q('.crItem').filter({hasText:'Cellular 2'}).waitFor();
  await p.evaluate(()=>callSaved());await q('.crItem').filter({hasText:'Cellular 3'}).waitFor();
  await tap('.crStop');await q('.crBar[data-phase=idle]').waitFor();
  assert.equal(await q('.crBar[data-repeat]').count(),0);
  await tap('.crArm');assert.equal(await q('.crRepeat').getAttribute('aria-pressed'),'false');
  await tap('.crCancel');
  const actions=await p.evaluate(()=>ops.filter(o=>!['status','list'].includes(o.op)).map(o=>o.op));
  assert.deepEqual(actions,['start','stop','start','start','stop','import','import','edit','edit','play','play','share','delete','start','stop']);
  assert(!await p.evaluate(()=>window.wrongRoute));
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
  console.log('CallRec',dir,width,'offline controls, consent, timer, library, audio, edit and delete passed')
 }catch(e){console.error(dir,errors,blocked,await p.evaluate(()=>ops.slice(-5)));await shot('error');throw e}
 finally{await p.close()}
}
if(require.main!==module)module.exports={fixture,silence};
else (async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-callrec-ui-'));
 let browser;
 try{
  const file=path.join(tmp,'index.html');execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');browser=await chromium.launch({channel:'chrome'});
  await test(browser,html,'rtl',390,865);
  await test(browser,html,'ltr',320,720)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
