// No provider session, contact list, persistent browser profile or real files.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')().replace('const mediaStorage=','const mediaStorage=window.mediaStorage=');
function fixture(owner){
 const at=Date.now()-10000,jid='12345@g.us',account=owner.repeat(64);
 const common={kind:'photo',width:320,height:190,streamMedia:true,thumbRev:123,size:8192,at};
 const messages=[{...common,id:'first',sender:'My contact',mine:false},
  {...common,id:'second',at:at-1000,mine:true,size:2048},
  {kind:'once',id:'private',at:at-2000,text:'Private'}];
 const canvas=document.createElement('canvas');canvas.width=canvas.height=20;
 const jpg=canvas.toDataURL('image/jpeg').split(',')[1];
 window.expected=atob(jpg).length;window.log=[];
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);log.push(q);
  const result=({state:{phase:'online',linked:true,rev:1,account},list:{chats:[{jid,name:'Community',at,group:true,text:'Images'}]},
   thread:{messages},preview:{bytes:jpg,mime:'image/jpeg',source:'embedded'},
   openVisual:{token:'A'.repeat(30)},pollAudio:{status:'ready',size:2048},
   document:{token:'B'.repeat(30),size:2048,filename:'fixture.jpg'},documentSave:{saved:true}})[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }};
 window.genieProviders={telegram:{open(){},paired:()=>true,async request(op,q){
  if(op==='state')return {enabled:true,telegramMedia:true,account:'fixture'};
  if(op==='list')return {chats:[{jid:'-1001',address:'tg:room',name:'Telegram room',group:true,at,text:'Pictures',canSend:true}]};
  if(op==='thread')return {messages:[{id:'10',at,mine:false,text:'',media:{kind:'photo',width:320,height:200,size:2048,token:'900'}}]};
  if(op==='download'){log.push({op:'telegram',thumbnail:!!q.thumbnail});return {error:'cancelled'}}
  return {}
 }}}
}
async function run(browser,dir){
 const p=await browser.newPage({viewport:{width:360,height:760},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.setDefaultTimeout(4500);p.on('pageerror',e=>errors.push(e.message));
 const el=s=>p.locator(s),photos=el('#room .waPreview');
 const label=dir==='ltr'?'Media & storage':'מדיה ואחסון';
 const room=()=>el('#chatRows .contact').filter({hasText:'Community'}).tap();
 const close=()=>el('#chatInfo .infoBar button').first().tap();
 const select=async key=>{
  await el(key).tap();await el('#menu button').filter({hasText:label}).tap();await el('.msCard').first().waitFor()
 };
 const counts=op=>p.evaluate(op=>log.filter(q=>q.op===op).length,op);
 const fits=async()=>assert(await p.evaluate(()=>[...document.querySelectorAll('.msPanel,.msCard')].every(c=>c.scrollWidth<=c.clientWidth+1)));
 const capture=async key=>{if(process.env.GENIE_MEDIA_PREVIEW)await p.screenshot({path:process.env.GENIE_MEDIA_PREVIEW+'/'+key+dir+'.png'})};
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
  await p.addInitScript(fixture,'a');
  const start=async()=>{
   await p.goto('https://example.invalid/');await p.evaluate(dir=>{document.querySelector('#stage').dir=dir;waChat.start()},dir);
   await el('#chatRows .contact').first().waitFor()
  };
  await start();await select('#inboxMore');await fits();await capture('overview');
  const groups=el('.msDetails');
  for(const i of [1,3]){
   await groups.nth(i).locator('summary').tap();await fits();
   await groups.nth(i).locator('button[value=tap]').tap()
  }
  await close();await start();await room();await photos.first().waitFor();
  await el('#room .waNoPreview').first().waitFor();
  assert.equal(await counts('preview'),0);
  await select('#roomMore');await fits();await capture('chat');
  const picks=el('.msPick');
  assert.equal(await picks.count(),2);
  assert.equal(await picks.first().getAttribute('aria-pressed'),'false');
  assert.equal(await picks.last().getAttribute('aria-pressed'),'true');
  assert.equal(await counts('openVisual'),0);
  await el('.msFile .msAction').tap();await p.waitForFunction(()=>log.some(q=>q.op==='closeAudio'));
  assert.equal(await counts('documentSave'),1);
  assert.equal(await counts('played'),0);
  await picks.first().tap();await close();await select('#roomMore');
  assert.equal(await picks.first().getAttribute('aria-pressed'),'true');
  await el('.msCard').last().locator(':scope > .msAction').tap();
  assert.equal(await picks.first().getAttribute('aria-pressed'),'false');
  await el('.msOption').first().locator('button[value=mine]').tap();
  await close();await p.waitForFunction(()=>waChat.previewBytes()>0);
  assert.deepEqual(await p.evaluate(()=>log.filter(q=>q.op==='preview').map(q=>q.id)),['second']);
  assert(await p.evaluate(()=>waChat.previewBytes()===expected));
  await el('#leaveRoom').tap();
  await select('#inboxMore');
  await el('.msMeter button').tap();assert.equal(await p.evaluate(()=>waChat.previewBytes()),0);
  await el('.msOption button[value=off]').tap();
  assert(!await p.evaluate(()=>mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'photo',size:100})));
  await el('.msOption button[value=wifi]').tap();
  assert(await p.evaluate(()=>mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'photo',size:100})===(navigator.connection?.type==='wifi')));
  await el('.msOption').nth(1).locator('button').first().tap();
  await el('.msOption button[value=minute]').tap();
  assert.equal(await p.evaluate(()=>mediaStorage.lifetime()),60000);
  await el('.msOption button[value="524288"]').tap();
  assert(await p.evaluate(()=>!mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'photo',size:600000})&&
   !mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'file'})&&mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'photo',size:1000})));
  await el('.msTypes button').first().tap();
  assert(await p.evaluate(()=>!mediaStorage.whatsapp('1@s.whatsapp.net',{kind:'photo',size:1000})));
  await el('.msTypes button').first().tap();await close();
  await el('#sourceStrip [data-inbox-source=telegram]').tap();
  await el('#chatRows .contact').filter({hasText:'Telegram room'}).tap();
  await photos.first().waitFor();await select('#roomMore');await fits();await close();
  assert.equal(await counts('telegram'),0);
  await photos.first().tap();await p.waitForFunction(()=>log.some(q=>q.op==='telegram'&&!q.thumbnail));
  assert.equal(await counts('telegram'),1);
  assert(!await p.evaluate(()=>localStorage.getItem('genie.media.preferences.v1').includes('My contact')));
  assert.deepEqual(errors,[])
 }catch(e){console.error(errors,await el('#chatInfo').innerText({timeout:500}).catch(()=>''));throw e}
 finally{await p.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{for(const dir of ['ltr','rtl'])await run(browser,dir)}finally{await browser.close()}
 console.log('Media controls passed in both directions, including preview requests, explicit opens and authenticated save flow')
})().catch(e=>{console.error(e);process.exitCode=1})
