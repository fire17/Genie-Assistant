// Synthetic provider history. Only the local fixture answers bridge requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const {phoneFixture}=require('./test-phone-providers.cjs');

async function exercise(browser,file,dir){
 const page=await browser.newPage({viewport:{width:dir==='rtl'?320:390,height:740},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 page.setDefaultTimeout(4700);
 const errors=[],url='https://appassets.androidplatform.net/index.html';
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url()===url?r.fulfill({path:file,contentType:'text/html'}):r.abort());
 await page.addInitScript(phoneFixture,true);
 await page.addInitScript(d=>localStorage.setItem('genie.ui.direction',JSON.stringify(d)),dir);
 await page.goto(url);await page.locator('#stage.in-chat').waitFor();
 await page.evaluate(()=>{
  const key='d'.repeat(32),start=Date.now()-100000;
  const message=i=>({id:'item'+i,mine:i<80&&i%2===0,text:'Message '+i,at:start+i*1000,status:'done',provider:'chatgpt'});
  const row={id:key,title:'Local task',provider:'chatgpt',at:start,pending:false,messages:Array.from({length:80},(_,i)=>message(i))};
  phoneMock.restore([[key,row]]);
  window.advance=(n,drop=0)=>{
   const current=phoneMock.snapshot()[0][1],last=Number(current.messages.at(-1).id.slice(4));
   current.messages.splice(0,drop);
   for(let i=1;i<=n;i++)current.messages.push(message(last+i));
   phoneMock.restore([[key,current]])
  }
 });
 await page.waitForFunction(()=>agentPeer.contacts().some(x=>x.name==='Local task'));
 await page.evaluate(()=>agentPeer.open(agentPeer.contacts().find(x=>x.name==='Local task')));
 const stream=page.locator('#providerHistory'),jump=page.locator('#agentPanel .waCatchUp'),badge=jump.locator('.waPending');
 const mark=stream.getByText('Message 39',{exact:true});
 await mark.waitFor();
 await page.locator('#providerDraft').fill('Unsent draft');
 await mark.evaluate(el=>el.scrollIntoView({block:'center'}));
 await jump.waitFor();
 const before=(await mark.boundingBox()).y;
 await page.evaluate(()=>advance(3,3));
 await stream.getByText('Message 82',{exact:true}).waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const drift=Math.abs((await mark.boundingBox()).y-before);
 assert.ok(drift<1,dir+' lost the message under the reader ('+drift+'px)');
 async function count(n){
  await page.waitForFunction(n=>document.querySelector('#agentPanel .waCatchUp:not([hidden]) .waPending:not([hidden])')?.textContent===String(n),n);
  assert.equal(await jump.getAttribute('aria-label'),dir==='ltr'?'Jump to latest · '+n+' unread messages':'להודעות האחרונות · '+n+' הודעות שלא נקראו')
 }
 const bottom=()=>stream.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight);
 async function latest(){
  await jump.waitFor({state:'hidden'});
  assert.ok(Math.abs(await bottom())<2,dir+' did not follow the tail');
  assert.ok(await badge.isHidden());
  assert.equal(await page.locator('#providerDraft').inputValue(),'Unsent draft')
 }
 await count(3);
 const box=await jump.boundingBox();
 assert.ok(dir==='rtl'?box.x<12:box.x+box.width>378);
 await stream.getByText('Message 80',{exact:true}).evaluate(el=>{
  el.closest('.post').scrollIntoView({block:'end'});el.closest('#providerHistory').scrollTop+=13
 });
 await count(2);
 await mark.evaluate(el=>el.scrollIntoView({block:'center'}));
 await page.evaluate(()=>advance(1,1));
 await stream.getByText('Message 83',{exact:true}).waitFor();
 await count(3);
 await jump.tap();await latest();
 await page.evaluate(()=>advance(1,1));
 await stream.getByText('Message 84',{exact:true}).waitFor();
 await latest();
 await mark.evaluate(el=>el.scrollIntoView({block:'center'}));
 await jump.waitFor();
 await page.evaluate(()=>advance(120));
 await stream.getByText('Message 204',{exact:true}).waitFor();
 await count(120);
 const b=await badge.boundingBox(),j=await jump.boundingBox();
 assert.ok(b.x>=j.x&&b.y>=j.y&&b.x+b.width<=j.x+j.width&&b.y+b.height<=j.y+j.height,'count must fit within the tap target');
 await jump.tap();await latest();
 console.log(dir+' agent reading anchor drift '+drift.toFixed(2)+'px, partial reads, draft, live tail and full 120-reply badge passed');
 assert.deepEqual(errors,[]);await page.context().close()
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-latest-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.resolve(__dirname,'..')});
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await exercise(browser,file,dir);
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
