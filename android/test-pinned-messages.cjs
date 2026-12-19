// Offline fixture. Exercise the actual packaged chat UI and synthetic bridge.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-pins-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),post=n=>({id:String(n),text:'Message '+n,kind:'text',mine:n%2===1,at:at-(130-n)*90000});
   const batch=n=>Array.from({length:24},(_,i)=>post(n-i));
   window.ops=[];window.rev=1;window.pins=[post(15),post(115),{...post(20),until:at-1}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:window.rev}:
     r.op==='list'?{chats:[{...post(130),jid:'111@s.whatsapp.net',name:'Example'}]}:
     r.op==='thread'?r.phase==='pins'?{pins}:{messages:batch(130),pins}:
     r.op==='quoteWindow'?{anchor:r.id,messages:batch(+r.id<50?30:130),historical:+r.id<50}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(360,800,28,20,0));
  const q=s=>p.locator(s),bar=q('#waPinned');
  await q('#chatRows .contact').first().tap();await bar.waitFor();
  await q('#draft').fill('draft');
  assert.match(await bar.textContent(),/Message 15.*1\/2/);
  assert(await bar.evaluate(e=>e.scrollWidth<=e.clientWidth&&e.getBoundingClientRect().bottom<=document.querySelector('#history').getBoundingClientRect().top+1));
  await bar.tap();
  await q('[data-wa-id="15"][data-quote-focus]').waitFor();
  assert.match(await bar.textContent(),/Message 115.*2\/2/);
  assert(await q('#waQuoteBack').isVisible());
  await p.evaluate(()=>{pins=pins.slice(1);rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>ops.some(r=>r.phase==='pins')&&!document.getElementById('waPinned').textContent.includes('2/2'));
  assert(await q('[data-wa-id="15"]').count(),'pin refresh must not replace the historical window');
  await bar.tap();
  await q('[data-wa-id="115"][data-quote-focus]').waitFor();
  assert.equal(await q('#draft').inputValue(),'draft');
  await p.evaluate(()=>{pins=[{id:'115',text:'Updated text',kind:'text',until:Date.now()+1300}];rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await bar.getByText('Updated text').waitFor();
  await bar.waitFor({state:'hidden'});
  assert.equal(await bar.textContent(),'');
  await p.evaluate(()=>{pins=[{id:'115',text:'New pin',kind:'text'}];rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await bar.getByText('New pin').waitFor();
  await q('#leaveRoom').tap();
  assert.equal(await bar.textContent(),'');
  assert(!await p.evaluate(()=>ops.some(r=>['send','sendReadReceipt','recover','pin'].includes(r.op))));
  assert.deepEqual(errors,[]);
  console.log('Pinned message ordering, historical jump, refresh, expiry, privacy cleanup and draft preservation passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
