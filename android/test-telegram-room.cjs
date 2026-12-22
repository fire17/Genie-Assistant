// The real inbox and composer with isolated, synthetic message sources.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const html=require('../src/chat/build.cjs')();
const android=html.replace('})();\n</script>',()=>require('node:fs').readFileSync(require.resolve('./app/telegram.js'),'utf8')+'\n})();\n</script>');
const logo='data:image/svg+xml;base64,'+require('node:fs').readFileSync(require.resolve('../src/chat/telegram.svg'),'base64');
async function checkLogo(parent,size){
 const mark=parent.locator('.feedMark[data-source=telegram]');
 assert.equal(await mark.getAttribute('aria-label'),'Telegram');
 const image=mark.locator('img');
 assert.equal(await image.getAttribute('src'),logo);
 assert.deepEqual(await image.evaluate(async img=>{
  await img.decode();
  return [img.offsetWidth,img.offsetHeight,getComputedStyle(img).transform]
 }),[size,size,'none']);
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  for(const linked of [true,false]){
   const p=await browser.newPage({viewport:{width:393,height:851},isMobile:true,hasTouch:true});
   const errors=[];
   p.setDefaultTimeout(4400);
   p.on('pageerror',e=>errors.push(e.stack));
   await p.route('**/*',r=>{
    if(r.request().resourceType()==='document')return r.fulfill({contentType:'text/html',body:linked?android:html});
    if(r.request().url()==='https://example.invalid/telegram.js')return r.fulfill({contentType:'application/javascript',body:`
     export const feedCapabilities=true,feed=()=>window.fixtureRequest;
     const event={add(){}};
     export const create=()=>({importSession(){},getMe:()=>({id:'fixture'}),notifyLoggedIn(){},
      onNewMessage:event,onEditMessage:event,onDeleteMessage:event,onError:event})`});
    return r.abort()
   });
   await p.addInitScript(linked=>{
    if(linked)localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{telegram:true}}));
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
     const ctx=new AudioContext(),tone=ctx.createOscillator(),out=ctx.createMediaStreamDestination();
     tone.connect(out);tone.start();await ctx.resume();return out.stream
    }});
    window.ops=[];window.older=0;window.count=0;
    const at=Date.now()-30000;
    window.GenieWhatsApp={request(id,s){
     const q=JSON.parse(s);
     const v=q.op==='state'?{linked,phase:linked?'online':'idle',account:'a'.repeat(64),rev:1}:{chats:[]};
     if(!['state','list'].includes(q.op))ops.push({op:'wa-'+q.op});
     queueMicrotask(()=>waReply(id,JSON.stringify(v)))
    }};
    window.genieProviders={telegram:{paired:()=>true,open(){},async request(op,q){
     const {jid,id,maxId,text,emoji,replyTo,confirmed,kind,filename,before,blob}=q;
     if(op==='state')return {enabled:true,telegramMedia:true,account:'fixture'};
     if(op==='list')return {chats:[
      {jid:'tg.fixture.1',address:'private',name:'Orchard',at,text:'preview',entities:[{type:'bold',offset:0,length:3}],canSend:true,unread:1},
      {jid:'tg.fixture.2',address:'channel',name:'Newsroom',at,text:'',kind:'audio',seconds:10,canSend:false,group:true,broadcast:true}
     ]};
     ops.push({op,jid,id,maxId,text,emoji,replyTo,confirmed,kind,filename,before,size:blob?.size});
     if(op==='thread'){
      if(jid==='tg.fixture.2')return {messages:[{id:'2',at,text:'bulletin'}]};
      if(before){
       if(++older===1)return {error:'connection'};
       return {messages:[{id:'1',at:at-1000,text:'earlier'}]}
      }
      if(++count===1)await new Promise(r=>window.ready=r);
      return {messages:[{id:'2',at,text:'שלום from the room',replyTo:'1'},...(window.echo?[window.echo]:[]),...(window.batch||[])],before:'2'}
     }
     if(op==='send'&&text==='hi')await new Promise(resolve=>window.ack=resolve);
     if(op==='send'&&text==='again')return new Promise(resolve=>(window.confirms??=[]).push(resolve));
     if(op==='read')return {read:true};
     if(op==='react'||op==='send')return {sent:true,id:'3'};
     return {error:'scope'}
    }}};
    if(linked){
     window.fixtureRequest=genieProviders.telegram.request;
     let release=0;
     window.approvals=[];
     document.addEventListener('pointerup',e=>{if(e.isTrusted)release=performance.now()},{capture:true});
     window.GenieTelegram={paired:()=>true,load:()=>JSON.stringify({account:'fixture'}),approveSend(){
      const at=release;release=0;
      approvals.push(performance.now());return !!at&&performance.now()-at<1300
     }}
    }
   },linked);
   await p.goto('https://example.invalid/');
   await p.evaluate(english=>{document.querySelector('#stage').dir=english?'ltr':'rtl';waChat.start()},linked);
   const chat=name=>p.locator('#chatRows .contact').filter({hasText:name}),posts=p.locator('#history .post[data-feed=telegram]');
   const action=id=>p.locator('#pickBar [data-act='+id+']');
   const calls=op=>p.evaluate(op=>ops.filter(o=>o.op===op),op);
   const hold=async()=>{
    await posts.filter({has:p.locator('.caption').filter({hasText:'שלום from the room'})}).locator('.bubble').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
    await action('reply').waitFor()
   };
   await checkLogo(chat('Orchard').locator('.summary'),15);
   assert.equal(await chat('Orchard').locator('.summary strong').textContent(),'pre');
   await chat('Newsroom').locator('.voicePreview').waitFor();
   assert.equal(await chat('Newsroom').locator('.summary small').textContent(),(linked?'Voice message':'הודעה קולית')+' (0:10)');
   await chat('Orchard').tap();
   await p.waitForFunction(()=>typeof window.ready==='function');
   assert.equal((await calls('read')).length,0);
   await p.evaluate(async()=>{
    await chatFeeds.changed('telegram');await chatFeeds.changed('telegram');ready()
   });
   await posts.last().waitFor();
   await p.waitForFunction(()=>ops.some(o=>o.op==='read')&&count===2);
   assert.equal((await calls('read'))[0].maxId,'2');
   assert.match(await posts.last().innerText(),/שלום/);
   await checkLogo(p.locator('.feedRoute'),13);
   await checkLogo(posts.last().locator('.stamp'),13);
   assert(await p.locator('#camera').isVisible()&&await p.locator('#record').isVisible());
   await p.locator('#history .feedEarlier').tap();
   await p.waitForFunction(()=>older===1&&document.querySelector('#history .feedEarlier:enabled'));
   await p.tap('#roomMore');await p.locator('#menu button').first().tap();
   const results=p.locator('#chatInfo .waResults');
   await results.locator('.waLoad').tap();
   await posts.nth(1).waitFor({state:'attached'});
   await p.fill('#chatInfo .waFind input[type=search]','earlier');
   await results.locator('.waFound').filter({hasText:'earlier'}).tap();
   await posts.first().locator('.waHit').waitFor();
   await p.tap('.waFindExit');
   assert.equal((await calls('wa-findPosts')).length,0);
   assert.equal(await posts.count(),2);
   assert.match(await posts.last().locator('.waQuote').innerText(),/earlier/);
   assert.deepEqual((await calls('thread')).slice(-2).map(q=>q.before),['2','2']);
   await hold();await action('reply').tap();
   await p.fill('#draft','hi');await p.tap('#send');
   await p.waitForFunction(()=>!document.querySelector('#draft').value);
   const first=(await calls('send'))[0];
   assert(first.confirmed&&first.text==='hi'&&first.replyTo==='2'&&first.jid==='tg.fixture.1');
   assert(await p.locator('#quoteBox').isHidden());
   const optimistic=posts.filter({has:p.locator('.caption',{hasText:/^hi$/})});
   await optimistic.locator('.waReceipt[data-status="1"]').waitFor();
   assert(await optimistic.evaluate(el=>{window.sentRow=el;return el.inert}));
   assert(await p.locator('#draft').evaluate(el=>el===document.activeElement&&el.selectionStart===0&&el.selectionEnd===0));
   await p.keyboard.insertText('next draft');
   await p.locator('#draft').evaluate(el=>el.setSelectionRange(2,5));
   // A thread update can arrive ahead of the send result.
   await p.evaluate(()=>{
    window.echo={id:'3',mine:true,text:'hi',at:Date.now(),replyTo:'2',receipt:{status:2}};
    return chatFeeds.changed('telegram')
   });
   assert.equal(await optimistic.count(),1);
   await p.evaluate(()=>ack());
   await optimistic.locator('.waReceipt[data-status="2"]').waitFor();
   assert(await optimistic.evaluate(el=>el===sentRow&&!el.inert));
   assert.deepEqual(await p.locator('#draft').evaluate(el=>[el.value,el===document.activeElement,el.selectionStart,el.selectionEnd]),['next draft',true,2,5]);
   await p.fill('#draft','');
   await hold();await action('quick').tap();await p.locator('#pickBar .selReact button').first().tap();
   const [reaction]=await calls('react');
   assert(reaction.confirmed&&reaction.id==='2'&&reaction.emoji&&reaction.jid===first.jid);
   await p.tap('#photo');
   const tray=p.locator('#waUpload');
   assert.deepEqual(await tray.locator('[data-attach]').evaluateAll(bs=>bs.map(x=>x.dataset.attach)),
    ['gallery','camera','place','contact','doc','poll','event','audio','stickers']);
   assert.deepEqual(await tray.locator('[data-attach]:not([aria-disabled=true])').evaluateAll(bs=>bs.map(x=>x.dataset.attach)),['gallery','camera','doc','audio','stickers']);
   await tray.locator('[data-attach=poll]').evaluate(b=>b.click());
   assert(await tray.isVisible());
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tray.locator('[data-attach=doc]').tap()]);
   await chooser.setFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
   await tray.locator('textarea').fill('caption');await tray.locator('.selPrimary').tap();
   await tray.waitFor({state:'hidden'});
   const doc=(await calls('send'))[1];
   assert(doc?.confirmed&&doc.kind==='file'&&doc.size===7&&doc.filename==='notes.txt'&&doc.text==='caption'&&doc.jid===first.jid);
   await p.tap('#record');await p.locator('#sendNote:enabled').waitFor();
   assert(await p.locator('#hearOnce').isVisible()&&await p.locator('#hearOnce').isDisabled());
   await p.locator('#hearOnce').evaluate(b=>b.click());
   assert.equal(await p.locator('#hearOnce').getAttribute('aria-pressed'),'false');
   await p.waitForTimeout(540);
   // Encoder completion is deliberately later than the one-use native tap.
   if(linked)await p.evaluate(()=>{
    const stop=MediaRecorder.prototype.stop;
    MediaRecorder.prototype.stop=function(){
     MediaRecorder.prototype.stop=stop;
     const done=this.onstop;this.onstop=e=>setTimeout(()=>done.call(this,e),1450);
     return stop.call(this)
    };
    approvals.length=0
   });
   await p.tap('#sendNote');
   await p.waitForFunction(()=>ops.filter(q=>q.op==='send').length===3);
   await tray.waitFor({state:'hidden'});
   assert.equal((await calls('send')).length,3);
   const note=(await calls('send'))[2];
   assert(note?.confirmed&&note.kind==='audio'&&note.size>0&&note.jid===first.jid);
   if(linked){
    assert(await p.evaluate(()=>approvals.length===1&&performance.now()-approvals[0]>=1300));
    assert.equal(await p.evaluate(async()=>(await genieProviders.telegram.request('send',{
     jid:'tg.fixture.1',address:'private',confirmed:true,approved:true,transfer:'previous',kind:'audio',blob:new Blob(['x'])
    })).error),'cancelled');
   }
   await p.tap('#photo');
   const [images]=await Promise.all([p.waitForEvent('filechooser'),tray.locator('[data-attach=gallery]').tap()]);
   const pixels=await p.evaluate(()=>{
    const c=document.createElement('canvas');c.width=36;c.height=72;return c.toDataURL('image/png').split(',')[1]
   });
   await images.setFiles({name:'image.png',mimeType:'image/png',buffer:Buffer.from(pixels,'base64')});
   if(linked){
    const submit=tray.locator('.selPrimary:enabled');
    await submit.waitFor();
    await p.evaluate(()=>approvals.length=0);
    await submit.evaluate(b=>b.click());
    await tray.locator('.waFileStatus').filter({hasText:'cancelled'}).waitFor();
    assert.equal(await p.evaluate(()=>approvals.length),0);
    await tray.locator('[aria-label=Filters]').tap();await tray.locator('[aria-label=Mono]').tap();
    await p.evaluate(()=>{
     const original=HTMLCanvasElement.prototype.toBlob;
     HTMLCanvasElement.prototype.toBlob=function(...args){
      HTMLCanvasElement.prototype.toBlob=original;
      window.resumeEncoding=()=>original.apply(this,args)
     }
    });
    await submit.tap();await p.waitForFunction(()=>!!window.resumeEncoding);
    assert.equal(await p.evaluate(()=>approvals.length),1);
    await p.evaluate(()=>{window.dispatchEvent(new Event('blur'));resumeEncoding()});
    await submit.waitFor();
    assert.equal((await calls('send')).length,3,'a revoked edit cannot reach Telegram');
   }
   await tray.locator('.selPrimary:enabled').tap();await tray.waitFor({state:'hidden'});
   const photo=(await calls('send'))[3];
   assert(photo?.confirmed&&photo.kind==='photo'&&photo.size>0&&photo.jid===first.jid);
   // Identical messages are distinct user gestures. A later confirmation
   // arriving first must not consume the first send's in-flight clock.
   for(let i=0;i<2;i++){await p.fill('#draft','again');await p.tap('#send')}
   const again=posts.filter({has:p.locator('.caption',{hasText:/^again$/})});
   assert.equal(await again.locator('.waReceipt[data-status="1"]').count(),2);
   await p.evaluate(()=>{
    window.batch=[{id:'5',at:Date.now(),mine:true,text:'again'}];
    window.confirms[1]({sent:true,id:'5'})
   });
   await p.waitForFunction(()=>[...document.querySelectorAll('#history .post')].some(row=>row.chatPost.key==='5'&&!row.inert));
   await p.evaluate(()=>{batch[0].receipt={status:3};return chatFeeds.changed('telegram')});
   await again.locator('.waReceipt[data-status="3"]').waitFor();
   assert.equal(await again.count(),2);
   assert.equal(await again.locator('.waReceipt[data-status="1"]').count(),1);
   await p.evaluate(()=>{
    batch.unshift({id:'4',at:batch[0].at-1,mine:true,text:'again'});
    window.confirms[0]({sent:true,id:'4'})
   });
   await p.waitForFunction(()=>[...document.querySelectorAll('#history .post')].filter(row=>row.chatPost.text==='again'&&!row.inert).length===2);
   assert.equal(await again.count(),2);
   if(linked){
    const box=await p.locator('#record').boundingBox();
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();
    await p.locator('#voiceNote.holding:not(.pending)').waitFor();
    await p.waitForTimeout(620);await p.mouse.up();
    await p.waitForFunction(()=>ops.filter(q=>q.op==='send').length===7);
    assert.equal((await calls('send')).at(-1).kind,'audio');
    await tray.waitFor({state:'hidden'})
   }
   await p.evaluate(()=>{window.oldPost=document.querySelector('#history .post').chatPost});
   await p.tap('#leaveRoom');await chat('Newsroom').tap();
   await posts.filter({hasText:'bulletin'}).waitFor();
   assert(await p.locator('.telegramReadOnly').isVisible()&&await p.locator('#sendForm').isVisible());
   assert(await p.locator('#draft').evaluate(e=>e.readOnly));
   for(const key of ['record','photo','camera','happy']){
    assert(await p.locator('#'+key).isVisible()&&await p.locator('#'+key).isDisabled());
    await p.locator('#'+key).evaluate(b=>b.click())
   }
   assert(await tray.isHidden()&&await p.locator('#voiceNote').isHidden());
   assert(await p.evaluate(()=>!chatFeeds.telegramEligible(oldPost)&&!chatFeeds.telegramReply(oldPost)));
   assert.equal((await calls('send')).length,linked?7:6);
   assert.equal((await calls('read')).length,1);
   assert.deepEqual(await p.evaluate(()=>ops.filter(q=>/^wa-(send|react|upload|read)/.test(q.op))),[]);
   await p.tap('#leaveRoom');
   await p.evaluate(()=>chatFeeds.sources());
   await checkLogo(p.locator('.feedItem[data-provider=telegram]'),22);
   assert.equal(await p.locator('.feedItem[data-provider=whatsapp] .feedMark[data-source=whatsapp] svg.feedWhatsApp').count(),1);
   assert.deepEqual(errors,[]);
   await p.close()
  }
  console.log('Telegram composer, scoped actions, loading, pagination recovery and channel access passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
