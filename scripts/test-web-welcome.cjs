// Run against the packaged app. The worker and clipboard are local fixtures.
// No accounts, network connections, device contact list or user data.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('docs/index.html'),css=read('docs/iphone/app.css');
assert(html.includes(read('src/iphone/welcome.js'))&&css.includes(read('src/iphone/welcome.css')),'Rebuild the web app first');
const home='https://test.invalid/';
const iPhone='Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1';
const errors=[];
async function page(browser,width,height,locale='en-US',installed=true){
 const mobile=width<900;
 const p=await browser.newPage({viewport:{width,height},locale,serviceWorkers:'block',
  ...(mobile?{isMobile:true,hasTouch:true,userAgent:iPhone}:{})});
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route(/^https?:/,r=>{
  const url=r.request().url();
  if(url===home)return r.fulfill({contentType:'text/html',body:html});
  if(url===home+'iphone/app.css')return r.fulfill({contentType:'text/css',body:css});
  return r.abort()
 });
 await p.addInitScript(standalone=>{
  Object.defineProperty(navigator,'standalone',{value:standalone});
  // Capture the destination before navigation and replace clipboard writes
  // with an in-memory promise. The real operating system receives neither.
  window.links=[];
  document.addEventListener('click',event=>{
   const link=event.target.closest?.('a');
   if(!link)return;
   event.preventDefault();event.stopImmediatePropagation();
   window.links.push(link.href)
  },true);
  Object.defineProperty(window,'ClipboardItem',{value:class {
   constructor(parts){this.plain=parts['text/plain']}
  }});
  Object.defineProperty(navigator,'clipboard',{value:{write:async items=>{
   window.reserved=items[0].plain instanceof Promise;
   window.handoffText=await (await items[0].plain).text();
   window.activated=!!navigator.userActivation?.isActive
  },writeText:async text=>{
   if(window.denyCopy)throw Error('No permission');
   window.copied=text
  }}});
  window.operations=[];
  window.fault=sessionStorage.getItem('welcome-test-fault');
  if(window.fault==='locked') {
   window.fault='busy';
   navigator.locks.request('genie-wa-v1',()=>new Promise(resolve=>window.releaseDb=resolve))
  }
  window.Worker=class extends EventTarget{
   postMessage({id,request}){
    const {op}=JSON.parse(request);
    window.operations.push(op);
    const watched=window.operations.filter(a=>a==='watchPair').length;
    if(op==='watchPair'&&watched>1&&!(watched===2&&window.issue==='finish'))return;
    const value=window.fault&&['state','pair','pairQR'].includes(op)?{error:window.fault}:
     op==='state'&&window.recovered?{phase:'offline',linked:true,rev:1}:
     op==='list'&&window.recovered?{chats:[]}:
     op==='watchPair'&&window.issue==='suspended'?{error:'timeout'}:
     op==='state'&&window.issue==='suspended'?{phase:'code',code:'TEST-TEST'}:
     op==='watchPair'&&window.issue&&(window.issue!=='finish'||watched===2)?{phase:'error',phoneIssue:window.issue}:
     op==='watchPair'?window.qr?{phase:'qr'}:{phase:'code',code:'TEST-TEST'}:
     op==='qrImage'?{png:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}:
     op==='pairQR'&&!window.qr?{error:'unavailable'}:{};
    const data={id,response:JSON.stringify(value)};
    queueMicrotask(()=>{
     const event=new MessageEvent('message',{data});
     this.onmessage?.(event);this.dispatchEvent(event)
    })
   }
   terminate(){}
  }
 },installed);
 await p.goto(home);
 return p
}
async function layout(p){
 const {width,height}=p.viewportSize();
 for(const name of ['#waGate','.waBrand','.webWelcome .waHero','.webWelcome h1','.webWelcome .waAction','.webWelcomeSkip','.webWelcome a']){
  const el=p.locator(name);
  await el.waitFor({state:'visible'});
  const box=await el.boundingBox();
  assert(box.width>0&&box.height>0&&box.x>=-1&&box.y>=-1&&box.x+box.width<=width+1&&box.y+box.height<=height+1,
   name+' '+JSON.stringify({width,height,box}));
  if(name==='#waGate')assert.equal(Math.round(box.height),height);
  if(name.includes('waAction')||name.includes('Skip')||name.endsWith(' a'))assert(box.height>=43.9,name+' has a short touch target')
 }
 assert(await p.locator('#glass').evaluate(el=>el.inert));
 assert.equal(await p.locator('.webWelcome a').getAttribute('href'),'/demo/');
 assert.equal(await p.locator('#waGate .waHero svg').count(),1);
 assert.deepEqual(await p.evaluate(()=>window.operations),[]);
 assert.equal(await p.evaluate(()=>window.waChat.live),false)
}
async function run(browser){
 const safari=await page(browser,390,844,'en-US',false);
 await safari.locator('#genie-install').waitFor();
 assert.equal(await safari.locator('.webWelcome').count(),0);
 await safari.close();
 const compact=await page(browser,320,480);
 await layout(compact);
 assert((await compact.locator('.webWelcomeActions>.waText').boundingBox()).height>=43.9);
 await compact.close();
 const he=await page(browser,320,568,'he-IL');
 await he.evaluate(()=>{localStorage.setItem('genie.iphone.desk.v1','{}')});
 await he.reload(); // An existing user also gets the new onboarding once.
 await layout(he);
 assert.equal(await he.locator('.webWelcome').getAttribute('dir'),'rtl');
 await he.setViewportSize({width:844,height:390});
 await he.waitForSelector('#stage.landscape');
 await layout(he);
 await he.locator('.webWelcome .waAction').tap();
 assert.equal(await he.locator('#waGate .waPage').getAttribute('dir'),'rtl');
 assert.equal(await he.locator('.waNumber').getAttribute('dir'),'ltr');
 assert.match(await he.locator('#waGate h1').innerText(),/מספר הטלפון/);
 await he.getByRole('button',{name:'המשך',exact:true}).tap();
 assert.match(await he.locator('.waWarning').innerText(),/קידומת המדינה/);
 await he.evaluate(()=>{window.fault='storage'});
 await he.locator('.waNumber').fill('\u200e001 202–555–0123\u200f');
 await he.getByRole('button',{name:'המשך',exact:true}).tap();
 await he.locator('.webRecoveryBack').waitFor();
 assert.match(await he.locator('.waCopy').innerText(),/מקום פנוי/);
 await he.evaluate(()=>{
  window.fault=null;
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('focus'))
 });
 await he.waitForTimeout(180);
 assert.deepEqual(await he.evaluate(()=>window.operations),['pair'],'Recovering connectivity cannot resubmit a number');
 await he.getByRole('button',{name:'ניסיון נוסף'}).tap();
 assert.equal(await he.locator('.waNumber').inputValue(),'+12025550123');
 await he.getByRole('button',{name:'המשך',exact:true}).tap();
 await he.locator('.waCode').waitFor();
 assert.equal(await he.locator('.waCode').getAttribute('dir'),'ltr');
 assert.match(await he.locator('.waCopy').innerText(),/מכשירים מקושרים/);
 await he.getByRole('button',{name:'העתקת הקוד',exact:true}).tap();
 assert.match(await he.locator('.waCodeState').innerText(),/הועתק/);
 await he.close();

 const p=await page(browser,390,844);
 await layout(p);
 const primary=p.locator('.webWelcome .waAction');
 await primary.tap();
 await p.locator('.waNumber').waitFor();
 assert.deepEqual(await p.evaluate(()=>window.operations),[],'No worker before a number is submitted');
 await p.keyboard.press('Escape');
 await layout(p);
 await primary.tap();
 await p.locator('.waNumber').fill('+1 202 555 0123');
 await p.locator('#waGate .waAction').tap();
 await p.locator('.waCodeState.waCopied').waitFor();
 const href='https://wa.me/settings/linked_devices';
 const gesture=await p.evaluate(()=>({reserved:window.reserved,text:window.handoffText,activated:window.activated,links:window.links}));
 assert(gesture.reserved);
 assert.equal(gesture.text,'TESTTEST');
 assert.deepEqual(gesture.links,gesture.activated?[href]:[]);
 if(!gesture.activated)await p.locator('.webOpenWA').tap();
 assert.deepEqual(await p.evaluate(()=>window.links),[href]);
 const copy=p.getByRole('button',{name:'Copy code',exact:true});
 await copy.tap();
 assert.match(await p.locator('.waCopy').innerText(),/Settings.*Linked Devices/);
 assert.equal(await p.evaluate(()=>window.copied),'TESTTEST');
 await p.evaluate(()=>{window.denyCopy=true});
 await copy.tap();
 assert.match(await p.locator('.waCodeState').innerText(),/Couldn’t copy/);
 assert.equal(await p.evaluate(()=>window.waChat.live),false,'A code is not a successful link');
 await p.getByRole('button',{name:'Cancel',exact:true}).tap();
 assert.equal(await p.locator('.waNumber').inputValue(),'+12025550123');
 await p.getByRole('button',{name:'Back',exact:true}).tap();
 await p.locator('.webWelcomeSkip').tap();
 assert.equal(await p.evaluate(()=>localStorage.getItem('genie.iphone.welcome.v1')),'1');
 assert.equal(await p.locator('#glass').evaluate(el=>el.inert),false);
 await p.reload();
 assert.equal(await p.locator('#waGate').isVisible(),false);
 await p.locator('#inboxMore').tap();
 await p.locator('#menu').getByText('Connect WhatsApp',{exact:true}).tap();
 await primary.waitFor();await p.close();

 for(const [issue,heading] of Object.entries({
  limited:'Too many code requests',rejected:'WhatsApp declined the request',timeout:'Code request timed out',
  unavailable:'No code received',finish:'Couldn’t finish linking',suspended:'Approve in WhatsApp'
 })){
  const retry=await page(browser,390,844);
  await retry.evaluate(value=>{window.issue=value},issue);
  await retry.locator('.webWelcome .waAction').tap();
  await retry.locator('.waNumber').fill('+1 202 555 0123');
  await retry.locator('#waGate .waAction').tap();
  await retry.waitForFunction(title=>document.querySelector('#waGate h1')?.innerText===title,heading);
  if(issue==='suspended'){
   assert.equal(await retry.evaluate(()=>window.operations.filter(op=>op==='state').length),1);
   await retry.getByRole('button',{name:'Cancel',exact:true}).tap()
  }else{
   await retry.getByRole('button',{name:'Check your number'}).tap()
  }
  assert.equal(await retry.locator('.waNumber').inputValue(),'+12025550123');
  assert.equal(await retry.evaluate(()=>window.operations.filter(op=>op==='pair').length),1);
  await retry.close()
 }

 const pc=await page(browser,1366,768);
 await layout(pc);
 await pc.locator('.webWelcome .waAction').click();
 await pc.waitForFunction(()=>window.operations.includes('pairQR'));
 assert.equal(await pc.evaluate(()=>window.waChat.live),false);
 await pc.locator('.webRecoveryBack').waitFor();
 assert.match(await pc.locator('#waGate h1').innerText(),/Couldn’t start WhatsApp linking/);
 await pc.keyboard.press('Escape');
 await pc.locator('.webWelcome').waitFor();
 await pc.evaluate(()=>{window.qr=true});
 await pc.locator('.webWelcome .waAction').click();
 await pc.locator('.waQR').waitFor();
 assert.equal(await pc.locator('#waGate h1').innerText(),'Scan in WhatsApp');
 await pc.getByRole('button',{name:'Cancel',exact:true}).click();
 await pc.locator('.webWelcome').waitFor();
 await pc.setViewportSize({width:375,height:667});
 await pc.getByText('Use QR instead',{exact:true}).waitFor();
 await pc.locator('.webWelcome .waAction').click();
 await pc.locator('.waNumber').waitFor();
 // A restore problem offers a retry without creating a second connection,
 // re-submitting a phone number or discarding the user's saved session.
 for(const [fault,copy] of Object.entries({busy:/other Genie window/,unsupported:/Home Screen/,
  storage:/free space/,unavailable:/Reopen Genie Chat/,connection:/internet connection/})){
  await pc.evaluate(reason=>{
   localStorage.setItem('genie.iphone.wa.session.v1','1');
   sessionStorage.setItem('welcome-test-fault',reason)
  },fault);
  await pc.reload();
  await pc.locator('.webRecoveryBack').waitFor();
  assert.match(await pc.locator('.waCopy').innerText(),copy);
  await pc.locator('.webRecoveryBack').click();
  assert.deepEqual(await pc.evaluate(()=>window.operations),['state']);
  assert.equal(await pc.evaluate(()=>window.GenieWhatsApp.hasSession()),true);
 }
 // After choosing Skip, a delayed return must not unexpectedly reopen the link.
 await pc.evaluate(()=>window.dispatchEvent(new Event('online')));
 await pc.waitForTimeout(200);
 assert.deepEqual(await pc.evaluate(()=>window.operations),['state']);
 await pc.close();

 // A restored session only retries the local read. A harmless network flap
 // must never submit a phone number, launch WhatsApp or duplicate a write.
 const saved=await page(browser,390,844,'he-IL');
 async function interrupt(fault){
  await saved.evaluate(reason=>{
   localStorage.setItem('genie.iphone.wa.session.v1','1');
   sessionStorage.setItem('welcome-test-fault',reason)
  },fault);
  await saved.reload();
  await saved.locator('.webRecoveryBack').waitFor();
 }
 const resume=()=>saved.evaluate(()=>{
  window.fault=null;window.recovered=true;
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 });
 async function restored(){
  await saved.waitForFunction(()=>window.waChat.live);
  await saved.locator('#waGate').waitFor({state:'hidden'});
  assert.deepEqual(await saved.evaluate(()=>window.operations.slice(0,3)),['state','state','list']);
  assert.deepEqual(await saved.evaluate(()=>window.links),[])
 }
 await interrupt('connection');
 assert.match(await saved.locator('.waCopy').innerText(),/החיבור יחזור/);
 await saved.evaluate(()=>Object.defineProperty(navigator,'onLine',{value:false}));
 await resume();
 await restored();

 await interrupt('timeout');
 await saved.locator('.webRecoveryUpdates').tap();
 await saved.locator('#releaseGate').waitFor();
 await resume();
 await saved.waitForTimeout(200);
 assert.deepEqual(await saved.evaluate(()=>window.operations),['state']);
 await saved.locator('#releaseBack').tap();
 await saved.locator('.webRecoveryBack').tap();

 // A foreground tab that still owns the lock must not be displaced.
 if(await saved.evaluate(()=>!!navigator.locks?.query)){
  await interrupt('locked');
  await saved.waitForFunction(async()=>{
   const {pending}=await navigator.locks.query();
   return pending.some(lock=>lock.name==='genie-wa-v1'&&lock.mode==='shared')
  });
  assert.deepEqual(await saved.evaluate(()=>window.operations),['state']);
  await saved.evaluate(()=>{window.fault=null;window.recovered=true;window.releaseDb()});
  await restored()
 }
 // Focus is enough to retry even without lock introspection. A persistent
 // error does not trigger a polling loop or create another pairing.
 await interrupt('busy');
 await saved.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await saved.waitForFunction(()=>window.operations.length===2);
 await saved.locator('.webRecoveryBack').waitFor();
 await saved.waitForTimeout(250);
 assert.deepEqual(await saved.evaluate(()=>window.operations),['state','state']);
 await saved.close();
 assert.deepEqual(errors,[])
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await run(browser);console.log('Web welcome, install gate, desktop QR, phone code and clipboard checks passed')}
 finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
