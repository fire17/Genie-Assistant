// Test the packaged Main → SuperLists → chat path with synthetic providers only.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function fixture(){
 const at=Date.now()-60000,account='a'.repeat(64);
 window.ops=[];
 const watch=op=>{if(['thread','read','play','played','seen','archive','send','pin','settings'].includes(op))ops.push(op)};
 localStorage.setItem('genie.inbox',JSON.stringify('both'));
 localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true,agents:false}}));
 const chats=['Robin','Alex','Mika','Archived'].map((name,i)=>({
  name,jid:'1555010000'+i+'@s.whatsapp.net',at:at-i*1000,text:'Sample',unread:i===1?3:0,archived:i===3
 }));
 chats.push({name:'Trail club',jid:'1234@g.us',group:true,at,text:'Sample',unread:2});
 window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},
  pinChat(){},rawInboxGestures:()=>true};
 window.GenieWhatsApp={request(id,json){
  const {op}=JSON.parse(json);watch(op);
  const value={state:{linked:true,phase:'online',rev:1,account},list:{chats},thread:{messages:[{id:'first',at,kind:'text',text:'Test reply'}]}}[op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(value)))
 }};
 window.genieProviders={telegram:{paired:()=>true,async request(op){
  watch(op);
  if(op==='state')return {enabled:true,account:'demo'};
  if(op==='list')return {chats:[
   {jid:'tg.fixture.1',name:'Updates',address:'news',group:true,broadcast:true,at,text:'Alerts'},
   {jid:'tg.fixture.2',name:'Design',address:'team',group:true,at:at+1,text:'Team'}
  ]};
  return {}
 }}}
}
async function run(browser,html,dir){
 const p=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.stack));
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(fixture);
  const el=s=>p.locator(s),tap=s=>el(s).tap(),card=id=>tap('.superCard[data-list="'+id+'"]');
  const back=()=>tap('.superHead button:first-child');
  const row=name=>el('.superMember').filter({hasText:name});
  const names=()=>el('.superMember bdi').allTextContents();
  async function start(){
   await p.goto('https://appassets.androidplatform.net/index.html');
   await p.evaluate(dir=>{deviceInsets(360,780,28,22,0);document.querySelector('#stage').dir=dir},dir);
   await el('#chatRows .contact').filter({hasText:'Design'}).waitFor();
   await el('#chatRows .contact').filter({hasText:'Robin'}).waitFor()
  }
  async function openLists(){
   assert.equal(await el('#inbox .lookup #superListKey').count(),0);
   await tap('#inboxMore');
   const action=el('#menu button').filter({hasText:'SuperLists'});
   assert.equal(await action.count(),1);
   await action.tap();
   await el('.superOverview').waitFor();
   assert(await el('#menu').isHidden())
  }
  async function fits(){
   assert(await p.evaluate(()=>Array.from(document.querySelectorAll('.superBody,.superTools,.superCard,.superMember')).every(t=>t.scrollWidth<=t.clientWidth+1)),'Horizontal overflow')
  }
  await start();
  await openLists();await fits();
  await card('groups');assert.deepEqual(await names(),['Design','Trail club']);
  assert.equal(await row('Design').locator('bdi').evaluate(t=>getComputedStyle(t).textAlign),dir==='rtl'?'right':'left');
  await el('.superTabs button').nth(1).tap();assert.deepEqual(await names(),['Trail club']);
  await el('.superTabs button').nth(2).tap();assert.deepEqual(await names(),['Design']);
  await back();await card('channels');assert.deepEqual(await names(),['Updates']);await back();
  await card('unread');assert.deepEqual((await names()).sort(),['Alex','Trail club']);await back();
  await card('family');await tap('.superMore');await fits();
  assert.equal(await row('Archived').count(),0);assert.equal(await row('Trail club').count(),0);
  await row('Alex').locator('[data-role=kids]').tap();
  await el('.superTools input').fill('Robin');await row('Robin').locator('[data-role=senior]').tap();
  await tap('.superSave');assert.deepEqual(await names(),['Robin','Alex']);
  await el('.superTabs button').nth(1).tap();assert.deepEqual(await names(),['Alex']);
  await el('.superTabs button').nth(2).tap();assert.deepEqual(await names(),['Robin']);
  await back();await card('beta');await tap('.superManage');await row('Mika').locator('button').tap();
  await tap('.superSave');assert.deepEqual(await names(),['Mika']);await back();await back();
  assert.deepEqual(await p.evaluate(()=>ops),[]);
  assert.equal(await p.evaluate(()=>document.activeElement.id),'inboxMore');
  await openLists();await tap('.superHead button:last-child');
  await el('.listBody').waitFor();await tap('.listHeader button:first-child');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'inboxMore');
  await start();await openLists();
  await card('beta');assert.deepEqual(await names(),['Mika']);await back();
  await card('family');assert.deepEqual(await names(),['Robin','Alex']);
  await tap('.superManage');await row('Alex').locator('[data-role=kids]').tap();
  await back();assert.deepEqual(await names(),['Robin','Alex'],'Unsaved changes escaped');
  await back();await p.setViewportSize({width:780,height:360});
  await p.evaluate(()=>deviceInsets(780,360,20,16,0));await fits();
  await back();await p.evaluate(()=>{inboxSources.setDefault('telegram',false);inboxSources.select('main')});
  await openLists();await card('groups');assert.deepEqual(await names(),['Trail club']);
  assert.deepEqual(await p.evaluate(()=>ops),[],'Only an explicit conversation tap may open a thread');
  await row('Trail club').tap();await p.waitForFunction(()=>ops.includes('thread'));
  assert.equal(await el('.superBody').count(),0)
 }finally{await p.close();assert.deepEqual(errors,[])}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-superlists-')),file=path.join(dir,'index.html');
 try{
  execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8'),browser=await chromium.launch({channel:'chrome'});
  try{for(const dir of ['ltr','rtl'])await run(browser,html,dir)}finally{await browser.close()}
  console.log('SuperLists navigation, sources, membership, persistence, privacy and rotation passed')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
