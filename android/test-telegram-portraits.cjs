// Synthetic offline contacts. Verify file scope before any SDK download,
// then exercise the real browser visibility observer and cleanup.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');

async function test(){
 const {describePortrait,downloadPortrait}=await import('./telegram/portraits.js');
 const jpeg=Uint8Array.of(255,216,255,6,255,217);
 const inputPeer={_:'inputPeerUser',userId:12,accessHash:'private'};
 const location={_:'inputPeerPhotoFileLocation',peer:inputPeer,photoId:15,big:false};
 const peer={id:12,inputPeer,photo:{small:{location},thumb:jpeg}};
 const descriptor=describePortrait(peer);
 assert.deepEqual(descriptor,{rev:'15',preview:'data:image/jpeg;base64,'+Buffer.from(jpeg).toString('base64')});
 assert.equal(describePortrait({...peer,isRestricted:true}),undefined);
 assert.equal(describePortrait({...peer,photo:null}),undefined);
 let calls=0,live=true;
 const client={async downloadAsBuffer(photo,opts){
  calls++;assert.equal(photo,peer.photo.small);assert.equal(opts.limit,65536);return jpeg
 }};
 const get=opts=>downloadPortrait(client,peer,{jid:'tg.45.12',account:45,rev:'15',...opts},()=>live);
 for(const q of [{jid:'tg.45.13'},{account:46},{account:null},{rev:'14'},{signal:AbortSignal.abort()}])assert((await get(q)).error);
 location.big=true;assert((await get()).error);location.big=false;
 assert.equal(calls,0);
 assert.equal((await get()).blob.type,'image/jpeg');
 const result=get();live=false;assert.equal((await result).error,'cancelled');

 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:320,height:520}});
  p.setDefaultTimeout(6000);
  const network=[];p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await p.addScriptTag({path:__dirname+'/../src/chat/telegram-portraits.js'});
  await p.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=8;
   window.calls=[];window.aborts=0;window.active=0;window.peak=0;
   window.chatFeeds={async telegramAvatar(t,signal){
    calls.push(t.sourceID);peak=Math.max(peak,++active);
    signal.addEventListener('abort',()=>aborts++);
    await new Promise(r=>setTimeout(r,120));active--;
    return {blob:await new Promise(r=>canvas.toBlob(r,'image/jpeg'))}
   }};
   window.face=(id,y,account=45)=>{
    const el=document.createElement('div');document.body.append(el);
    el.style.cssText='position:absolute;left:0;width:40px;height:40px;top:'+y+'px';
    el.textContent='A';
    telegramPortrait({account,sourceID:'tg.'+account+'.'+id,portrait:{rev:'15',preview:'https://invalid.test/image'}},el,true)
   };
   face(1,10);face(1,55);face(2,100);face(3,145);face(4,1200)
  });
  await p.waitForFunction(()=>document.querySelectorAll('img.tgFace').length===4);
  assert.deepEqual(await p.evaluate(()=>calls.slice().sort()),['tg.45.1','tg.45.2','tg.45.3']);
  assert.equal(await p.evaluate(()=>peak),2);
  await p.evaluate(()=>{face(1,190);face(1,235,46)});
  await p.waitForFunction(()=>document.querySelectorAll('img.tgFace').length===6);
  assert.deepEqual(await p.evaluate(()=>calls.slice(3)),['tg.46.1']);
  await p.evaluate(()=>face(9,330));
  await p.waitForFunction(()=>calls.length===5);
  await p.evaluate(()=>telegramPortrait.clear());
  await p.waitForFunction(()=>active===0);
  assert.equal(await p.evaluate(()=>aborts),1);
  assert.equal(await p.locator('img.tgFace').count(),0);
  assert.deepEqual(network,[])
 }finally{await browser.close()}
 console.log('Telegram small portraits, account and revision scope, visibility, deduplication and cancellation passed')
}
test().catch(e=>{console.error(e);process.exitCode=1});
