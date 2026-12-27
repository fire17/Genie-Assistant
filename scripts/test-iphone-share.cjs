// Exercise the installed app and its real trusted-tap policy against a fake
// worker. No real account, share target, device, recipient or network.
const {routeApp}=require('./test-iphone-chats.cjs');
const {webkit,chromium}=require('playwright-core');
const assert=require('node:assert/strict');
async function room(browser,rtl){
 const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:rtl?{width:375,height:812}:{width:393,height:852},
  locale:rtl?'he-IL':'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
  serviceWorkers:'block',reducedMotion:'reduce'});
 p.setDefaultTimeout(4500);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await routeApp(p);
 await p.routeWebSocket('**/*',socket=>socket.close());
 await p.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.wa.session.v1','1');
  const now=Date.now(),token='A'.repeat(26);
  const posts=[
   {id:'url',text:'https://example.org/watch?q=1',mine:true},
   {id:'multi',text:'Take a look https://example.org/one and www.example.org/two.'},
   {id:'photo',kind:'photo',text:'Photo',caption:'Photo caption',width:400,height:230,streamMedia:true,thumbRev:'c'.repeat(64),size:3,mine:true},
   {id:'movie',kind:'video',text:'Video',width:240,height:160,streamMedia:true,thumbRev:'d'.repeat(64),size:3},
   {id:'plain',text:'Ordinary message'},
   {id:'hidden',kind:'once',text:'View once'},
   {id:'secret',kind:'photo',text:'Photo',once:true,thumbRev:'b'.repeat(64)},
   {id:'quote',text:'No link here',reply:'https://example.org/private'},
   {id:'unsafe',text:'https://user:private@example.org'},
   {id:'doc',kind:'file',text:'File',filename:'sample.pdf',canSave:true,thumbRev:'e'.repeat(64),size:3},
   {id:'audio',kind:'audio',text:'Voice note',seconds:5,thumbRev:'a'.repeat(64),size:3}
  ].map((row,i)=>({kind:'text',textRev:'f'.repeat(64),mine:false,at:now-12000*i,...row}));
  const f=window.fixture={ops:[],shares:[],posts};
  Object.defineProperties(navigator,{
   canShare:{value:()=>!f.unsupported},
   share:{value:async d=>{
    if(f.cancel)throw new DOMException('Cancelled','AbortError');
    f.shares.push({text:d.text,url:d.url,files:await Promise.all((d.files||[]).map(async file=>[file.name,file.type,await file.text()]))})
   }}
  });
  window.Worker=class{
   postMessage({id,request}){
    const r=JSON.parse(request);
    f.ops.push(r);
    let result={};
    if(r.op==='state')result={phase:'online',linked:true,account:'f'.repeat(64),rev:1};
    if(r.op==='list')result={chats:[
     {jid:'first@example',name:'Studio',...posts[0]},
     {jid:'second@example',name:'Weekend',kind:'text',at:now-300000,text:'Test'}
    ]};
    if(r.op==='thread')result={messages:posts};
    if(r.op==='pickGroupPeople')result={members:[{jid:'second@example',name:'Weekend'}]};
    if(r.op==='hide'){
     f.hidden??={};
     if(r.flag){
      const i=posts.findIndex(p=>p.id===r.id);
      if(i!==-1)f.hidden[r.id]=posts.splice(i,1)[0]
     }else{
      result={restored:f.hidden[r.id]};posts.push(result.restored)
     }
    }
    if(['openVisual','openAudio','document'].includes(r.op)){
     f.mime=r.op==='openAudio'?'audio/ogg':r.id==='movie'?'video/mp4':'image/jpeg';
     result={token}
    }
    if(['pollAudio','pollDocument'].includes(r.op))result={status:f.wait?'loading':'ready',filename:'sample.pdf',size:3,mime:f.mime};
    if(r.op==='noteBytes')result=r.count?{data:btoa('abc')}:{status:'ready',size:3,mime:f.mime};
    if(r.op==='reviewForward')result={id:'review1',jid:r.jid,items:r.forwardItems};
    if(r.op==='reviewForward'&&f.breakReview)result={error:'changed'};
    if(r.op==='send'||r.op==='forwardMedia')result={id:'sent'};
    queueMicrotask(()=>this.onmessage({data:{id,response:JSON.stringify(result)}}))
   }
   terminate(){}
  }
 });
 await p.goto('https://test.invalid/'+(rtl?'iphone/app.html':''));
 await p.addStyleTag({content:'.iphoneInsets{padding:54px 0 34px}'});
 await p.evaluate(()=>window.dispatchEvent(new Event('resize')));
 await p.locator('#chatRows .contact').filter({hasText:'Studio'}).first().tap();
 const row=id=>p.locator('#history [data-wa-id="'+id+'"]');
 const arrow=id=>row(id).locator('.webQuickShare');
 const tap=op=>p.locator('#chatActions [data-act='+op+']').tap();
 const data=()=>p.evaluate(()=>window.fixture);
 const sent=async()=> (await data()).ops.filter(r=>['forwardMedia','send','reviewForward'].includes(r.op));
 const closed=()=>p.locator('#chatActions').waitFor({state:'hidden'});
 await row('url').waitFor();
 try{
  for(const id of ['plain','hidden','quote','unsafe','secret'])assert.equal(await arrow(id).count(),0,id);
  for(const id of ['url','multi','photo','movie','audio','doc']){
   await arrow(id).scrollIntoViewIfNeeded();
   const b=await arrow(id).boundingBox(),m=await row(id).locator('.bubble').boundingBox();
   assert(b.width>40&&b.x>=0&&b.x+b.width<=p.viewportSize().width&&
    (b.x+b.width<=m.x+1||m.x+m.width<=b.x+1),'separate target '+id)
  }
  assert.deepEqual(await sent(),[]);
  await arrow('url').tap();
  const panel=await p.locator('.webShareSheet').boundingBox();
  assert(Math.abs(p.viewportSize().height-panel.y-panel.height-34)<2,'one safe inset');
  await tap('share');await closed();
  assert.equal((await data()).shares[0].url,'https://example.org/watch?q=1');
  await arrow('multi').tap();
  assert.equal(await p.locator('#chatActions [data-act=copyLink]').count(),2);
  await p.locator('#chatActions [data-act=shareLink]').last().tap();await closed();
  assert.equal((await data()).shares[1].url,'https://www.example.org/two');
  await p.evaluate(()=>fixture.cancel=true);
  await arrow('url').tap();await tap('share');await closed();
  assert.equal((await data()).shares.length,2);
  await p.evaluate(()=>{fixture.cancel=false;fixture.unsupported=true});
  await arrow('url').tap();await tap('share');
  await p.locator('[data-act=copyShare]').waitFor();await tap('cancel');await closed();
  await p.evaluate(()=>fixture.unsupported=false);
  async function complete(){
   await p.waitForFunction(()=>document.getElementById('chatActions').hidden||document.querySelector('[data-act=shareNow]'));
   if(await p.locator('[data-act=shareNow]').isVisible())await tap('shareNow');
   await closed()
  }
  for(const [id,type] of [['photo','image/jpeg'],['movie','video/mp4'],['audio','audio/ogg'],['doc','application/octet-stream']]){
   await arrow(id).tap();await tap('share');await complete();
   const item=(await data()).shares.at(-1);
   assert.equal(item.files[0][1],type,id);
   assert.equal(item.files[0][2],'abc','original file');
   if(id==='photo')assert.equal(item.text,'Photo caption')
  }
  assert(!(await data()).ops.some(r=>r.op==='played'));
  assert.deepEqual(await sent(),[]);
  // Dismissal during an asynchronous read cannot invoke a later share sheet.
  await p.evaluate(()=>fixture.wait=true);
  await arrow('movie').tap();await tap('share');
  await p.locator('.webShareStatus').waitFor();await tap('cancel');
  await p.evaluate(()=>fixture.wait=false);
  await p.waitForFunction(()=>fixture.ops.filter(r=>r.op==='closeAudio').length===4);
  assert.equal((await data()).shares.length,6);
  await arrow('photo').tap();await tap('select');
  await row('movie').locator('.bubble').tap();
  await p.locator('.webShareTray [data-act=share]').tap();await complete();
  assert.deepEqual((await data()).shares.at(-1).files.map(f=>f[1]),['video/mp4','image/jpeg']);
  await arrow('movie').tap();await tap('select');
  await row('photo').locator('.bubble').tap();
  await p.locator('.webShareTray [data-act=forward]').tap();
  await p.fill('.selQuery','Week');
  assert.equal(await p.locator('.selPerson').count(),1);
  await p.locator('.selPerson').tap();
  assert.deepEqual(await sent(),[],'choosing a chat must not send');
  await p.locator('.selPerson').tap();
  assert.equal(await p.locator('.ipDest').isVisible(),false);
  await p.locator('.selPerson').tap();await tap('submit');await closed();
  const [review,final]=await sent();
  assert.equal(review.jid,'second@example');assert.equal(review.before,'first@example');
  assert.deepEqual(review.forwardItems.map(v=>v.id),['movie','photo']);
  assert.deepEqual(final,{op:'forwardMedia',id:'review1',phase:'confirmed'});
  // Exercise the long press entry point with a plain message, as well.
  await row('plain').locator('.bubble').click({delay:560});
  await tap('forward');
  await p.locator('.webShareTray [data-act=forward]').tap();
  await p.locator('.selPerson').filter({hasText:'Studio'}).tap();
  await p.fill('.webForwardNote','Only for Studio');
  await p.locator('.selPerson').filter({hasText:'Studio'}).tap();
  await p.locator('.selPerson').filter({hasText:'Weekend'}).tap();
  assert.equal(await p.locator('.webForwardNote').inputValue(),'');
  assert.equal(await p.locator('.ipExcerpt').textContent(),'Ordinary message');
  await p.fill('.webForwardNote','For tomorrow');
  await tap('submit');await closed();
  const requests=await sent();
  assert.equal(requests.length,3);
  assert.equal(requests[2].jid,'second@example');
  assert.equal(requests[2].text,'Ordinary message\n\nFor tomorrow');
  // A revision change between selection and submit invalidates the review.
  await arrow('photo').tap();await tap('forward');
  await p.locator('.selPerson').filter({hasText:'Weekend'}).tap();
  await p.evaluate(()=>{
   // Update the worker fixture as well as the displayed row. A background
   // sync must not restore the old revision between the change and tap.
   fixture.posts.find(p=>p.id==='photo').thumbRev='0'.repeat(64);
   document.querySelector('#history [data-wa-id=photo]').chatPost.thumbRev='0'.repeat(64)
  });
  await tap('submit');await closed();assert.equal((await sent()).length,3);
  const select=name=>p.locator('.selPerson').filter({hasText:name}).tap();
  await arrow('movie').tap();await tap('forward');
  await tap('newGroup');
  assert.equal(await p.locator('.ngBar h1').innerText(),rtl?'קבוצה חדשה':'New group');
  await p.locator('.ngRow').tap();
  await p.locator('.ngBar .ngText').tap();await p.locator('.ipPicker').waitFor();
  assert.equal((await data()).ops.some(r=>r.op==='createGroup'),false);
  await select('Weekend');await select('Studio');
  await p.fill('.webForwardNote','After');
  await p.locator('.ipDest [data-act=submit]').evaluate(n=>n.click());
  assert.equal((await sent()).length,3,'untrusted submission');
  await tap('submit');await closed();
  const steps=(await sent()).slice(3);
  assert.deepEqual(steps.map(q=>q.op),['reviewForward','forwardMedia','send','reviewForward','forwardMedia','send']);
  assert.deepEqual(steps.filter(q=>q.op==='send').map(q=>[q.jid,q.text]),[['second@example','After'],['first@example','After']]);
  await arrow('movie').tap();await tap('forward');await select('Weekend');await select('Studio');
  await p.evaluate(()=>fixture.breakReview=true);
  await tap('submit');await tap('done');await closed();
  assert.deepEqual((await sent()).slice(9).map(q=>q.op),['reviewForward'],'no repeat or follow-up on failure');
  const hold=id=>row(id).locator('.bubble').click({delay:560});
  // One uninterrupted gesture from bubble to reaction. Capture the event
  // on a real rendered control and ensure the release only fires once.
  await row('movie').scrollIntoViewIfNeeded();
  const origin=await row('movie').locator('.bubble').boundingBox();
  await p.mouse.move(origin.x+origin.width*.75,origin.y+origin.height*.5);
  await p.mouse.down();
  const heart=p.locator('.ipReactions button[data-emoji="❤️"]');
  await heart.waitFor();
  const dest=await heart.boundingBox();
  await p.mouse.move(dest.x+dest.width/2,dest.y+dest.height/2,{steps:10});
  await p.mouse.up();await closed();
  assert.deepEqual((await data()).ops.filter(r=>r.op==='react').map(r=>[r.id,r.text]),[['movie','❤️']]);
  const tall=await p.addStyleTag({content:'.waVisual .waPreview{width:243px!important;height:445px!important;max-height:none!important;aspect-ratio:243/445!important}'});
  await hold('movie');
  const original=await row('movie').locator('.waPreview').boundingBox();
  const preview=await p.locator('.ipLift .waPreview').boundingBox();
  assert(preview.height<original.height&&Math.abs(preview.width/preview.height-original.width/original.height)<.01,'portrait preview maintains its aspect ratio');
  await tap('reply');await p.locator('#quoteBox').waitFor();
  await tall.evaluate(n=>n.remove());
  await p.locator('#cancelReply').tap();
  await hold('plain');await tap('pinHere');await p.locator('.ipShelf').waitFor();
  await hold('movie');await tap('delete');await row('photo').locator('.bubble').tap();
  const trash=p.locator('.webShareTray [data-act=delete]');
  await trash.tap();await tap('cancel');await closed();
  assert.match(await p.locator('.webShareTray').innerText(),/2/);
  await trash.tap();await tap('confirmHide');await closed();
  await p.locator('#localHideUndo [data-act=undoHide]').tap();
  await row('movie').waitFor();await row('photo').waitFor();
  assert.equal((await data()).ops.filter(q=>q.op==='hide').length,4);
  assert.equal((await sent()).length,10);
  assert.deepEqual(errors,[]);
  console.log((rtl?'RTL':'LTR')+' original media, cancellation, reviewed forwarding, held reactions, reply, pin, deletion and undo passed')
 }finally{await p.close()}
}
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{for(const rtl of [false,true])await room(b,rtl)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
