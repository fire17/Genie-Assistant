// In-memory build, synthetic providers, trusted and untrusted button presses.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const body=require('../src/chat/build.cjs')();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4700);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body}):r.abort());
  await p.addInitScript(()=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
   const at=Date.now();
   window.whatsapp=[];window.sent=[];
   document.addEventListener('click',e=>{
    if(!e.isTrusted)return;
    window.gesture=e
   },true);
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);whatsapp.push(q.op);
    const result=q.op==='state'?{linked:true,phase:'online',rev:1,account:'a'.repeat(64)}:{chats:[]};
    queueMicrotask(()=>waReply(id,JSON.stringify(result)))
   }};
   window.genieProviders={telegram:{open(){},async request(op,q){
    if(op==='state')return {enabled:true,telegramMedia:true,account:'fixture'};
    if(op==='list')return {chats:['East','West'].map(name=>({name,at,jid:'tg.fixture.'+name,address:name,text:'Hello',canSend:true}))};
    if(op==='thread')return {messages:[{at,id:'1',text:'Hello'}]};
    if(op==='send'){
     const {kind,jid,mime,filename,confirmed,blob}=q;
     if(!window.gesture?.eventPhase)return {error:'cancelled'};
     if(!sent.length)await new Promise(resolve=>window.finishSticker=resolve);
     const img=await createImageBitmap(blob);
     sent.push({kind,jid,mime,filename,confirmed,width:img.width,height:img.height});img.close();
     return {sent:true,id:String(1+sent.length)}
    }
    return {}
   }}}
  });
  await p.goto('https://example.invalid/');await p.evaluate(()=>waChat.start());
  const room=name=>p.locator('#chatRows .contact').filter({hasText:name}).tap();
  const tray=async()=>{await p.tap('#happy');await p.tap('#stickerSwitch')};
  await room('East');await p.fill('#draft','keep');await tray();
  assert.equal(await p.locator('#stickerShelf .waShelfHead button:visible').count(),1);
  const [file]=await Promise.all([p.waitForEvent('filechooser'),p.tap('.makeSticker')]);
  await file.setFiles({name:'source-name.jpg',mimeType:'image/jpeg',buffer:require('node:fs').readFileSync(__dirname+'/../src/chat/media/poster.jpg')});
  await p.locator('.makeSend:enabled').waitFor();await p.locator('.makeShape button').last().tap();
  await p.locator('.makeSend:enabled').waitFor();
  await p.evaluate(()=>document.querySelector('.makeSend').click());
  assert.equal(await p.evaluate(()=>sent.length),0);
  await p.tap('.makeSend');
  // The editor steps aside at submit. Its visibility is not an acknowledgement.
  const outgoing=p.locator('#history .post[data-outgoing-source=telegram]').filter({has:p.locator('.outSticker')});
  await outgoing.waitFor();
  await p.waitForFunction(()=>typeof window.finishSticker==='function');
  assert.equal(await outgoing.locator('.waReceipt').getAttribute('data-status'),'1');
  assert.equal(await p.evaluate(()=>sent.length),0);
  await p.evaluate(()=>window.finishSticker());
  await p.waitForFunction(()=>document.querySelector('#chatInfo').hidden);
  assert.equal(await outgoing.locator('.waReceipt').getAttribute('data-status'),'2');
  const expected={kind:'sticker',jid:'tg.fixture.East',mime:'image/webp',filename:'sticker.webp',confirmed:true,width:512,height:512};
  assert.deepEqual(await p.evaluate(()=>sent),[expected]);assert.equal(await p.inputValue('#draft'),'keep');
  await tray();const tile=p.locator('#stickerShelf .waTile.waReady');
  await tile.waitFor();await tile.evaluate(el=>el.click());assert.equal(await p.evaluate(()=>sent.length),1);
  await tile.tap();await p.locator('#emojis').waitFor({state:'hidden'});
  assert.deepEqual(await p.evaluate(()=>sent),[expected,expected]);
  await p.tap('#leaveRoom');await room('West');await tray();
  assert.equal(await p.locator('#stickerShelf .waTile').count(),0);
  assert(!await p.evaluate(()=>whatsapp.some(op=>/sticker|preview|send/i.test(op))));
  assert.deepEqual(errors,[]);
  console.log('Telegram-only WebP creation, trusted sends, same-chat reuse and isolation passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
