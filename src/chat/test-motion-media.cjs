// Real shared viewer, in-memory host, local demo clip. No remote data or account.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const html=require('./build.cjs')(),movie=fs.readFileSync(require.resolve('./media/opal.mp4')).toString('base64');
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:980},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(movie=>{
   const at=Date.now();
   const c=document.createElement('canvas');c.width=c.height=40;
   c.getContext('2d').fillRect(4,4,15,15);
   const sample=mime=>c.toDataURL(mime).split(',')[1];
   window.ops=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);let v={};
    if(r.op==='state')v={phase:'online',linked:true,rev:1};
    if(r.op==='list')v.chats=[{jid:'test@example',name:'Motion',at}];
    if(r.op==='thread')v.messages=['gif','clip','sticker'].map((id,i)=>({id,kind:i===2?'sticker':'video',at:at-i*1000,
      text:'',gif:i===0,animated:i===2,width:320,height:180,seconds:9,thumbRev:'rev-'+id}));
    if(r.op==='preview'){
     const sticker=r.id==='sticker',mime=r.phase?'image/webp':'image/png';
     v={mime,bytes:sample(mime),source:r.phase?'sticker':'embedded',upgrade:sticker&&!r.phase?'detail':undefined};
     if(r.id==='clip'){
      window.latePreview=()=>waReply(id,JSON.stringify(v));
      return
     }
    }
    if(r.op==='media')v={mime:'video/mp4',bytes:movie};
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }}
  },movie);
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>waChat.start());
  await p.locator('#chatRows .contact').first().click();
  const row=id=>p.locator('[data-wa-id='+id+'] .waPreview');
  await row('sticker').locator('.waThumb.waMedia').waitFor();
  await row('gif').locator('.waThumb.waBlank').waitFor({state:'attached'});
  assert(await row('gif').locator('.waThumb').isHidden(),'a blank poster should never cover the bubble');
  assert.equal(await row('gif').locator('.waLength').innerText(),'GIF');
  assert.notEqual(await row('clip').locator('.waLength').innerText(),'GIF');
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='media').length),0);
  for(const [id,loop,muted] of [['gif',true,true],['clip',false,false],['gif',false,true]]){
   if(muted&&!loop)await p.emulateMedia({reducedMotion:'reduce'});
   await row(id).click();
   await p.waitForFunction(()=>document.querySelector('#picture video')?.readyState>=2);
   assert.deepEqual(await p.locator('#picture video').evaluate(v=>[v.loop,v.muted,v.controls]),[loop,muted,true]);
   await p.locator('#closePicture').click();
   await p.waitForFunction(id=>document.querySelector('[data-wa-id='+id+'] .waThumb')?.naturalWidth>40,id)
   if(id==='clip'){
    const src=await row(id).locator('.waThumb').getAttribute('src');
    await p.evaluate(async()=>{latePreview();await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
    assert.equal(await row(id).locator('.waThumb').getAttribute('src'),src,'late thumbnail displaced the decoded frame')
   }
  }
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='media').length),3);
  assert.deepEqual(errors,[]);
  console.log('GIF playback, reduced motion, ordinary video controls, sharper posters and WebP sticker rendering passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
