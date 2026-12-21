// Synthetic Telegram source in the real shared room. No network or account.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs');
const markup=require('../src/chat/build.cjs')();
const media=n=>fs.readFileSync(__dirname+'/../src/chat/media/'+n,'base64');
const voice=Buffer.alloc(44+32000*8);
voice.write('RIFF');voice.writeUInt32LE(voice.length-8,4);voice.write('WAVEfmt ',8);
voice.writeUInt32LE(16,16);voice.writeUInt16LE(1,20);voice.writeUInt16LE(1,22);
voice.writeUInt32LE(16000,24);voice.writeUInt32LE(32000,28);voice.writeUInt16LE(2,32);
voice.writeUInt16LE(16,34);voice.write('data',36);voice.writeUInt32LE(voice.length-44,40);
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(5200);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({body:markup,contentType:'text/html'}):r.abort());
  await p.addInitScript(({audio,photo,video})=>{
   localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
   const at=Date.now()-60000;
   window.ops=[];window.fetches=[];window.saves=[];window.cancelled=[];
   const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
   window.blobs=new Set();
   URL.createObjectURL=blob=>{const id=create.call(URL,blob);blobs.add(id);return id};
   URL.revokeObjectURL=id=>{blobs.delete(id);revoke.call(URL,id)};
   window.GenieWhatsApp={request(id,json){
    const q=JSON.parse(json);ops.push(q.op);
    const v=({state:{linked:true,phase:'online',rev:1,account:'a'.repeat(64)},list:{chats:[]}})[q.op]||{};
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }};
   const url='https://example.invalid/hello';
   const preview='data:image/jpeg;base64,'+photo;
   const body='🎁 דוגמה *raw* '+url+' secret';
   const bytes=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
   const fileSize=128*1024+31;
   const clip=(kind,id,extra)=>({id:String(id),kind,media:{kind,token:String(1000+id),size:1024,caption:'',...extra}});
   const rows=[
    {id:'1',text:body,edited:true,mine:true,receipt:{status:4},reactions:[{emoji:'❤️',count:3}],ownReaction:'❤️',
     entities:[{type:'bold',offset:3,length:5},{type:'italic',offset:4,length:2},{type:'spoiler',offset:body.length-6,length:6}],
     linkPreview:{matched:url,title:'Demo'}},
    {id:'2',replyTo:'1',sender:'Test',text:'➕'},
    ...[3,4,5,6,7].map(i=>clip('photo',i,{width:512,height:512,preview:i===3?'':preview,album:'99'})),
    clip('sticker',8,{sourceType:'animated'}),
    clip('photo',9,{caption:'שלום',preview,width:700,height:900,filename:'image.jpg'}),
    clip('video',10,{preview,width:1280,height:720,seconds:5,spoiler:true}),
    {...clip('audio',11,{seconds:8,waveform:btoa('aZ1!'.repeat(16))}),mine:true,receipt:{status:2}},
    clip('file',12,{size:fileSize,filename:'דו״ח.pdf'})
   ].map((entry,i)=>({at:at+i*1000,mine:false,text:'',...entry}));
   window.genieProviders={telegram:{open(){},async request(op,q){
    if(op==='state')return {enabled:true,telegramMedia:true,account:'tg-test'};
    if(op==='list')return {chats:[{jid:'-1001',address:'tg:room',name:'Fixture',text:'',kind:'file',at,canSend:true,group:true}]};
    if(op==='thread')return {messages:structuredClone(rows)};
    if(op==='download'){
     fetches.push({id:q.id,token:q.token,thumbnail:q.thumbnail,jid:q.jid});
     const item=rows.find(r=>r.id===q.id);
     if(!item||item.media.token!==q.token||q.jid!=='-1001')return {error:'scope'};
     q.onProgress?.(item.media.size/2);
     if(window.delay===q.id)return new Promise(res=>q.signal.addEventListener('abort',()=>{
      cancelled.push(q.id);res({error:'cancelled'})
     },{once:true}));
     const data=({audio:['audio/wav',audio],photo:['image/jpeg',photo],video:['video/mp4',video],sticker:['image/jpeg',photo]})[item.kind];
     return {blob:data?new Blob([bytes(data[1])],{type:data[0]}):new Blob([new Uint8Array(fileSize)])}
    }
    return {}
   }}};
   window.expandFixture=()=>{rows.push({at:Date.now(),id:'13',text:'New'});return chatFeeds.changed('telegram')};
   window.receiveStatus=()=>{
    rows[10].receipt={status:4};
    for(const i of [2,7,10])rows[i].reactions=[{emoji:'👍',count:2}];
    return chatFeeds.changed('telegram')
   };
   window.mountSaveHost=()=>{
    const send=detail=>setTimeout(()=>dispatchEvent(new CustomEvent('genieSaveCopy',{detail})),5);
    window.GenieHost={
     prepareCopy(ticket){saves.push({ticket,chunks:[]})},
     saveTelegramCopy(ticket,name){saves.at(-1).name=name;send({ticket,ready:true})},
     copyChunk(ticket,data,last){
      saves.at(-1).chunks.push(atob(data).length);
      if(last)saves.at(-1).done=true;
      send(last?{ticket,saved:true}:{ticket,ready:true})
     },
     cancelCopy(ticket){saves.at(-1).aborted=ticket}
    }
   }
  },{audio:voice.toString('base64'),photo:media('poster.jpg'),video:media('opal.mp4')});
  await p.goto('https://example.invalid/');
  await p.evaluate(()=>waChat.start());
  const chat=p.locator('#chatRows .contact').filter({hasText:'Fixture'});
  assert.match(await chat.innerText(),/Document|מסמך/);await chat.tap();
  const rows=p.locator('#history .post[data-feed=telegram]'),row=id=>rows.nth(id-1);
  await row(12).waitFor();
  const blocked=async button=>{
   assert(await button.isVisible()&&await button.isDisabled());
   assert(await button.evaluate(el=>Number(getComputedStyle(el).opacity)<1));
   const reason=await button.getAttribute('aria-description');
   assert(reason);await button.dispatchEvent('click');
   assert.equal(await p.locator('#notice').innerText(),reason)
  };
  await blocked(p.locator('#waVideoDial'));
  await blocked(p.locator('#waGroupDial'));
  await p.tap('#roomMore');await blocked(p.locator('#menu button:has(svg.star)'));
  assert(!await p.evaluate(()=>ops.some(op=>['dial','dialGroup','fav'].includes(op))));
  assert.equal(await rows.count(),12);
  assert.equal(await p.locator('#history .stamp [data-source=telegram]').count(),12);
  assert.equal(await row(1).locator('.waReceipt[data-status="4"]').count(),1);
  assert.equal(await row(1).locator('.messageEdited,.waReactions,.waLinkCard,.waTextLink').count(),4);
  assert.equal(await row(1).locator('strong em').innerText(),'וג');
  assert.match(await row(1).locator('.caption').innerText(),/\*raw\*/);
  await row(1).locator('.tgSpoiler').click();
  assert.equal(await row(1).locator('.tgSpoiler').count(),0);
  await row(2).locator('.waQuote').click();
  assert.equal(await row(1).getAttribute('data-quote-focus'),'');
  assert.equal(await row(2).locator('.waSender').innerText(),'Test');
  const more=p.locator('#history .mediaAlbum .albumMore');
  assert.equal(await more.textContent(),'+2');
  await row(3).scrollIntoViewIfNeeded();
  await row(3).locator('.waPreview.waReady').waitFor();
  await more.click();await p.evaluate(()=>expandFixture());
  await row(13).waitFor();
  assert.equal(await more.count(),0);
  assert.equal(await p.locator('#history .mediaAlbum[data-expanded] .post').count(),5);
  await row(8).scrollIntoViewIfNeeded();
  await row(8).locator('.waSticker.waReady').waitFor();
  assert(await p.evaluate(()=>fetches.length===2&&fetches.every(x=>x.thumbnail&&['3','8'].includes(x.id))));
  const photo=row(9).locator('.waPreview'),video=row(10).locator('.waPreview');
  await photo.locator('.waThumb').waitFor();
  assert.equal(await row(9).locator('.caption').innerText(),'שלום');
  assert.equal(await video.locator('.waThumb').count(),0);
  assert.equal(await video.locator('.tgHidden').count(),1);
  await p.evaluate(()=>{mountSaveHost();window.delay='9'});
  await photo.click();await photo.getByText('50%').waitFor();
  await photo.click();await p.waitForFunction(()=>cancelled.includes('9'));
  await p.evaluate(()=>window.delay=null);await photo.click();
  await p.waitForFunction(()=>document.querySelector('#picture.waViewing img')?.naturalWidth>0);
  await p.locator('#picture .waViewerSave').click();
  await p.waitForFunction(()=>saves[0]?.done);
  assert.equal(await p.evaluate(()=>saves[0].name),'image.jpg');
  await p.locator('#closePicture').click();await video.click();
  await p.waitForFunction(()=>document.querySelector('#picture video')?.videoWidth>0);
  await p.locator('#closePicture').click();
  assert.equal(await video.locator('.waThumb').count(),0,'never leave a spoiler in the thread');
  const play=row(11).locator('.waVoiceNote .waDownload');
  await play.click();await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.currentTime>0);
  await p.evaluate(()=>{window.activeNote=document.querySelector('audio.waMedia');return receiveStatus()});
  await row(11).locator('.waReceipt[data-status="4"]').waitFor();
  assert.equal(await row(11).locator('.waReactions').count(),1);
  assert(await p.evaluate(()=>activeNote.isConnected&&!activeNote.paused&&fetches.filter(x=>['3','8','11'].includes(x.id)).length===3));
  await row(11).locator('.waRate').click();assert.equal(await p.evaluate(()=>document.querySelector('audio.waMedia').playbackRate),1.5);
  await play.click();
  const doc=row(12).locator('.waDocSave');
  await doc.evaluate(el=>el.click());
  assert.equal(await p.evaluate(()=>saves.length),1,'untrusted clicks cannot export documents');
  await doc.click();await p.waitForFunction(()=>saves[1]?.done);
  assert.deepEqual(await p.evaluate(()=>saves[1].chunks),[131072,31]);
  assert.equal(await p.evaluate(()=>saves[1].name),'דו״ח.pdf');
  await p.evaluate(()=>window.delay='12');await doc.click();await row(12).locator('.waDocCancel').click();
  await p.waitForFunction(()=>cancelled.includes('12'));
  assert(await p.evaluate(()=>saves[2].aborted===saves[2].ticket&&saves[2].ticket<0));
  await p.tap('#roomMore');await p.locator('#menu button').nth(1).tap();
  const grid=p.locator('.waGrid .waTile');
  await grid.nth(7).waitFor();
  assert.equal(await grid.count(),8);
  assert.equal(await grid.first().locator('img').count(),0,'spoiler remains hidden in the gallery');
  await grid.nth(1).tap();await row(9).locator('.bubble').waitFor();
  await p.waitForFunction(()=>document.querySelector('[data-jump]')?.chatPost?.key==='9');
  await p.tap('#roomMore');await p.locator('#menu button').first().tap();
  const search=p.locator('#chatInfo .waFind input[type=search]').first();
  await search.fill('secret');await p.locator('.waFindState').waitFor();
  await p.waitForFunction(()=>!document.querySelector('.waResults').hasAttribute('aria-busy'));
  assert.equal(await p.locator('.waFound').count(),0,'search never reveals spoiler body');
  await search.fill('.pdf');
  await p.locator('.waFound').filter({hasText:'.pdf'}).tap();
  await p.waitForFunction(()=>document.querySelector('[data-jump]')?.chatPost?.key==='12');
  await p.tap('.waFindExit');
  assert(!await p.evaluate(()=>ops.some(op=>/thread|media|preview|played|audio|document|visual|findPosts|around/i.test(op))));
  await p.locator('#leaveRoom').click();await p.waitForFunction(()=>!document.querySelector('audio.waMedia'));
  await p.waitForFunction(()=>!blobs.size);
  assert.deepEqual(errors,[]);
  console.log('Telegram room renders entities, replies, reactions, albums, sticker thumbnails, photo, video, voice, downloads and cancellation');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
