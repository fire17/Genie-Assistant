// Only the Android host, contacts and handoff are simulated. No system clipboard or accounts.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function pack(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-mesh-test-'));
 try{
  const out=path.join(dir,'app.html');
  require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',out]);
  return fs.readFileSync(out,'utf8')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
function fixture(){
 window.sent=[];window.copies=[];window.shared=[];
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{if(window.deny)throw Error('denied');copies.push(text)}}});
 Object.defineProperty(navigator,'share',{value:async data=>shared.push(data)});
 window.GenieHost={
  pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
  linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
 };
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);
  if(['thread','readThrough','read','seen','send','sendAttachment','archive','pin'].includes(q.op))sent.push(q.op);
  const result={state:{linked:true,phase:'online',rev:1,account:'3'.repeat(64)},list:{chats:[
   {jid:'1234@g.us',group:true,name:'Sample group',at:Date.now(),text:'Recent private text',unread:2}
  ]}}[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }}
}
async function exercise(browser,html,dir,width,height){
 const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5000);
 const el=q=>p.locator(q),tap=q=>el(q).tap(),shot=async name=>{
  if(process.env.MESH_SCREEN_DIR)await p.screenshot({path:path.join(process.env.MESH_SCREEN_DIR,dir+width+name+'.png')})
 };
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(fixture);
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(([d,w,h])=>{deviceInsets(w,h,25,20,0);document.querySelector('#stage').dir=d},[dir,width,height]);
  await el('#chatRows .contact').first().waitFor();
  await tap('#sourceSettings');await tap('.meshEntry');
  await el('.meshPlanner').waitFor();
  const route=async expected=>{
   assert.equal(await el('.meshModel').getAttribute('data-route'),expected);
   assert(await el('.meshPlanner').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  };
  const tabs=el('.meshTabs button'),flags=el('.meshFlags button');
  await route('ip');await shot('start');
  await flags.last().tap();await route('radio');
  await flags.first().tap();await route('wait');
  await flags.last().tap();await route('ip');
  await tabs.last().tap();await flags.first().tap();await route('radio');
  await tabs.nth(1).tap();await route('wait');await shot('mixed');
  await flags.nth(1).tap();await route('bridge');
  await flags.nth(2).tap();await route('radio');
  await flags.nth(2).tap();await route('bridge');
  await flags.first().tap();await route('wait');assert(await flags.nth(1).isDisabled());
  await tabs.last().tap();await route('wait');
  await flags.first().tap();await route('radio');await shot('radio');
  const edit=el('.meshNote textarea'),copy=el('.meshActions button').first();
  assert.equal(await edit.inputValue(),'');assert(await copy.isDisabled());
  await edit.fill('   ');assert(await copy.isDisabled());
  await edit.fill('א'.repeat(60)+'🙂');assert.match(await el('.meshLabel output').innerText(),/^124/);
  assert(await copy.isDisabled());assert.equal((await edit.inputValue()).length,62);
  const text='א'.repeat(58)+'🙂';
  await edit.fill(text);assert(await copy.isEnabled());await copy.tap();
  await el('.meshActions button').last().tap();
  assert.deepEqual(await p.evaluate(()=>[copies,shared,sent]),[[text],[{text}],[]]);
  await p.evaluate(()=>window.deny=true);await copy.tap();
  await p.waitForFunction(()=>document.querySelector('.meshNote textarea').selectionStart===0);
  assert.equal(await edit.evaluate(x=>x.selectionEnd),text.length);
  await shot('text');
  await tap('#chatInfo .infoBar button');await tap('.meshEntry');assert.equal(await edit.inputValue(),'');
  assert.deepEqual(await p.evaluate(()=>sent),[]);
  assert.deepEqual(errors,[])
 }catch(e){await shot('fail');console.error(errors);throw e}finally{await p.close()}
}
async function presentation(browser,width){
 const page=await browser.newPage({viewport:{width,height:850}});
 const errors=[];
 try{
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push('Unexpected request')});
  await page.route(/^https?:/,r=>r.abort());
  await page.goto(require('node:url').pathToFileURL(path.resolve('docs/mesh/index.html')).href);
  await page.getByRole('button',{name:'One online'}).click();
  const model=page.locator('.meshModel');
  assert.equal(await model.getAttribute('data-route'),'wait');
  await page.getByRole('switch',{name:/gateway/}).click();
  assert.equal(await model.getAttribute('data-route'),'bridge');
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
  await page.locator('textarea').fill('אב🙂');
  assert.equal(await page.locator('output').innerText(),'8 / 120 bytes');
  assert.deepEqual(errors,[])
 }finally{await page.close()}
}
(async()=>{
 const html=pack(),browser=await chromium.launch({channel:'chrome'});
 try{
  for(const [dir,w,h] of [['ltr',360,760],['rtl',390,812],['ltr',844,390]])await exercise(browser,html,dir,w,h);
  for(const width of [360,1280])await presentation(browser,width);
  console.log('Mesh planner · standalone guide, packed phone, four routes, UTF-8 boundary, consent, clipboard refusal, exit, portrait, landscape and RTL passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
