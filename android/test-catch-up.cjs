// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-unread-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.rev=1;window.requests=[];window.approve=false;
   window.GenieWhatsApp={alertFocus:jid=>window.focused=jid,request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:window.rev+(window.remoteRead?100:0)};break;
     case 'list':v.chats=r.text?[]:[{...alice,unread:window.remoteRead?0:window.pendingCount??17,at:Date.now()},{...team,unread:1}];break;
     case 'thread':
      if(r.jid===team.jid&&window.album){
       v.messages=Array.from({length:8},(_,i)=>({id:'tile'+i,kind:'photo',sender:'Group member',
        width:720,height:1280,text:'Photo',caption:'',album:'trip',albumIndex:i,at:team.at+i*1000,readEdge:i===7})).reverse()
      }else if(r.jid===team.jid){
       v.messages=[{id:'Z',kind:'text',text:'Earlier',at:team.at},{id:'A',kind:'text',text:'Sent last',mine:true,at:team.at,readEdge:true}];
       v.more=true
      }else v.messages=Array.from({length:39+window.rev},(_,i)=>({id:'item'+i,at:100000+i*1000,...(i>=43?
       {kind:'photo',album:'incoming',albumIndex:i-43,text:'Photo',width:720,height:1280}:{kind:'text',text:'Message '+i+' and some sample text'})})).reverse();
      break;
     case 'readThrough':v={ok:true,unread:r.jid===team.jid?0:38+window.rev-Number(r.id.slice(4))};break;
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    const reply=()=>{waReply(id,JSON.stringify(v));if(r.op==='thread')window.threadReady=true};
    if(r.op==='list'&&window.holdList){
     window.holdList=false;window.releaseList=()=>{delete window.releaseList;reply()};return
    }
    if(r.op==='readThrough'&&r.id==='item42'){window.releaseRead=reply;return}
    setTimeout(reply,15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.evaluate(()=>{window.opened=[];window.GenieWhatsApp.openWeb=url=>opened.push(url)});
  const reads=()=>p.evaluate(()=>requests.filter(r=>r.op==='readThrough'));
  const read=id=>p.waitForFunction(id=>requests.some(r=>r.op==='readThrough'&&r.id===id),id);
  await p.locator('#chatRows .contact').first().waitFor();
  assert.deepEqual(await reads(),[]);
  await p.locator('#chatRows .contact').first().tap();

  const line=p.locator('.waUnread'),jump=p.locator('.waCatchUp');
  await line.waitFor();
  assert.equal(await line.evaluate(el=>el.nextElementSibling.dataset.waId),'item23');
  await jump.waitFor();
  await jump.tap({trial:true}); // Wait for the room slide to finish before measuring hit targets.
  assert.equal(await jump.locator('.waDown svg').count(),1,'Use the double chevron instead of a text arrow');
  assert(await jump.evaluate(el=>{
   const rect=el.getBoundingClientRect(),glyph=el.querySelector('svg').getBoundingClientRect();
   const dx=Math.abs(glyph.left+glyph.width/2-rect.left-rect.width/2);
   return dx<1&&rect.width>=47&&rect.height>=47&&el.contains(document.elementFromPoint(glyph.x+glyph.width/2,glyph.y+glyph.height/2))
  }),'Latest must be centered and tappable');
  await p.waitForFunction(()=>requests.some(r=>r.op==='readThrough'));
  const first=(await reads())[0];
  assert.equal(first.jid,'111@s.whatsapp.net');
  assert(+first.id.slice(4)>=23&&+first.id.slice(4)<39,'opening at the divider must not consume unseen rows');
  await p.waitForFunction(n=>waChat.rows[0].unread===n,39-Number(first.id.slice(4)));
  await p.locator('#history').evaluate(h=>{h.scrollTop+=1});
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert(await p.locator('#waScrollDate').isHidden(),'Floating date must yield to the unread boundary');
  const before=await p.locator('#history').evaluate(el=>el.scrollTop);
  await p.evaluate(()=>window.rev++);
  await p.locator('.waPending').waitFor();
  assert.equal(await p.locator('.waPending').textContent(),'1');
  assert(Math.abs(before-await p.locator('#history').evaluate(el=>el.scrollTop))<4);
  assert.deepEqual(await reads(),[first],'offscreen arrival must stay unread');
  await p.evaluate(()=>{window.remoteRead=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('.waPending').waitFor({state:'hidden'});
  assert.deepEqual(await reads(),[first],'a remote read must clear the pending counter silently');
  assert(await jump.isVisible(),'keep jump-to-latest available after remote read');
  await jump.tap();await jump.waitFor({state:'hidden'});
  await p.waitForFunction(()=>{const h=document.querySelector('#history');return h.scrollHeight-h.clientHeight-h.scrollTop<3});
  await read('item40');
  await p.evaluate(()=>{window.remoteRead=false;window.rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('[data-wa-id="item41"]').waitFor();
  await read('item41');
  assert(await jump.isHidden());
  // A media viewer covers a pinned room. The new row is read only after
  // the viewer closes and the document is actually visible again.
  await p.evaluate(()=>{document.querySelector('#picture').hidden=false;window.pendingCount=0;window.rev++;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('[data-wa-id="item42"]').waitFor({state:'attached'});
  await p.waitForTimeout(260);
  assert.equal((await reads()).at(-1).id,'item41');
  assert.equal(await p.evaluate(()=>window.focused),'');
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
   document.querySelector('#picture').hidden=true
  });
  await p.waitForTimeout(260);
  assert.equal((await reads()).at(-1).id,'item41');
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await read('item42');
  await p.locator('#history').evaluate(el=>{el.scrollTop=0});
  await p.waitForTimeout(260);
  assert.deepEqual((await reads()).map(r=>r.id),[first.id,'item40','item41','item42']);
  // A slow, paged inbox can finish several frames after the room. Its
  // previous zero must not erase a new album. A subsequent remote read
  // must retire that badge without requiring the reader to touch the room.
  const delayedList=async remote=>{
   await p.evaluate(remote=>{
    window.holdList=true;window.threadReady=false;
    if(remote)window.remoteRead=true;
    else{window.pendingCount=5;window.rev+=5}
    document.dispatchEvent(new Event('visibilitychange'))
   },remote);
   await p.waitForFunction(()=>!!window.releaseList&&window.threadReady);
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  };
  await p.waitForFunction(()=>waChat.rows[0].unread===0);
  await delayedList(false);
  assert.equal(await p.locator('#history .mediaAlbum .post').count(),5);
  const badge=jump.locator('.waPending');
  assert.equal(await badge.textContent(),'5','arrival IDs must survive a delayed inbox');
  // The earlier viewport receipt was calculated before the album arrived.
  await p.evaluate(()=>{releaseRead();return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))});
  assert.equal(await badge.textContent(),'5','an older viewport receipt must not clear later arrivals');
  await p.evaluate(()=>releaseList());await p.waitForFunction(()=>waChat.rows[0].unread===5);
  await delayedList(true);
  assert.equal(await badge.textContent(),'5');
  await p.evaluate(()=>releaseList());await badge.waitFor({state:'hidden'});
  assert.equal(await p.locator('#history').evaluate(el=>el.scrollTop),0);
  assert.deepEqual((await reads()).map(r=>r.id),[first.id,'item40','item41','item42']);
  await p.locator('#leaveRoom').click();
  await p.locator('#chatRows .contact').filter({hasText:'הטיול שלנו'}).click();
  await read('A');
  assert.deepEqual((await reads()).filter(r=>r.jid==='100@g.us'),[{op:'readThrough',jid:'100@g.us',id:'A'}],
   'read through the latest persisted same-second row, even when outgoing');
  // An overflow label is not the last tile. Read only the exposed part
  // of an album, then acknowledge the rest after it is opened and scrolled.
  await p.locator('#leaveRoom').click();
  await p.evaluate(()=>{window.album=true;window.rev++;deviceInsets(390,900,32,24,390)});
  await p.locator('#chatRows .contact').filter({hasText:'הטיול שלנו'}).click();
  await p.locator('.albumMore').waitFor();
  await p.locator('#history').evaluate(h=>h.scrollTop=h.scrollHeight);
  await p.waitForTimeout(350);
  const tileReads=async()=> (await reads()).filter(r=>r.id.startsWith('tile')).map(r=>r.id);
  assert(!(await tileReads()).includes('tile7'),'covered overflow items must not be acknowledged');
  await read('tile2');
  await p.locator('.albumMore').tap();
  await p.locator('#history').evaluate(h=>h.scrollTop=h.scrollHeight);
  await read('tile7');
  assert.equal((await tileReads()).at(-1),'tile7');
  assert(await p.evaluate(()=>!requests.some(r=>r.op==='thread'&&r.flag)));
  assert.deepEqual(errors,[]);
  console.log('Visible private and group reads, unread divider, offscreen arrivals, covered and background rooms, live tail and dedup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
