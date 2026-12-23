// Offline rendering contract. No phone, real project data or external requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
async function check(browser,html,width,height,dir){
 const p=await browser.newPage({viewport:{width,height}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500);
 const url='https://appassets.androidplatform.net/index.html';
 await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(dir=>{
  const at=Math.floor(Date.now()/1000),t=(en,he)=>dir==='rtl'?he:en;
  const row={key:'main',name:'Genie Chat',kind:'Main session',at,step:'Agent activity',active:true,state:'Working',topics:['Audio','Delivery'],checks:2,failed:0,edits:3,queued:0};
  window.packet={v:1,total:6,rows:[row,
   {...row,key:'side',parent:'main',name:t('Telegram message sync','סנכרון הודעות בטלגרם'),kind:'Side chat',step:'File changes',at:at-60,checks:0,topics:['Data & sync','Messaging']},
   {...row,key:'sound',parent:'main',name:t('Voice playback','השמעת קול'),kind:'Agent',at:at-120,step:'Running command',checks:0,edits:0,topics:['Audio','Realtime']},
   {...row,key:'ship',parent:'main',name:t('Android release','הפצת גרסת אנדרואיד'),kind:'Side chat',at:at-300,active:false,needs:true,step:'Failed',state:'Failed',failed:1,topics:['Delivery']},
   {...row,key:'plan',parent:'side',name:t('Offline message history','היסטוריית הודעות ללא חיבור'),kind:'Agent',at:at-720,needs:true,active:false,step:'Completed',state:'Plan only?',checks:0,edits:0,topics:['Data & sync']},
   {...row,key:'extra',name:'<img src=x> Very long synthetic name in another language',needs:false,active:false,step:'Completed',state:'Reported done',failed:2,kind:'Agent',parent:'side',topics:['Design & layout']}]};
  window.allowed=false;window.rev=1;window.released=0;
  window.GenieHost={
   chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'online',linkHealth(){},
   shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},
   orbitDesk(serial,raw){
    const q=JSON.parse(raw);
    const events=window.events??=[];
    let result={ok:true};
    if(q.op!=='read'){
     events.push(q);
     result={ok:true,stage:'Accepted by Codex',client:'unique'}
    }else if(q.view==='room'){
     const r=packet.rows.find(x=>x.key===q.key);
     const items=[{id:1,role:'You',text:t('What changed in the last round?','מה השתנה בסבב האחרון?'),at:at-150},
      {id:2,role:'Action',text:'File change',at:at-61},
      {id:3,role:'Codex',text:t('The list now stays in place as new messages arrive. I’m checking the connection after a restart.','הרשימה נשארת במקום גם כשנכנסות הודעות חדשות. עכשיו אני בודק שהחיבור מתחדש אחרי הפעלה מחדש.'),at:at-60}];
     if(window.synced)items.push({id:4,role:'You',text:'Hello',at,client:'unique'});
     result={title:r.name,kind:r.kind,key:q.key,items,step:r.step,active:r.active,turn:'turn',owner:r.parent,ownerName:'Genie Chat'}
    }else{
     const rows=({features:[['feature','Offline sync','In progress · 72%'],['feature','Voice playback','Needs proof · 100%']],aspects:[['aspect','Audio','9 sessions · 2 active'],['aspect','Messaging','16 sessions · 1 active']],stack:[['stack','Models','4'],['stack','Packages','11']],sessions:[['room','Main','Main session']],feature:[['aspect','Audio','Aspect']],maps:[['map','Audio','Built in']]})[q.view]||[];
     result={title:q.view,items:rows.map(([view,title,meta])=>({view,title,meta,key:'main'})),total:rows.length}
    }
    queueMicrotask(()=>window.genieOrbitReply?.(serial,JSON.stringify(result)))
   },
   projectOrbit(id,open,known){
    if(!id){window.released++;return}
    window.answer=id;
    const ready=window.allowed;
    const result=!ready?{}:!open?{available:true}:{available:true,desk:window.desk===true,revision:rev,snapshot:known===rev?undefined:packet};
    queueMicrotask(()=>window.genieOrbitReceive(id,JSON.stringify(result)))
   }
  }
  window.GenieWhatsApp={request(id,raw){
   const {op}=JSON.parse(raw);
   if(op==='send')throw Error('Unexpected send');
   const reply={state:{phase:'online',linked:true,rev:1},list:{chats:[]}}[op]||{};
   queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
  }}
 },dir);
 try{
  await p.goto(url);
  await p.evaluate(([w,h,d])=>{
   window.deviceInsets(w,h,24,22,0);
   document.getElementById('stage').dir=d;
  },[width,height,dir]);
  async function sample(name){
   assert(await p.locator('.opPage').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'page overflow');
   if(process.env.ORBIT_TEST_DIR){
    await p.waitForTimeout(500);
    await p.screenshot({path:path.join(process.env.ORBIT_TEST_DIR,dir+width+'-'+name+'.png')})
   }
  }
  await p.locator('[data-dock=projects]').click();
  assert.equal(await p.locator('.opCard').count(),0);
  await p.evaluate(()=>{window.allowed=true});
  await p.locator('.opCard').click();
  const rows=p.locator('.opRow');
  await rows.first().waitFor();
  const back=p.locator('#dockPage .titlebar button').first();
  assert.equal(await rows.count(),5);
  assert.equal(await p.locator('.opSource').count(),2);
  await sample('activity');
  await rows.nth(1).locator('.opMain').click();
  assert.equal(await p.locator('.opParent').count(),2);
  await p.locator('.opParent').first().click();
  assert.equal(await rows.count(),3);
  await back.click();
  await rows.first().locator('.opMain').click();
  await p.locator('.opProof').waitFor();
  await sample('detail');
  await p.evaluate(()=>{window.packet.rows[0].checks=9;window.rev++});
  await p.waitForFunction(()=>document.querySelector('.opProof')?.textContent.includes('9'));
  await p.locator('.opTopic').first().click();
  assert.equal(await rows.count(),2);
  await rows.last().locator('.opMain').click();
  await p.locator('.opParent').click();
  assert.equal(await rows.count(),4);
  await back.click();
  assert.equal(await rows.count(),2);
  await p.locator('.opReset').click();
  assert.equal(await rows.count(),5);
  await p.locator('[data-scope=needs]').click();
  assert.equal(await rows.count(),2);
  assert.equal(await p.locator('.opSection').count(),2);
  await rows.last().locator('.opMain').click();
  assert(await p.locator('.opWhy').isVisible());
  await sample('review');
  await p.locator('[data-scope=topics]').click();
  assert.equal(await p.locator('.opGroup').count(),6);
  await sample('topics');
  await p.locator('.opGroup').first().click();
  assert.equal(await rows.count(),2);
  await back.click();
  assert.equal(await p.locator('.opGroup').count(),6);
  await p.locator('[data-scope=all]').click();
  assert.equal(await rows.count(),6);
  assert.equal(await p.locator('.opRow img').count(),0);
  assert((await rows.last().textContent()).includes('<img src=x>'));
  await rows.last().locator('.opMain').click();
  assert((await p.locator('.opProof').textContent()).includes('2'));
  await p.locator('[data-scope=active]').click();
  await p.locator('.opBar .opSearchButton').first().click();
  await p.locator('.opQuery').fill('Design & layout');
  assert.equal(await rows.count(),1);
  await p.locator('.opQuery').fill('Realtime');
  assert.equal(await rows.count(),1);
  await p.locator('.opQuery').fill('');
  await back.click();
  await rows.nth(1).locator('.opMain').click();
  await p.evaluate(()=>{Object.assign(window.packet.rows[1],{state:'Reported done',active:false,checks:12});window.rev++});
  await p.waitForFunction(()=>document.querySelector('.opProof')?.textContent.includes('12'));
  assert.equal(await rows.last().getAttribute('data-key'),'side');
  await p.evaluate(()=>{packet.rows[2].state='Quiet';window.rev++});
  await p.waitForFunction(()=>document.querySelector('.opSummary')?.textContent.startsWith('1 '));
  assert.equal(await rows.filter({has:p.locator('.op-agent')}).count(),1);
  assert.equal(await p.locator('.opRow[data-state=running]').count(),1);
  await p.locator('[data-scope=all]').click();
  await p.evaluate(()=>{
   const copies=Array.from({length:60},(_,i)=>({...packet.rows[5],key:'copy'+i}));
   packet.rows.push(...copies);packet.total=70;window.rev++
  });
  await p.waitForFunction(()=>document.querySelectorAll('.opRow').length===30);
  assert.equal(await p.locator('.opIdentity').count(),25);
  assert((await p.locator('.opLegend').textContent()).includes('70'));
  await p.locator('.opMore').click();
  assert.equal(await rows.count(),60);
  await p.locator('.opBar .opSearchButton').first().click();
  await p.locator('.opQuery').fill('Realtime');
  await p.evaluate(()=>{window.allowed=false});
  await p.waitForFunction(()=>!document.querySelector('.opRow'));
  assert.equal(await p.locator('.opQuery').inputValue(),'');
  await back.click();
  assert(await p.evaluate(()=>window.released>0));
  assert.equal(await p.locator('.opCard').count(),0);
  await p.evaluate(()=>{window.desk=true;window.allowed=true;window.events=[];window.packet.rows.splice(6);window.packet.total=6;Object.assign(packet.rows[1],{active:true,step:'File changes',state:'Working'});packet.rows[2].state='Working'});
  await p.locator('.opCard').click();
  await p.locator('[data-desk=aspects]').waitFor();
  await sample('desk');
  const field=p.locator('.odCompose textarea');
  await rows.first().locator('.opMain').click();
  await field.fill('My draft');
  await back.click();
  await p.locator('[data-key=side] .opMain').click();
  assert.equal(await field.inputValue(),'');
  await sample('conversation');
  await field.fill('Hello');
  assert.equal(await p.evaluate(()=>events.length),0);
  await p.locator('.odSend').click();
  await p.locator('.odPending').waitFor();
  assert.deepEqual(await p.evaluate(()=>events.map(x=>[x.op,x.key,x.text])),[['send','side','Hello']]);
  await p.evaluate(()=>window.synced=true);
  await p.waitForFunction(()=>!document.querySelector('.odPending')&&document.querySelector('.odBody').textContent.includes('Hello'));
  await back.click();
  await rows.first().locator('.opMain').click();
  assert.equal(await field.inputValue(),'My draft');
  await back.click();
  await p.locator('[data-scope=all]').click();
  await p.locator('[data-key=sound] .opMain').click();
  await p.locator('.odOwner').waitFor();
  assert.equal(await field.count(),0);
  await p.locator('.odMenu').click();
  await p.locator('.odRed').click();
  assert.equal(await p.evaluate(()=>events.length),1);
  await p.locator('.odDanger').click();
  await p.waitForFunction(()=>events.length===2);
  assert.deepEqual(await p.evaluate(()=>events.map(x=>[x.op,x.key,x.turn||''])),[['send','side',''],['stop','sound','turn']]);
  await back.click();
  for(const view of ['aspects','features','stack']){
   await p.locator('[data-desk='+view+']').click();
   await p.locator('.odRow').first().waitFor();
   await sample(view);
   await back.click()
  }
  await rows.first().locator('.opMain').click();
  await field.waitFor();
  await p.evaluate(()=>{window.allowed=false});
  await p.waitForFunction(()=>!document.querySelector('.odShell'));
  assert.equal(await p.locator('.odCompose').count(),0);
  assert.deepEqual(errors,[]);
 }catch(e){console.error(errors);throw e}finally{await p.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'orbit-test-'));
 let browser;
 try{
  const out=path.join(tmp,'phone.html');execFileSync(process.execPath,['android/pack.cjs',out]);
  const html=fs.readFileSync(out,'utf8');
  browser=await chromium.launch({channel:process.env.CHROMIUM_CHANNEL||'chrome'});
  for(const [w,h,dir] of [[390,844,'rtl'],[360,780,'ltr'],[320,670,'ltr'],[720,350,'rtl']])await check(browser,html,w,h,dir);
  console.log('Orbit packaged UI passed · access, live revision, evidence, related sessions, status, search, topics, paging, revocation and back');
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
