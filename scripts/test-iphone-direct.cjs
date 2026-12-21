// Two isolated browser profiles, synthetic text and disposable identities only.
// GENIE_TEST_IROH=1 uses the same public relay module as the installed PWA.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const live=process.env.GENIE_TEST_IROH==='1',root=path.resolve(__dirname,'..');
const asset=name=>fs.readFileSync(path.join(root,name));
const fixture='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="direct.css"><script src="direct.js"></script></head><body></body></html>';
const types={css:'text/css',html:'text/html',js:'application/javascript',wasm:'application/wasm'};
const routes={'/iphone/app.html':live?asset('docs/iphone/app.html'):fixture,'/iphone/direct.js':asset('src/iphone/direct.js'),'/iphone/direct.css':asset('src/iphone/direct.css'),
 '/iphone/irohman_web.js':asset('docs/iphone/irohman_web.js'),'/device/irohman_web_bg.wasm':asset('docs/device/irohman_web_bg.wasm')};
const server=http.createServer((req,res)=>{
 if(!Object.hasOwn(routes,req.url)){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',types[req.url.split('.').at(-1)]);
 res.end(routes[req.url])
});
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/iphone/app.html';
 try{
  const errors=[];
  async function page(he){
   const p=await browser.newPage({locale:he?'he-IL':'en-US',viewport:he?{width:390,height:844}:{width:320,height:568},hasTouch:true,isMobile:true});
   p.setDefaultTimeout(live?48000:6500);
   p.on('pageerror',err=>errors.push(err.name));
   if(!live)await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/,route=>route.abort());
   if(live)await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
   await p.goto(url);
   if(live)await p.locator('.iphoneWelcome').waitFor();
   await p.evaluate(async lang=>{
    if(document.documentElement.dataset.iphone==='app'&&document.documentElement.lang!==lang)throw Error('Locale');
    document.documentElement.lang=lang;
    document.addEventListener('click',()=>{});
    await window.genieDirect.open()
   },he?'he':'en');
   return p
  }
  const [a,b]=await Promise.all([page(true),page(false)]);
  const rows=p=>p.evaluate(()=>window.genieDirect.rows());
  const panel=p=>p.locator('#genieDirect');
  const view=async(p,name)=>{
   await p.locator('#genieDirect[data-view='+name+']').waitFor();
   assert(await panel(p).evaluate(d=>{
    const b=d.getBoundingClientRect(),content=d.querySelector('.gdContent');
    return b.top>=-1&&b.bottom<=innerHeight+1&&b.left>=0&&b.right<=innerWidth+1&&content.scrollWidth<=content.clientWidth+1
   }),'Dialog fits')
  };
  const primary=p=>panel(p).locator('.gdPrimary');
  const secondary=p=>panel(p).locator('.gdSecondary');
  const close=async p=>{await panel(p).locator('.gdRound').last().tap();await panel(p).waitFor({state:'detached'})};
  await view(a,'list');await view(b,'list');await secondary(b).tap();await view(b,'join');
  const codeField=panel(b).locator('input').first();
  await codeField.fill('GC1-wrong-scope');await primary(b).tap();await view(b,'join');
  assert.deepEqual(await rows(a),[]);assert.deepEqual(await rows(b),[]);
  if(!live){console.log('Invalid code, empty storage and both mobile layouts passed');return}
  await primary(a).tap();await view(a,'invite');
  const code=await panel(a).locator('.gdCode').textContent();
  assert(/^GD1-[A-Za-z0-9_-]{64}$/.test(code),'Expected private code');
  await codeField.fill(code);await panel(b).locator('input').last().fill('Example A');
  await primary(b).tap();await view(b,'waiting');await view(a,'approve');
  assert((await panel(a).locator('code').textContent())===(await panel(b).locator('code').textContent()),'Fingerprint mismatch');
  assert.deepEqual(await rows(a),[]);assert.deepEqual(await rows(b),[]);
  await panel(a).locator('input').fill('Example B');await primary(a).tap();
  await view(a,'room');await view(b,'room');
  async function send(sender,text){
   await panel(sender).locator('textarea').fill(text);await primary(sender).tap();
  }
  await send(a,'שלום <b>world</b>');
  await panel(b).locator('.gdTheirs').waitFor();
  assert.equal(await panel(b).locator('.gdTheirs b').count(),0);
  assert.equal(await panel(b).locator('.gdTheirs span').textContent(),'שלום <b>world</b>');
  await panel(a).locator('.gdMine small').filter({hasText:'נמסר'}).waitFor();
  await close(a);await send(b,'Test reply');
  await panel(b).locator('.gdMine small').filter({hasText:'Delivered'}).waitFor();
  const [saved]=await rows(a);
  assert.equal(saved.name,'Example B');assert.equal(saved.unread,1);assert.equal(saved.posts[0].text,'Test reply');
  assert.deepEqual(Object.keys(saved).sort(),['id','name','posts','unread']);
  await a.locator('#chatRows .contact').filter({hasText:'Test reply'}).waitFor();
  await a.reload();
  await a.waitForFunction(()=>window.genieDirect.rows().length===1);
  await a.locator('#chatRows .contact').filter({hasText:'Example B'}).tap();await view(a,'room');
  await panel(a).locator('.gdTheirs').waitFor();
  await a.waitForFunction(()=>window.genieDirect.rows()[0]?.unread===0);
  await a.context().setOffline(true);
  await panel(a).locator('.gdAway').waitFor();
  await send(a,'After reload');
  await panel(a).locator('.gdMine small').filter({hasText:'ממתין לשליחה'}).waitFor();
  assert.equal(await panel(b).locator('.gdTheirs').filter({hasText:'After reload'}).count(),0);
  await a.context().setOffline(false);
  await panel(b).locator('.gdTheirs').filter({hasText:'After reload'}).waitFor();
  await panel(a).locator('.gdMine').filter({hasText:'After reload'}).locator('small').filter({hasText:'נמסר'}).waitFor();
  assert.equal(await panel(b).locator('.gdTheirs').filter({hasText:'After reload'}).count(),1);
  await panel(a).locator('summary').tap();await secondary(a).tap();await view(a,'list');
  assert.deepEqual(await rows(a),[]);assert.equal((await rows(b)).length,1);
  assert.deepEqual(errors,[]);
  console.log('Direct invitation, consent, two-way text, durable ACK, reload, reconnect, unpair and mobile layout passed')
 }finally{await browser.close();server.close()}
})().catch(err=>{console.error(err.stack.split('\n').filter(line=>!line.includes('GD1-')).slice(0,6).join('\n'));process.exitCode=1})
