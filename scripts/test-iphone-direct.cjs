// Two isolated browser profiles, synthetic text and disposable identities only.
// GENIE_TEST_IROH=1 uses the same public relay module as the installed PWA.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const live=process.env.GENIE_TEST_IROH==='1',root=path.resolve(__dirname,'..');
const asset=name=>fs.readFileSync(path.join(root,name));
const fixture='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="direct.css"><script src="direct.js"></script></head><body></body></html>';
const types={css:'text/css',html:'text/html',js:'application/javascript',wasm:'application/wasm'};
const routes={'/iphone/app.html':live?asset('docs/iphone/app.html'):fixture,'/iphone/direct.js':asset('src/iphone/direct.js'),'/iphone/direct.css':asset('src/iphone/direct.css'),
 '/iphone/irohman_web.js':live?asset('docs/iphone/irohman_web.js'):`
  export default async function init(){}
  export const IrohLink={bind:async()=>({
   nodeId:()=> 'f'.repeat(64),homeRelay:()=>true,isPublishing:()=>true,
   accept:()=>new Promise(()=>{}),close:()=>{}
  })};`};
if(live)routes['/iphone/app.css']=asset('docs/iphone/app.css');
if(live)routes['/device/irohman_web_bg.wasm']=asset('docs/device/irohman_web_bg.wasm');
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
  async function page(he,desktop=false){
   const p=await browser.newPage({locale:he?'he-IL':'en-US',viewport:desktop?{width:1440,height:900}:he?{width:390,height:844}:{width:320,height:568},hasTouch:!desktop,isMobile:!desktop});
   p.setDefaultTimeout(live?48000:6500);
   p.on('pageerror',err=>errors.push(err.name));
   if(!live)await p.route(/^https?:\/\/(?!127\.0\.0\.1:)/,route=>route.abort());
   if(live)await p.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
   await p.addInitScript(()=>localStorage.setItem('genie.iphone.welcome.v1','1'));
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
  if(!live){
   // Synthetic IndexedDB contacts in disposable browser contexts only.
   // The relay module above cannot dial, send data or accept connections.
   const pc=await page(false,true);
   async function contacts(p){
    await p.evaluate(async()=>{
     const db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('genie-direct-text-v1',1);
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
     });
     const tx=db.transaction('records','readwrite');
     for(let i=0;i<12;i++){
      const key=i.toString(16).repeat(64),posts=Array.from({length:24},(_,j)=>({
       id:String(j),mine:j%2===0,delivered:true,text:j===23?'<b>hello</b> '+'שלום'.repeat(70):'Message '+j,at:Date.now()+j
      }));
      tx.objectStore('records').put({key,id:'direct-'+i,name:i?'Chat '+i:'🌅 '+'Sample'.repeat(7),posts,unread:12},key)
     }
     await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=reject});db.close()
    });
    const lang=await p.locator('html').getAttribute('lang');await p.reload();
    await p.evaluate(async lang=>{document.documentElement.lang=lang;await window.genieDirect.open()},lang);
    await view(p,'list');
    assert.equal(await panel(p).locator('.gdPerson').count(),12);
    assert.equal(await panel(p).locator('.gdPerson small b').count(),0)
   }
   await primary(pc).click();await view(pc,'invite');await panel(pc).locator('.gdCode').waitFor();
   await panel(pc).locator('.gdRound').first().click();await secondary(pc).click();
   await pc.keyboard.type('wrong');await pc.keyboard.press('Enter');await view(pc,'join');
   assert.equal(await panel(pc).locator('input').first().getAttribute('aria-invalid'),'true');
   await Promise.all([a,b,pc].map(contacts));
   const composerFits=async p=>assert(await panel(p).evaluate(d=>{
    const input=d.querySelector('textarea').getBoundingClientRect(),button=d.querySelector('.gdCompose button').getBoundingClientRect(),box=d.getBoundingClientRect();
    return input.width>140&&input.top>=box.top&&input.bottom<=box.bottom&&button.top>=box.top&&button.bottom<=box.bottom&&button.width>=44&&button.height>=44&&d.querySelector('.gdStream').scrollWidth<=d.querySelector('.gdStream').clientWidth+1
   }),'Composer and messages fit');
   async function desktopShell(p){
    await p.evaluate(()=>{
     const stage=document.createElement('section'),glass=document.createElement('div');
     stage.id='stage';stage.className='in-chat';glass.id='glass';
     glass.style.cssText='position:absolute;inset:0;--safe-head:0px;--device-right:0px;--web-start:360px;--web-height:100vh;--web-pad:18px;--web-head:64px;--web-foot:76px';
     stage.append(glass);document.body.append(stage);
     window.genieWide={enabled:()=>innerWidth>=900};
     window.addEventListener('resize',()=>window.genieDirect.syncLayout())
    });
    assert(await panel(p).evaluate(d=>d.matches(':modal')),'Contact list stays modal on desktop')
   }
   async function desktopRoom(p,input){
    const embedded=async id=>{
     await p.locator('#stage[data-direct-chat="'+id+'"] #glass #genieDirect[data-pane]').waitFor();
     assert(await panel(p).evaluate(d=>{
      const b=d.getBoundingClientRect();
      return !d.matches(':modal')&&Math.abs(b.left-360)<1&&Math.abs(b.right-innerWidth)<1&&
       Math.abs(b.bottom-innerHeight)<1&&d.querySelector('.gdHead .gdStatus')&&
       d.querySelector('.gdCompose').getBoundingClientRect().bottom===b.bottom
     }),'Direct thread fills second pane, with the inbox still interactive');
     await composerFits(p)
    };
    await embedded('direct-0');
    await panel(p).locator('.gdMore').click();
    await panel(p).locator('.gdOptions[open] .gdSecondary').waitFor();
    await p.keyboard.press('Escape');await panel(p).locator('.gdOptions[open]').waitFor({state:'detached'});
    const text=await input.inputValue();
    await input.focus();await input.evaluate(el=>el.setSelectionRange(1,4));
    await p.setViewportSize({width:390,height:844});
    await p.locator('body>#genieDirect:modal').waitFor();
    await view(p,'room');await composerFits(p);
    await p.setViewportSize({width:1120,height:660});await embedded('direct-0');
    assert.deepEqual(await input.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd,document.activeElement===el]),[text,1,4,true]);
    await p.evaluate(()=>window.genieDirect.open('direct-1'));
    await embedded('direct-1');assert.equal(await input.inputValue(),'');
    await input.fill('Other conversation');
    await p.evaluate(()=>{window.genieDirect.closePane();return window.genieDirect.open('direct-0')});
    await embedded('direct-0');assert.equal(await input.inputValue(),text);
    await p.waitForFunction(()=>window.genieDirect.rows().filter(c=>!c.unread).length===2);
    assert((await rows(p)).filter(c=>c.unread).every(c=>c.unread===12))
   }
   await desktopShell(pc);
   for(const p of [a,b,pc]){
    const contact=panel(p).locator('.gdPerson').first();
    if(p===pc){await contact.hover();await contact.focus();await p.keyboard.press('Enter')}
    else await contact.tap();
    await view(p,'room');await composerFits(p);
    const input=panel(p).locator('textarea');
    const oldHeight=await input.evaluate(el=>el.offsetHeight);
    await input.fill('Hello\nשלום\nthird line');assert(await input.evaluate(el=>el.offsetHeight)>oldHeight);
    await input.press('Shift+Enter');
    await composerFits(p);
    if(p===pc){
     await desktopRoom(p,input);
     await input.press('Enter');
     await panel(p).locator('.gdMine small').filter({hasText:'Queued'}).waitFor();
     assert.equal(await input.inputValue(),'');
     assert(await input.evaluate(el=>document.activeElement===el));
     await p.keyboard.press('Escape');await panel(p).waitFor({state:'detached'})
     assert.equal(await p.locator('[data-direct-chat]').count(),0)
    }else{
     await input.press('Enter');assert((await input.inputValue()).includes('Hello'));
     await p.setViewportSize({width:812,height:375});
     await p.addStyleTag({content:'#genieDirect{--gdLeft:48px;--gdRight:28px;--gdBottom:20px}'});
     await view(p,'room');await composerFits(p);
     await p.evaluate(()=>{
      const stream=document.querySelector('.gdStream');
      stream.scrollTop=stream.scrollHeight;
      Object.defineProperty(visualViewport,'height',{value:164,configurable:true});
      visualViewport.dispatchEvent(new Event('resize'))
     });
     await p.locator('#genieDirect[data-compact-ime]').waitFor();await composerFits(p);
     assert(await panel(p).locator('.gdStream').evaluate(stream=>stream.scrollHeight-stream.scrollTop-stream.clientHeight<3),'Last message remains visible');
     assert(await primary(p).evaluate(el=>!el.dispatchEvent(new MouseEvent('mousedown',{cancelable:true,button:0}))),
      'a compatibility mouse press must not move focus to Send');
     await primary(p).tap();await panel(p).locator('.gdMine').filter({hasText:'Hello'}).waitFor();
     assert.deepEqual(await input.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart,el.selectionEnd]),[true,'',0,0])
    }
   }
   // Simulate local storage loss in the same turn that the sender starts
   // another message. No network or remote account is involved.
   async function interrupted(p,he,desktop){
    const input=panel(p).locator('textarea'),failed=panel(p).locator('.gdUnsent');
    if(desktop)await p.evaluate(()=>window.genieDirect.open('direct-0'));
    else await p.setViewportSize({width:he?390:320,height:he?844:568});
    await p.context().setOffline(true);
    await p.emulateMedia({reducedMotion:he?'reduce':'no-preference'});
    await p.waitForFunction(()=>genieDirect.rows()[0]?.posts[0]?.receipt?.status===1);
    await input.fill('First attempt');
    assert(await p.evaluate(switchRoom=>{
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(value,...args){
      const request=put.call(this,value,...args);
      if(this.name==='records'&&value.posts?.at(-1)?.text==='First attempt'){
       IDBObjectStore.prototype.put=put;this.transaction.abort()
      }
      return request
     };
     const field=document.querySelector('#genieDirect textarea');
     document.querySelector('.gdCompose button').click();
     const bubble=document.querySelector('.gdMine:last-child');
     const he=document.documentElement.lang==='he';
     const immediate=bubble?.textContent.includes('First attempt')&&
      bubble.querySelector('small')?.title===(he?'בשמירה':'Saving')&&
      getComputedStyle(bubble).animationName===(he?'none':'gdEnter');
     field.value='Next draft';field.dispatchEvent(new Event('input'));
     field.setSelectionRange(1,4);
     if(switchRoom)genieDirect.open('direct-1');
     return immediate
    },desktop),'Outgoing text is visible before storage resolves');
    if(desktop){
     assert.equal(await input.inputValue(),'Other conversation');
     assert.equal(await failed.count(),0);
     await p.evaluate(()=>window.genieDirect.open('direct-0'))
    }
    await failed.waitFor();
    await composerFits(p);
    if(!desktop)assert.deepEqual(await input.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd]),[true,1,4]);
    assert.equal(await input.inputValue(),'Next draft');
    assert.equal(await failed.locator('span').first().textContent(),'First attempt');
    assert.equal(await failed.locator('.gdMark').count(),0);
    assert(!(await rows(p)).some(c=>c.posts[0]?.text==='First attempt'));
    if(desktop)await p.evaluate(()=>genieDirect.open());
    else await panel(p).locator('.gdRound').first().tap();
    await view(p,'list');
    await panel(p).locator('.gdPerson').first().locator('.gdAttention').waitFor();
    if(desktop)await panel(p).locator('.gdPerson').nth(1).locator('.gdDraft').waitFor();
    assert(!(await panel(p).textContent()).includes('Next draft'));
    await panel(p).locator('.gdPerson').first().click();await view(p,'room');
    assert.equal(await input.inputValue(),'Next draft');
    if(he){
     await failed.getByRole('button',{name:'מחיקה'}).tap();
     assert.equal(await failed.count(),0);
     assert.equal(await input.inputValue(),'Next draft');
     assert(!(await rows(p)).some(c=>c.posts[0]?.text==='First attempt'));
     await p.context().setOffline(false);return
    }
    await failed.getByRole('button',{name:'Retry'}).evaluate(b=>{b.click();b.click()});
    await p.waitForFunction(()=>genieDirect.rows()[0].posts[0].text==='First attempt');
    assert.equal(await failed.count(),0);
    assert.equal(await input.inputValue(),'Next draft');
    assert.equal(await panel(p).locator('.gdMine').filter({hasText:'First attempt'}).count(),1);
    assert.equal((await rows(p))[0].posts[0].receipt.status,1);
    await p.context().setOffline(false)
   }
   await interrupted(pc,false,true);
   await interrupted(a,true,false);
   await interrupted(b,false,false);
   // Two items are already queued. A burst of taps must reserve the
   // remaining places before IndexedDB finishes, keeping item 21 editable.
   await b.context().setOffline(true);
   assert.deepEqual(await b.evaluate(()=>{
    const input=document.querySelector('.gdCompose textarea'),send=document.querySelector('.gdCompose button');
    for(let i=3;i<=21;i++){
     input.value='Queued '+i;input.dispatchEvent(new Event('input'));send.click()
    }
    return [input.value,send.disabled]
   }),['Queued 21',true]);
   await b.waitForFunction(()=>genieDirect.rows()[0].posts[0]?.text==='Queued 20');
   assert.equal(await panel(b).locator('.gdMine small[title="Queued"]').count(),20);
   assert.equal(await panel(b).locator('.gdUnsent').count(),0);
   await b.context().setOffline(false);
   await b.reload();await b.evaluate(()=>genieDirect.open('direct-0'));
   await view(b,'room');
   assert.equal(await panel(b).locator('.gdMine small[title="Queued"]').count(),20);
   assert.equal(await panel(b).locator('textarea').inputValue(),'');
   assert.deepEqual(errors,[]);
   console.log('Direct contacts, keyboard, layouts, interrupted saves, draft isolation and offline queue passed');return
  }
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
  await a.evaluate(()=>{
   window.fixtureAlerts=[];
   window.geniePush={...window.geniePush,inbox:{
    notify(source,jid,id,valid,preview){if(valid())fixtureAlerts.push({source,jid,detail:preview()})},
    clear(){}
   }}
  });
  await close(a);await send(b,'Test reply');
  await panel(b).locator('.gdMine small').filter({hasText:'Delivered'}).waitFor();
  const [saved]=await rows(a);
  assert.deepEqual(await a.evaluate(()=>fixtureAlerts),[{source:'direct',jid:saved.id,
   detail:{name:'Example B',kind:'text',text:'Test reply',fileAudio:false,group:false}}]);
  assert.equal(saved.name,'Example B');assert.equal(saved.unread,1);assert.equal(saved.posts[0].text,'Test reply');
  assert.deepEqual(Object.keys(saved).sort(),['id','name','posts','unread']);
  await a.locator('#chatRows .contact').filter({hasText:'Test reply'}).waitFor();
  assert.equal(await a.evaluate(()=>genieIphone.openAlert('direct',fixtureAlerts[0].jid)),true);
  await view(a,'room');await panel(a).locator('.gdTheirs').waitFor();
  await a.waitForFunction(()=>window.genieDirect.rows()[0]?.unread===0);
  await close(a);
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
