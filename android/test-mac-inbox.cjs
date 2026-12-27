// Run the settings protocol inside the full Android inbox, with a synthetic host.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const markup=require('../src/chat/build.cjs')();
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
 await page.evaluate(()=>{
  window.opens=0;
  window.directory={
   id:'a'.repeat(32),devices:[
    {id:'a'.repeat(32),kind:'android',name:'Do not show'},
    {id:'b'.repeat(32),kind:'mac',name:'Studio',lastSeen:Date.now(),services:[
      {id:'telegram',state:'active',account:'Work'},{id:'gmail',state:'action',account:'hidden@example.invalid'},{id:'whatsapp',state:'syncing'}]},
    {id:'c'.repeat(32),kind:'android',name:'Pixel',lastSeen:Date.now()-200000,services:[{id:'sms',state:'active'}]},
    {id:'d'.repeat(32),kind:'android',name:'Pixel',lastSeen:Date.now(),services:[{id:'gmail',state:'active',account:'Account 2'}]},
    {id:'e'.repeat(32),kind:'iphone',name:'iPhone',lastSeen:Date.now(),services:[{id:'invalid',state:'active'}]}
   ]};
  window.GenieHost={manageMac:()=>opens++,hasMacViewer:()=>false,deviceDirectory:()=>JSON.stringify(directory)}
 });
 const el=s=>page.locator('#chatInfo '+s);
 const show=async()=>{
  await page.locator('#sourceGridKey').tap();await page.locator('#sourceGridManage').tap();
  await el('.directoryEntry').tap();await el('.directoryCard').first().waitFor()
 };
 await show();
 assert.deepEqual(await page.evaluate(()=>window.genieLocalServices()),[{id:'whatsapp',state:'active'}]);
 assert.equal(await el('.directoryCard').count(),5);
 const contents=await el('.deviceDirectory').innerText();
 assert(!/Fixture|Do not show|hidden@|invalid|Only on phone/.test(contents));
 assert(contents.includes('Pixel · 2'));
 assert.equal(await el('.directoryState[data-state=stale]').count(),1);
 assert.equal(await el('.directoryState[data-state=active]').count(),3);
 assert.equal(await el('.deviceDirectory').evaluate(e=>e.scrollWidth<=e.clientWidth),true);
 // Android removes the current device before merging independent Mac links.
 await page.evaluate(()=>{directory.devices.shift();delete directory.id});
 await el('.directoryTabs button').last().tap();
 assert.equal(await el('.directoryCard').count(),4);
 assert.equal(await el('.directoryCard').first().locator('.directoryLine').count(),2);
 assert.equal(await page.evaluate(()=>opens),0);
 await el('.directoryActions button').first().tap();
 assert.equal(await page.evaluate(()=>opens),1);
 await el('.infoBar button').tap();
 await page.evaluate(()=>delete window.GenieHost);
 await el('.directoryEntry').tap();
 assert.equal(await el('.directoryCard').count(),1);
 assert.equal(await el('.directoryHere').count(),1);
 const summary=await page.evaluate(async()=>{
  const prior=genieProviders.telegram;
  try{
   genieProviders.telegram={paired:()=>true,request:async op=>op==='state'?
    {enabled:true,account:'local-secret',alias:'private@example.invalid',viaComputer:true}:{chats:[]}};
   await chatFeeds.changed('telegram');
   return genieLocalServices().find(s=>s.id==='telegram')
  }finally{genieProviders.telegram=prior;chatFeeds.drop('telegram')}
 });
 assert.deepEqual(summary,{id:'telegram',state:'dependent'});
 await el('.infoBar button').tap();
 // Optional web route, backed entirely by controlled fixtures. A scan must
 // never open a URL or compare until the user presses Compare.
 await page.evaluate(()=>{
  window.events=[];
  const view={devices:[{id:'f'.repeat(32),name:'Desktop',kind:'mac',lastSeen:Date.now(),services:[]}],links:[]};
  window.genieWebDirectory={
   state:()=>view,
   async compare(raw){if(!/^GENIE-MAC-V3 [fb]{64} e{64}$/.test(raw))throw Error();events.push('compare');return '123456'},
   async confirm(){events.push('confirm');view.links=[{ref:'b'.repeat(32),name:'Desktop'}]},
   cancel(){events.push('cancel')},
   async unlink(ref){events.push('unlink');view.links=[];view.devices=[]}
  };
  {
   const native=document.querySelector('#stage').dir==='rtl';
   const qr=class{
    static async getSupportedFormats(){return ['qr_code']}
    async detect(){return [{rawValue:'GENIE-MAC-V3 '+'f'.repeat(64)+' '+'e'.repeat(64)}]}
   };
   window.BarcodeDetector=native?qr:undefined;
   window.genieWebDirectory.localDetector=async()=>{events.push('local');return new qr()};
   Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async({audio})=>{
    if(audio!==false)throw Error('audio');
    events.push('start');return {getTracks:()=>[{stop:()=>events.push('stop')}]}
   }}});
   Object.defineProperty(HTMLVideoElement.prototype,'srcObject',{set(){}});
   HTMLVideoElement.prototype.play=async()=>{}
  }
 });
 await el('.directoryEntry').tap();
 assert.equal(await el('.directoryCard').count(),2);
 await el('.directoryEntry').tap();
 const field=el('.directoryPair input'),compare=el('.directoryCompare');
 const code='GENIE-MAC-V3 '+'b'.repeat(64)+' '+'e'.repeat(64);
 for(const bad of [code.slice(1),code.toUpperCase(),code+'?x',code+'#x',code+' ',code.replace('V3','V2'),'genie-mac://connect/v2/'+'b'.repeat(64)]){
  await field.fill(bad);assert(await compare.isDisabled())
 }
 assert.deepEqual(await page.evaluate(()=>events),[]);
 await el('.directoryScan').tap();
 await el('.directoryCompare:enabled').waitFor();
 assert.deepEqual(await page.evaluate(()=>events),dir==='rtl'?['start','stop']:['start','local','stop']);
 assert.equal(await field.inputValue(),'');
 await compare.tap();
 assert.equal(await el('.directoryDigits').innerText(),'123456');
 assert.ok(await field.inputValue());
 assert.ok(await el('.directoryConfirm').isEnabled());
 assert.doesNotMatch(await el('.directoryPair').innerText(),/approve on the Mac|אשרו במק/i);
 for(const invalid of ['','a@b','a'.repeat(41),'a\u202Eb']){
  await field.fill(invalid);assert(await el('.directoryConfirm').isDisabled())
 }
 assert.deepEqual(await page.evaluate(()=>events.filter(x=>['compare','confirm'].includes(x))),['compare']);
 await field.fill('Phone');await el('.directoryConfirm').tap();
 await el('.directoryEntry').tap();
 await el('.directoryUnlink').tap();
 assert.equal(await page.evaluate(()=>events.includes('unlink')),false);
 await el('.directoryUnlink').tap();
 assert.equal(await page.evaluate(()=>events.includes('unlink')),true);
 await field.fill(code);await compare.tap();
 await el('.infoBar button').tap();
 assert.equal(await page.evaluate(()=>events.at(-1)),'cancel');
 assert.equal(await page.evaluate(()=>events.filter(x=>x==='confirm').length),1);
 await page.evaluate(()=>delete window.genieWebDirectory);
 await el('.infoBar button').tap();
 await el('.infoBar button').tap();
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
