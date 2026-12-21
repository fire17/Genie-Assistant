// Packaged UI with synthetic bridges. No microphone, account or live requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const {phoneFixture}=require('./test-phone-providers.cjs');

async function check(browser,file,dir){
 const he=dir==='rtl',page=await browser.newPage({viewport:{width:he?320:390,height:720},isMobile:true,hasTouch:true});
 page.setDefaultTimeout(5000);
 const errors=[],url='https://appassets.androidplatform.net/index.html';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url()===url?r.fulfill({path:file,contentType:'text/html'}):r.abort());
 await page.addInitScript(phoneFixture,false);
 await page.addInitScript(d=>localStorage.setItem('genie.ui.direction',JSON.stringify(d)),dir);
 const group=page.getByRole('radiogroup',{name:he?'חזרה בזמן הקלטה':'Back while recording'});
 const save=group.getByRole('radio',{name:he?'לשמור טיוטה':'Save draft'});
 const ask=group.getByRole('radio',{name:he?'לשאול אם להמשיך':'Ask to continue'});
 const mode=()=>page.evaluate(()=>window.recordingBackMode());
 async function open(){
  await page.locator('#inboxMore').tap();
  await page.locator('#menu').getByText(he?'הגדרות ג׳יני':'Settings',{exact:true}).tap();
  await group.waitFor();
  assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.closest('#recordingBackEntry')!==null));
  assert.ok(await group.locator('input').evaluateAll(rows=>rows.length===2&&rows.every(x=>x.offsetHeight>=44)));
  const icons=await page.locator('#chatSettings .deviceSymbol').evaluateAll(rows=>
   rows.filter(x=>x.offsetWidth).map(x=>Math.round(x.getBoundingClientRect().x)));
  assert.ok(icons.length>=4&&new Set(icons).size===1)
 }
 await page.goto(url);await open();
 assert.equal(await mode(),'save');assert.ok(await save.isChecked());
 await ask.tap();assert.ok(await ask.isChecked());assert.equal(await mode(),'ask');
 await page.locator('#deviceReturn').tap();await open();assert.ok(await ask.isChecked());
 await page.reload();await open();assert.equal(await mode(),'ask');assert.ok(await ask.isChecked());
 await save.focus();await page.keyboard.press('Space');
 assert.equal(await mode(),'save');assert.ok(await save.isChecked());
 await page.evaluate(()=>{localStorage.setItem('genie.chat.recordingBack','"ask"');deviceEvent('resume','')});
 assert.ok(await ask.isChecked());
 await save.tap();assert.ok(await save.isChecked());
 await page.evaluate(()=>{
  localStorage.setItem('genie.chat.recordingBack','"unexpected"');
  const write=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='genie.chat.recordingBack')throw new DOMException('Unavailable','QuotaExceededError');
   return write.call(this,key,value)
  }
 });
 assert.equal(await mode(),'save');
 await ask.tap();await page.locator('#recordingBackEntry [role=status]').waitFor();
 assert.ok(await save.isChecked());assert.equal(await mode(),'save');
 assert.deepEqual(errors,[]);await page.context().close()
}
async function checkWidget(browser,dir){
 const page=await browser.newPage({viewport:{width:960,height:980},hasTouch:true});
 const url='https://preview.invalid/?view=settings',file=path.resolve(__dirname,'../docs/demo/index.html');
 page.setDefaultTimeout(5000);
 await page.route('**/*',r=>r.request().url()===url?r.fulfill({path:file,contentType:'text/html'}):r.abort());
 await page.addInitScript(d=>localStorage.setItem('genie.ui.direction',JSON.stringify(d)),dir);
 await page.goto(url);
 const row=page.locator('#utilities .recordingBack');
 await row.locator('input[value=ask]').tap();
 assert.equal(await page.evaluate(()=>window.recordingBackMode()),'ask');
 assert.equal(await page.locator('#stage').getAttribute('dir'),dir);
 assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('[role=radiogroup]').dir===el.closest('#stage').dir));
 await page.context().close()
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-recording-settings-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl']){
   await check(browser,file,dir);await checkWidget(browser,dir)
  }
  console.log('Recording Back preference passed in LTR and RTL, including reload and blocked storage')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
