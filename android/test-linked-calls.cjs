// Packaged UI only. All bridge results are synthetic, including cancelled dials.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
async function test(browser,html,dir,width,height){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4800);
 await p.route('**/*',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.abort());
 await p.addInitScript(()=>{
  window.GenieHost={
   openCalls(){window.phoneOpened=true},storyEnabled:()=>false,story(){},pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,
   selected:()=>false,paired:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,
   sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
  };
  const at=new Date().setHours(12,0,0,0);
  const a={name:'A <b>One</b>',jid:'first@example',at},b={name:'Lakeside',jid:'team@g.us',group:true,at:at-1000};
  const stranger={name:'Unknown',jid:'unknown@example',known:false};
  window.ops=[];window.log=[
   {...a,at:at-60000,seconds:3661,direction:'incoming'},
   {...b,at:at-90000,seconds:66,direction:'outgoing'},
   {...a,direction:'missed'},
   {...a,at:at-120000,direction:'declined'},
   {...a,at:at-180000,direction:'outgoing'},
   {...stranger,at:at-400000,direction:'missed'},
   {...a,at:at-86400000,seconds:20,direction:'outgoing'}
  ];
  window.GenieWhatsApp={request:(id,json)=>{
   const r=JSON.parse(json);ops.push(r);
   let result={};
   switch(r.op){
    case 'state':result={phase:'online',linked:true,rev:1};break;
    case 'calls':{
     const rows=r.flag?log.filter(e=>e.direction==='missed'):log,start=r.offset||0;
     result=window.failLog?{error:'unavailable'}:{calls:rows.slice(start,start+100),more:rows.length>start+100};break
    }
    case 'list':result={chats:[a,b]};break;
    case 'group':result={members:[],version:'v1'};break;
    case 'thread':result={messages:[{id:'a',text:'Synthetic',at,kind:'text'}]};break;
    case 'dial':result={error:'cancelled'};break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(result)),8)
  }}
 });
 const q=s=>p.locator(s),filter=key=>q('[data-log-filter="'+key+'"]');
 const recent=q('.waLog > .callRow .recent'),back=q('#dockPage .titlebar button.next');
 const attempts=q('.logAttempt'),dock=q('[data-dock=calls]');
 const screenshot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(420);await p.screenshot({path:path.join(process.env.SHOTS,name+'-'+dir+'.png')})}};
 const dials=()=>p.evaluate(()=>ops.filter(r=>r.op==='dial'||r.op==='dialGroup'));
 const fits=()=>q('.waLog,.logFilters,.logAttempt,.logCard,.waLog .callRow').evaluateAll(nodes=>nodes.length&&nodes.every(el=>el.scrollWidth<=el.clientWidth+1));
 try{
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(([d,w,h])=>{deviceInsets(w,h,26,23,0);document.querySelector('#stage').dir=d},[dir,width,height]);
  await q('#chatRows .contact').first().waitFor();await dock.tap();await recent.first().waitFor();
  await q('#dockPage .phoneDialer').tap();
  assert.equal(await p.evaluate(()=>window.phoneOpened),true);
  assert.equal((await dials()).length,0);
  assert.equal(await recent.count(),4);assert.equal(await recent.first().locator('.logCount').textContent(),'×4');
  assert.equal(await recent.first().locator('strong').innerText(),'A <b>One</b>');
  assert.equal(await q('.waLog b').count(),0);assert(await fits());
  await screenshot('linked-log');
  await filter('missed').tap();await q('.logDirectory').waitFor({state:'detached'});await recent.first().waitFor();
  assert.equal(await recent.count(),2);assert.equal(await q('.waLog > .callRow .callToChat').count(),1);
  await recent.last().tap();await q('.logCard').waitFor();
  assert.equal(await attempts.count(),1);assert.equal(await q('.logCard button').count(),0);
  await back.tap();await filter('missed').waitFor();assert.equal(await filter('missed').getAttribute('aria-pressed'),'true');
  await recent.first().tap();await attempts.first().waitFor();
  assert.equal(await attempts.count(),5);
  assert.deepEqual(await q('.logAttempt .logStatus').evaluateAll(rows=>rows.map(e=>e.classList[1])),['missed','incoming','declined','outgoing','outgoing']);
  assert.deepEqual(await q('.logAttempt bdi').allTextContents(),['1:01:01','0:20']);
  assert.deepEqual((await q('.logAttempt time').allTextContents()).slice(0,2),['12:00','11:59']);
  assert.equal(await q('.waLog .pageSection').count(),2);assert(await fits());
  await screenshot('linked-calls-detail');
  assert.deepEqual(await dials(),[]);
  assert(!await p.evaluate(()=>ops.some(r=>r.op==='thread'||r.jid==='unknown@example')));
  await q('.logCallback').tap();await p.waitForFunction(()=>ops.some(r=>r.op==='dial'));
  assert.deepEqual(await dials(),[{op:'dial',jid:'first@example',name:'A <b>One</b>'}]);
  await q('.logChat').tap();await q('#history .post .bubble').first().waitFor();
  assert.equal(await p.evaluate(()=>ops.find(x=>x.op==='thread')?.jid),'first@example');
  await q('#leaveRoom').click();await dock.tap();await filter('contacts').tap();
  await q('.logDirectory .callRow').first().waitFor();assert.equal(await recent.count(),0);
  await q('.logDirectory .callToChat').last().tap();await q('.waConference').waitFor();
  assert.equal((await dials()).length,1);await q('.waConference .ngText').click();
  await filter('all').tap();await recent.first().waitFor();
  await recent.last().tap();await attempts.first().waitFor();
  assert.equal(await attempts.last().getAttribute('aria-current'),'true');
  await back.tap();await recent.first().waitFor();
  await p.evaluate(()=>window.log=[]);
  await recent.first().tap();await q('.logEmpty').waitFor();assert.equal(await q('.logCard button').count(),0);
  await back.tap();await filter('missed').tap();await q('.logEmpty').waitFor();
  assert.equal(await recent.count(),0);
  await p.evaluate(()=>window.failLog=true);await q('[data-dock=chat]').tap();await dock.tap();
  await q('.waLog .waLoad').waitFor();
  await p.evaluate(()=>window.failLog=false);await q('.waLog .waLoad').tap();await filter('missed').waitFor();
  assert.equal((await dials()).length,1);
  // No missed calls in the latest hundred. Query across the whole log,
  // then page the filtered results and switch back to the original view.
  await p.evaluate(()=>{
   const now=new Date().setHours(12,0,0,0);
   window.log=Array.from({length:201},(_,i)=>({jid:'team@g.us',name:'Lakeside',at:now-1000*i,
    direction:i<100?'incoming':'missed',seconds:i<100?12:0}))
  });
  await filter('all').tap();await recent.first().waitFor();
  assert.equal(await recent.first().locator('.logCount').textContent(),'×100');
  await filter('missed').tap();await recent.first().waitFor();
  assert(await p.evaluate(()=>ops.filter(r=>r.op==='calls').at(-1).flag));
  await q('.waLog > .waLoad').tap();
  await p.waitForFunction(()=>document.querySelector('.waLog .logCount')?.textContent==='×101');
  assert(await p.evaluate(()=>ops.some(r=>r.op==='calls'&&r.offset===100&&r.flag)));
  await filter('all').tap();await recent.first().waitFor();
  assert.equal(await recent.first().locator('.logCount').textContent(),'×100');
  assert(await p.evaluate(()=>!ops.filter(r=>r.op==='calls').at(-1).flag));
  assert.deepEqual(errors,[]);
  console.log('Linked calls',dir,width,'grouping, missed, timeline, unknown, chat, cancelled callback, groups and retry passed')
 }catch(error){
  console.error(errors);await screenshot('linked-calls-error');throw error
 }finally{await p.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-linked-calls-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');browser=await chromium.launch({channel:'chrome'});
  await test(browser,html,'rtl',390,900);
  await test(browser,html,'ltr',320,700)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
