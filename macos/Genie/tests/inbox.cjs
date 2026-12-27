// Run the settings protocol inside the full Android inbox, with a synthetic host.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const markup=require('../../../src/chat/build.cjs')();
function prepare(){
 window.writes=[];
 window.GenieWhatsApp={request(id,raw){
  const q=JSON.parse(raw);
  if(!['state','list','avatars','avatar','calls','groups','contacts','profile','updates'].includes(q.op))writes.push(q.op);
  const result={
   state:{linked:true,phase:'online',rev:1,account:'a'.repeat(64)},
   list:{chats:[{jid:'15550100001@s.whatsapp.net',name:'Fixture',at:Date.now(),text:'Only on phone',unread:1}]}
  }[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)));
 }};
}
async function exercise(browser,dir){
 const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 await page.route('**/*',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:markup}):route.abort());
 await page.addInitScript(prepare);
 const open=async()=>{
  await page.goto('https://example.invalid/');
  await page.evaluate(dir=>{document.querySelector('#stage').dir=dir;waChat.start()},dir);
  await page.locator('#chatRows .contact[data-contact]').filter({hasText:'Only on phone'}).waitFor();
 };
 await open();
 const scope='facade00-aaaa-bbbb-cccc-dddddddddddd';
 const read=()=>page.evaluate(scope=>genieMacSettings.request(scope),scope);
 const initial=await read();
 assert.ok(initial);
 assert.equal(Object.keys(initial.set).length,21);
 assert.equal(initial.base,0);
 assert.ok(!JSON.stringify(initial).includes('Fixture')&&!JSON.stringify(initial).includes('Only on phone'));
 const fields={...initial.sent,order:initial.sent.order.split(',').reverse().join(','),'dot.whatsapp':'1',unified:initial.sent.unified==='1'?'0':'1'};
 const apply=revision=>page.evaluate(data=>genieMacSettings.apply(btoa(JSON.stringify(data))),{scope,fields,revision,sent:initial.sent});
 assert.ok(await apply(7));
 assert.deepEqual(await read(),{base:7,set:{},sent:fields});
 assert.ok(!await apply(6));
 assert.equal(await page.evaluate(()=>inboxSources.indicator('whatsapp')),true);
 assert.equal(await page.evaluate(()=>chatFeeds.unified),fields.unified==='1');
 await open();
 assert.deepEqual(await read(),{base:7,set:{},sent:fields});
 await page.evaluate(()=>inboxSources.setIndicator('whatsapp',false));
 assert.deepEqual((await read()).set,{'dot.whatsapp':'0'});
 assert.deepEqual(await page.evaluate(()=>writes),[]);
 assert.deepEqual(errors,[]);
 await page.close();
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
 try{for(const dir of ['rtl','ltr'])await exercise(browser,dir)}
 finally{await browser.close()}
 console.log('Full inbox profile import, restart and private field exclusion passed in both directions');
})().catch(e=>{console.error(e);process.exitCode=1});
