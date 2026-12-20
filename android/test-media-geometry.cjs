// Packed chat page and Android scene adapter, using synthetic offline messages.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
(async()=>{
 const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-geometry-'));
 const file=path.join(tmp,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  browser=await chromium.launch({channel:'chrome'});
  const p=await browser.newPage({viewport:{width:390,height:980},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5500);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(portrait=>{
   const art=new Map();
   let layers=[];
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
    shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},panelGlyphs:q=>'1'.repeat(JSON.parse(q).length),
    panelArt(key,bytes){if(/^p\d+$/.test(key))art.set(key,bytes)},
    clearPanels(){layers=[]},panels(raw){
     layers=JSON.parse(raw).layers.map(l=>typeof l==='number'?layers.find(old=>old.id===l):l);
     return true
    }};
   // Match the bitmap in the actual native history display list to its DOM source.
   window.paint=id=>{
    const img=document.querySelector('[data-wa-id="'+id+'"] .waThumb');
    if(!img)return null;
    return layers.find(l=>l.kind==='history')?.paint.find(o=>o.k==='image'&&art.get(o.src)===img.src.split(',')[1])
   };
   window.painted=()=>layers.find(l=>l.kind==='history')?.paint.filter(o=>o.k==='image'&&art.has(o.src)).length;
   window.paintedText=()=>layers.find(l=>l.kind==='history')?.paint.filter(o=>o.k==='text').map(o=>o.value).join(' ')||'';
   function sample(w,h){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d');
    c.fillStyle='#183655';c.fillRect(0,0,w,h);
    c.fillStyle='#f6d596';c.fillRect(0,0,w,3);c.fillRect(0,h-3,w,3);
    c.fillStyle='#abcfdd';for(let y=10;y<h-6;y+=9)c.fillRect(3,y,w-8,2);
    return canvas.toDataURL('image/jpeg').split(',')[1]
   }
   const tiny={portrait:sample(36,64),landscape:sample(320,180),screen:sample(36,80),scan:sample(120,192),page:sample(240,160)};
   const at=Date.now(),chats=[{name:'Photos',jid:'a@example',at},{name:'Screens',jid:'b@example',at:at-1000},{name:'Files',jid:'c@example',at:at-2000}];
   chats.push({name:'Recordings',jid:'d@example',at:at-3000});
   const row=(id,kind,width,height,n)=>({id,kind,width,height,at:at-n*1000,text:'',thumbRev:'rev-'+id});
   const deleted={id:'screen',kind:'deleted',text:'Message deleted',at};
   window.ops=[];window.removed=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);let v={};
    if(r.op==='state')v={phase:'online',linked:true,rev:removed?2:1,privacyRev:window.withdrawn?2:+removed};
    if(r.op==='list')v={chats};
    if(r.op==='openVisual')v={token:'V'.repeat(26)};
    if(r.op==='media'&&r.id.startsWith('7-'))v={mime:'image/jpeg',bytes:sample(120,120)};
    if(r.op==='pollAudio')v={status:'loading',size:6081741,received:3040871};
    if(r.op==='thread'){
     if(r.checkIDs)v.blocked=window.withdrawn&&r.jid==='b@example'&&r.checkIDs.includes('budget-39')?
      [{...deleted,id:'budget-39'}]:removed?[deleted]:[];
     else if(window.albums)v.messages=albums;
     else if(r.jid===chats[3].jid)v.messages=[
      {...row('recording','video',1080,2340,0),streamMedia:true,size:6081741,seconds:33}];
     else if(r.jid===chats[2].jid)v.messages=[
      {...row('scan','file',0,0,0),docThumb:true,mime:'image/png',canSave:true,filename:'screen.png',size:92000},
      {...row('page','file',240,160,1),docThumb:true,mime:'application/pdf',canSave:true,filename:'overview.pdf',size:88000}];
     else v.messages=r.jid===chats[0].jid?[{...row('portrait','photo',720,1280,0),mine:true,receipt:{status:4}},row('landscape','video',0,0,1)]:
      [removed?deleted:row('screen','photo',1080,2400,0),row('expired','ephemeral',1,1,1),row('protected','once',1,1,2)]
    }
    if(r.op==='preview'){
     if(r.id.startsWith('phone-')){
      const reply=v=>queueMicrotask(()=>waReply(id,JSON.stringify(v)));
      // A legacy Android host can return canFrame after a failed extraction.
      // Only an explicit deferral from a new host warrants a second request.
      if(r.id==='phone-old')return reply({canFrame:true,status:'missing'});
      if(r.flag)return reply({canFrame:true,deferredFrame:true});
      if(r.id==='phone-sleep'&&!window.suspendFrame){
       window.suspendFrame=()=>reply({canFrame:true,status:'missing'});
       return
      }
      const frame=()=>reply({mime:'image/jpeg',bytes:tiny.landscape,source:'frame'});
      if(!window.releaseFrame){window.releaseFrame=frame;return}
      return frame()
     }
     if(r.id.startsWith('budget-')){
      // A desktop preview can offer a full MP4 as a fallback. Hold the
      // response until this video has scrolled out of the visible window.
      const poster={mime:'image/jpeg',bytes:tiny.landscape,source:r.id==='budget-83'?'photo':'embedded'};
      if(r.id==='budget-39'&&window.holdReload){
       window.holdReload=false;
       window.reloadPoster=()=>waReply(id,JSON.stringify(poster));
       return
      }
      if(r.id==='budget-0'&&!window.posterHeld){
       window.posterHeld=true;
       window.releasePoster=()=>waReply(id,JSON.stringify({status:'missing',canFrame:true}));
       return
      }
      return queueMicrotask(()=>waReply(id,JSON.stringify(poster)))
     }
     if(r.id==='recording'){
      window.showPoster=()=>waReply(id,JSON.stringify({mime:'image/jpeg',source:'embedded',bytes:sample(36,78)}));
      return
     }
     if(r.phase){
      window.pendingUpgrade=()=>{delete window.pendingUpgrade;waReply(id,JSON.stringify({mime:'image/jpeg',source:'photo',
       bytes:r.id==='portrait'?portrait:sample(288,640)}))};
      return
     }
     v={mime:'image/jpeg',bytes:tiny[r.id],source:r.id==='screen'?'thumbnail':'embedded',
        upgrade:r.id==='portrait'?'detail':r.id==='screen'?'original':undefined}
    }
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }}
  },fs.readFileSync(path.join(root,'src/chat/media/opal1.jpg'),'base64'));
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,980,32,24,0));
  const open=async jid=>{
   await p.waitForFunction(id=>window.waChat?.rows.some(t=>t.jid===id),jid);
   await p.evaluate(id=>waChat.open(waChat.rows.find(t=>t.jid===id)),jid)
  };
  const geometry=async(id,ratio,width)=>{
   await p.waitForFunction(([id,width])=>paint(id)&&document.querySelector('[data-wa-id="'+id+'"] .waThumb')?.naturalWidth===width,[id,width]);
   const result=await p.evaluate(id=>{
    const image=document.querySelector('[data-wa-id="'+id+'"] .waThumb'),frame=image.closest('.waPreview');
    const {width:w,height:h}=frame.getBoundingClientRect();
    return {w,h,fit:getComputedStyle(image).objectFit,cmd:paint(id)}
   },id);
   assert.equal(result.fit,'contain',id);
   assert(Math.abs(result.w/result.h-ratio)<.01,JSON.stringify({id,ratio,result}));
   assert.equal(result.cmd.contain,true,'native '+id+' must preserve proportions');
   assert(Math.abs(result.cmd.b[2]-result.w)<1&&Math.abs(result.cmd.b[3]-result.h)<1,'native frame diverged '+id);
   return result
  };
  await open('a@example');
  await p.waitForFunction(()=>!!window.pendingUpgrade);
  const before=await geometry('portrait',9/16,36);
  // A bare photo's metadata sits opposite its download affordance, at
  // the right edge even when the chat itself runs from right to left.
  const stamp=p.locator('[data-wa-id=portrait] .waMediaMeta .stamp');
  const photoTick=await stamp.locator('.waReceipt').boundingBox(),time=await stamp.locator('time').boundingBox();
  assert(photoTick.x>time.x+time.width&&Math.abs(photoTick.y+photoTick.height/2-time.y-time.height/2)<1);
  assert(Math.abs(photoTick.x+photoTick.width-before.cmd.b[0]-before.cmd.b[2]+7)<1);
  await geometry('landscape',16/9,320);
  await p.evaluate(()=>pendingUpgrade());
  const after=await geometry('portrait',9/16,720);
  assert.deepEqual([after.w,after.h],[before.w,before.h],'upgrade moved layout');
  assert.notEqual(after.cmd.src,before.cmd.src,'native painter retained blurry asset');
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await open('c@example');
  await geometry('scan',120/192,120);
  await geometry('page',240/160,240);
  assert.equal(await p.locator('#history .waDocHead:enabled').count(),2);
  assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='document').length),0);
  if(process.env.SHOTS){
   // The mock consumes draw commands without painting. Reveal the identical source for snapshots.
   const css=await p.addStyleTag({content:'#history[data-platform-paint=all]{opacity:1!important}'});
   await p.screenshot({path:path.join(process.env.SHOTS,'files.png')});
   await css.evaluate(el=>el.remove())
  }
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  // A tall phone recording must keep its frame while waiting, decoding,
  // downloading or cancelling. The native display list must track the badge.
  await open('d@example');
  const recording=p.locator('[data-wa-id=recording] .waPreview');
  await p.waitForFunction(()=>!!window.showPoster);
  const reserved=await recording.boundingBox();
  await p.evaluate(()=>showPoster());
  const poster=await geometry('recording',9/19.5,36);
  assert(poster.h>=340&&poster.h<=355,'recording should fit the phone in portrait');
  assert.deepEqual(await recording.boundingBox(),reserved,'poster shifted the recording');
  assert.equal(await recording.getAttribute('data-media-state'),'preview');
  const download=recording.locator('.waFetch');
  assert.match(await download.innerText(),/5\.8\s*MB/);
  assert(await recording.locator('.waLength').isHidden());
  await p.waitForFunction(()=>/5\.8\s*MB/.test(paintedText())&&!/\b0:33\b/.test(paintedText()));
  const play=await recording.locator('.waPlay').boundingBox();
  assert(Math.abs(play.x+play.width/2-reserved.x-reserved.width/2)<1);
  assert(Math.abs(play.y+play.height/2-reserved.y-reserved.height/2)<1);
  const clock=await p.locator('[data-wa-id=recording] .stamp').boundingBox(),badge=await download.boundingBox();
  assert(badge.x+badge.width<clock.x&&clock.x+clock.width<=reserved.x+reserved.width+1);
  for(const item of [clock,badge])assert(item.y>reserved.y+reserved.height-55&&item.y+item.height<=reserved.y+reserved.height+1);
  assert(!await p.evaluate(()=>ops.some(r=>r.op==='openVisual'||r.op==='media')));
  // Tap the size badge through the media button as on a touchscreen.
  await p.touchscreen.tap(badge.x+badge.width/2,badge.y+badge.height/2);
  await recording.getByText('50%').waitFor();
  assert.deepEqual(await recording.boundingBox(),reserved,'transfer shifted the recording');
  await recording.click();
  await p.waitForFunction(()=>ops.some(r=>r.op==='closeAudio')&&/5\.8\s*MB/.test(paintedText()));
  assert.equal(await recording.getAttribute('data-media-state'),'preview');
  assert.deepEqual(await recording.boundingBox(),reserved,'cancelling shifted the recording');
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await open('b@example');
  await p.waitForFunction(()=>!!window.pendingUpgrade);
  await geometry('screen',1080/2400,36);
  await p.evaluate(()=>{window.removed=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>painted()===0&&document.querySelector('[data-wa-id=screen]')?.textContent.includes('Message deleted'));
  await p.evaluate(()=>pendingUpgrade());
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await p.locator('#history .waThumb,#history .waPreview').count(),0,'late image restored restricted content');
  assert.equal(await p.evaluate(()=>painted()),0);
  const requests=await p.evaluate(()=>ops.filter(r=>r.op==='preview'||r.op==='media'));
  assert.deepEqual(requests.filter(r=>r.phase).map(r=>[r.id,r.phase,r.before]),
   [['portrait','detail','rev-portrait'],['screen','original','rev-screen']]);
  assert.deepEqual(requests.filter(r=>!r.phase).map(r=>r.id).sort(),['landscape','page','portrait','recording','scan','screen']);
  await p.evaluate(()=>{
   const groups=[[1,1],[2,2],[.4,1,1],[1,1,.4],[2,1,1],[1,1,2],[1,1,1,1],[1,1,1,1,1,1]];
   window.albums=groups.flatMap((group,g)=>group.map((w,i)=>({id:g+'-'+i,album:'a'+g,kind:g===7?'photo':'video',caption:'',text:'Video',width:100*w,height:100,at:Date.now(),mine:true}))).reverse();
   Object.assign(albums.find(p=>p.id==='0-0'),{reply:'Quoted text from another message',replyId:'original'});
   Object.assign(albums.find(p=>p.id==='1-0'),{replyBlocked:true});
   Object.assign(albums.find(p=>p.id==='0-1'),{caption:'On the way to the beach · בדרך לים ☀️',reactions:[{emoji:'🔥',count:2}]});
   Object.assign(albums.find(p=>p.id==='6-0'),{reactions:[{emoji:'❤️',count:10},{emoji:'👍',count:12},{emoji:'✨',count:2}]});
   Object.assign(albums.find(p=>p.id==='7-3'),{caption:'Under the overflow'})
  });
  await open('a@example');
  await p.waitForSelector('.albumMore',{state:'attached'});
  const result=await p.evaluate(()=>{
   const boxes=[...document.querySelectorAll('.mediaAlbum')];
   const rects=boxes.map(box=>[...box.querySelectorAll('.waPreview')].map(k=>k.getBoundingClientRect()));
   const more=document.querySelector('.albumMore'),label=more.textContent;
   const h=document.querySelector('#history');
   const mutation=new MutationObserver(()=>{});
   mutation.observe(h,{childList:true,attributes:true,subtree:true});
   window.groupAlbums(h);
   const writes=mutation.takeRecords().length;mutation.disconnect();
   if(writes)throw Error('Unchanged albums caused '+writes+' extra DOM writes');
   const cell=boxes[0].querySelector('.waPreview');
   if(!cell.offsetWidth||cell.offsetHeight<=cell.offsetWidth)throw Error('portrait tiles lost their shape');
   if(!boxes.at(-1).children[3].inert)throw Error('covered poster can still be activated');
   more.click();
   if(boxes.at(-1).querySelector('.post[inert]'))throw Error('poster remained disabled after expanding');
   return [boxes.map(b=>b.dataset.album),rects[0][0].x!==rects[0][1].x,rects[1][0].y!==rects[1][1].y,label,boxes.at(-1).querySelectorAll('.waPreview')[5].offsetWidth>0]
  });
  assert.deepEqual(result,[['pair','stack','start','end','top','bottom','grid','grid'],true,true,'+3',true]);
  for(const [width,dir] of [[320,'ltr'],[390,'rtl']]){
   await p.evaluate(([w,d])=>{document.querySelector('#stage').dir=d;deviceInsets(w,980,32,24,0)},[width,dir]);
   const info=await p.evaluate(()=>{
    const cell=document.querySelector('[data-wa-id="0-1"]'),box=cell.closest('.mediaAlbum');
    const quote=document.querySelector('[data-wa-id="0-0"] .waQuote');
    const blocked=document.querySelector('[data-wa-id="1-0"] .snippet');
    if(quote.closest('.mediaAlbum')!==box||quote.scrollWidth>quote.clientWidth+1||
        !blocked.closest('.mediaAlbum')||blocked.closest('button'))throw Error('Lost or mislaid album quote');
    const parts=['.waPreview','.caption','.stamp','.waReactions'].map(sel=>cell.querySelector(sel).getBoundingClientRect());
    const reactions=document.querySelector('[data-wa-id="6-0"] .waReactions');
    return [!!box,parts[0].height>95,parts.slice(1).every((r,i)=>r.top>=parts[i].bottom-1&&r.bottom<=cell.getBoundingClientRect().bottom+1),
     cell.scrollWidth<=cell.clientWidth+1,reactions.offsetWidth<=reactions.closest('.post').offsetWidth,
     document.querySelector('[data-wa-id="7-3"] .caption').offsetHeight>0]
   });
   assert.deepEqual(info,[true,true,true,true,true,true],dir+' album captions and reactions fit their own tile')
  }
  // Navigate into the covered and hidden items from the viewer. Closing
  // should return focus to the file we just opened, even in an overflow row.
  await p.evaluate(()=>{
   const h=document.querySelector('#history');
   delete h.querySelector('.mediaAlbum:last-of-type').dataset.expanded;
   window.groupAlbums(h)
  });
  await p.locator('[data-wa-id="7-2"] .waPreview').click();
  for(const id of ['7-3','7-4']){
   await p.locator('.waViewNav button').nth(1).click();
   await p.waitForFunction(id=>ops.some(o=>o.op==='media'&&o.id===id),id)
  }
  await p.locator('#closePicture').click();
  const returned=p.locator('[data-wa-id="7-4"] .waPreview');
  assert(await returned.isVisible()&&await returned.evaluate(el=>el===document.activeElement),'reveal the active overflow item before focus returns');
  const interactions=await p.evaluate(()=>{
   const history=document.querySelector('#history'),last=history.querySelector('.mediaAlbum:last-of-type');
   delete last.dataset.expanded;
   window.groupAlbums(history);
   const tiles=[...last.querySelectorAll('.post')];
   const hidden=tiles.at(-1);
   const collapsed=hidden.offsetHeight===0;
   window.revealAlbumItem(hidden);
   const expanded=hidden.offsetHeight>0&&!last.querySelector('.albumMore');
   tiles[0].chatPost.albumSender='different-author';
   window.groupAlbums(history);
   const split=tiles[0].parentElement===history&&tiles[1].closest('.mediaAlbum')!==null;
   tiles[0].chatPost.albumSender='';
   tiles.forEach((tile,i)=>tile.chatPost.albumIndex=tiles.length-i);
   window.groupAlbums(history);
   return [collapsed,expanded,split,hidden.closest('.mediaAlbum').firstElementChild===hidden]
  });
  assert.deepEqual(interactions,[true,true,true,true]);
  // Two adjacent same-second videos alone are not an album. Preserve
  // provider, recipient, author, direction and intervening message boundaries.
  const boundaries=await p.evaluate(()=>{
   const base={wa:true,kind:'video',jid:'one@example',mine:true,at:1000,album:'shared'};
   return [{album:null},{jid:'two@example'},{mine:false},{wa:false},{album:'another'},{kind:'text'},{},{kind:'photo'}].map(change=>{
    const fragment=document.createDocumentFragment();
    for(const p of [change.album===null?{...base,album:null}:base,{...base,...change}]){
     const row=document.createElement('div');row.chatPost=p;row.className='post';fragment.append(row)
    }
    window.groupAlbums(fragment);
    return !!fragment.querySelector('.mediaAlbum')
   })
  });
  assert.deepEqual(boundaries,[false,false,false,false,false,false,true,true]);
  await p.evaluate(()=>{
   window.GenieWhatsApp.desktop=true;
   window.albums=Array.from({length:40},(_,i)=>({
    id:'budget-'+i,kind:i?'photo':'video',width:320,height:180,thumbRev:'r1',text:'',at:Date.now()-i*1000
   }))
  });
  await open('b@example');
  const budgetPoster=i=>p.locator('[data-wa-id="budget-'+i+'"] .waThumb');
  const visit=async i=>{
   await p.locator('[data-wa-id="budget-'+i+'"]').evaluate(el=>el.scrollIntoView({block:'center'}));
   await budgetPoster(i).waitFor()
  };
  await p.waitForFunction(()=>!!window.releasePoster);
  await budgetPoster(1).waitFor();
  await visit(39);
  await p.evaluate(()=>releasePoster());
  for(const i of [36,37,38])await budgetPoster(i).waitFor();
  // Revisit immediately. A brief direction reversal keeps the same decoded
  // image, even though the entire history is much taller than the screen.
  await p.evaluate(()=>{
   const key=i=>document.querySelector('[data-wa-id="budget-'+i+'"] .waPreview');
   window.firstPoster=key(39).querySelector('.waThumb');
   key(38).setAttribute('aria-busy','true');
   key(37).closest('.post').classList.add('picked');
   key(36).focus({preventScroll:true})
  });
  await visit(9);await visit(39);
  assert(await budgetPoster(39).evaluate(img=>img===firstPoster));
  await p.evaluate(()=>delete window.firstPoster);
  for(const i of [34,29,24,19,14,9])await visit(i);
  const mounted=()=>p.evaluate(()=>{
   const h=document.getElementById('history');
   return {count:h.querySelectorAll('.waThumb').length,top:h.scrollTop,height:h.scrollHeight,
    fetches:ops.filter(r=>r.op==='preview'&&r.id==='budget-39').length}
  });
  const warm=await mounted();
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'))
  });
  await p.waitForTimeout(1050);
  assert.equal(await budgetPoster(39).count(),1,'background reclaim should wait for resume');
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>!document.querySelector('[data-wa-id="budget-39"] .waThumb'));
  const cooled=await mounted();
  assert(cooled.count<warm.count&&cooled.count>0);
  assert.equal(cooled.height,warm.height);
  assert.equal(cooled.top,warm.top);
  for(const i of [9,36,37,38])assert.equal(await budgetPoster(i).count(),1,'visible or protected preview was dropped');
  await p.evaluate(()=>{
   document.querySelector('[data-wa-id="budget-38"] .waPreview').removeAttribute('aria-busy');
   document.querySelector('[data-wa-id="budget-37"]').classList.remove('picked');
   document.activeElement.blur()
  });
  await visit(39);
  const back=await mounted();
  assert.equal(back.fetches,warm.fetches,'recently retired previews should restore from cache');
  assert.equal(back.height,warm.height);
  console.log('Automatic preview retirement',JSON.stringify({before:warm.count,after:cooled.count,shift:cooled.top-warm.top,refetches:back.fetches-warm.fetches}));
  await visit(9);
  const budget=await p.evaluate(()=>{
   const h=document.querySelector('#history'),photo=h.querySelector('[data-wa-id="budget-9"] .waThumb');
   const count=()=>h.querySelectorAll('.waThumb').length;
   const before=count(),y=h.scrollTop;
   waChat.trimImages();
   return {before,after:count(),visible:photo.isConnected,shift:Math.abs(y-h.scrollTop),
    full:ops.filter(r=>r.op==='media'&&r.id==='budget-0').length}
  });
  console.log('Preview pressure and offscreen full media',JSON.stringify(budget));
  assert.equal(budget.full,0,'a delayed poster should not trigger an offscreen MP4 read');
  assert(budget.before>10&&budget.after<budget.before/2&&budget.visible&&budget.shift<1);
  await visit(1);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='preview'&&r.id==='budget-1').length),2,'released images reload on demand');
  // Reclaiming an image never entitles a late response to resurrect it.
  // The original message is revoked while a cold-cache read is in flight.
  await p.evaluate(()=>{
   window.holdReload=true;
   document.querySelector('[data-wa-id="budget-39"]').scrollIntoView({block:'center'})
  });
  await p.waitForFunction(()=>!!window.reloadPoster);
  await p.evaluate(()=>{window.withdrawn=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>document.querySelector('[data-wa-id="budget-39"]')?.textContent.includes('Message deleted'));
  await p.evaluate(()=>{reloadPoster();delete window.reloadPoster});
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await p.locator('[data-wa-id="budget-39"] .waPreview').count(),0);
  // The Android bridge can defer a whole-file fallback. While one decoder
  // works, other previews can run and a second video can scroll out of scope.
  await p.evaluate(()=>{
   window.GenieWhatsApp.desktop=false;
   for(const [i,id] of ['phone-a','phone-b','phone-old'].entries())Object.assign(albums[i],{id,kind:'video'})
  });
  await open('a@example');
  const nativeFrames=()=>p.evaluate(()=>ops.filter(r=>r.op==='preview'&&/^phone-[ab]$/.test(r.id)&&!r.flag).map(r=>r.id));
  await p.waitForFunction(()=>!!window.releaseFrame);
  await p.locator('[data-wa-id="phone-old"] .waNoPreview').waitFor();
  const initial=await nativeFrames();
  assert.equal(initial.length,1,'only one full video fallback may use the bridge');
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='preview'&&r.id==='phone-old').length),1);
  await visit(39);
  await p.evaluate(()=>releaseFrame());
  await visit(24);
  assert.deepEqual(await nativeFrames(),initial,'a queued offscreen fallback must be withdrawn');
  await p.locator('[data-wa-id="phone-a"]').evaluate(el=>el.scrollIntoView({block:'center'}));
  for(const id of ['phone-a','phone-b'])await p.locator('[data-wa-id="'+id+'"] .waThumb').waitFor();
  assert.deepEqual((await nativeFrames()).sort(),['phone-a','phone-b']);
  assert(await p.evaluate(()=>ops.filter(r=>r.op==='preview'&&r.id.startsWith('phone-')).every(r=>r.before==='r1')));
  // A backgrounded native worker may decline to decode. Don't turn this
  // transient result into a permanent missing-poster state.
  await p.evaluate(()=>window.albums=[{...albums[0],id:'phone-sleep'}]);
  await open('d@example');
  await p.waitForFunction(()=>!!window.suspendFrame);
  await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));suspendFrame()
  });
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  await p.locator('[data-wa-id="phone-sleep"] .waThumb').waitFor();
  // A handful of tall photos can span several screens. Don't churn these
  // bitmaps when the set is small enough to remain warm.
  await p.evaluate(()=>window.albums=Array.from({length:10},(_,i)=>({
   id:'budget-'+(50+i),kind:'photo',width:320,height:600,thumbRev:'r1',text:'',at:Date.now()-i*1000
  })));
  await open('d@example');await budgetPoster(50).waitFor();await visit(59);
  await p.waitForTimeout(1050);
  assert.equal(await budgetPoster(50).count(),1,'a small room should keep its first poster');
  // A warm room should reopen as cheaply as a cold one. Prime every
  // measured photo once, then count actual decoder calls on return.
  await p.evaluate(()=>window.albums=Array.from({length:24},(_,i)=>({
   id:'budget-'+(60+i),kind:'photo',width:320,height:180,thumbRev:'r1',size:5120,text:'',at:Date.now()-i*1000
  })));
  await open('a@example');await budgetPoster(60).waitFor();
  for(let i=63;i<=83;i+=4)await visit(i);
  await p.waitForFunction(()=>albums.every(m=>ops.some(r=>r.op==='preview'&&r.id===m.id)));
  const fetched=await p.evaluate(()=>{
   document.getElementById('leaveRoom').click();
   const decode=HTMLImageElement.prototype.decode;
   window.thumbCalls=0;
   HTMLImageElement.prototype.decode=function(){
    if(this.classList.contains('waThumb'))thumbCalls++;
    return decode.call(this)
   };
   return ops.filter(r=>r.op==='preview').length
  });
  await open('a@example');await budgetPoster(60).waitFor();
  const hot=await mounted();
  const calls=await p.evaluate(()=>thumbCalls);
  assert(calls>0&&calls<12,'warm reopen should only decode nearby posters: '+calls);
  assert.equal(await budgetPoster(83).count(),0);
  assert.equal(await p.locator('[data-wa-id="budget-60"] .waPreview').getAttribute('data-media-state'),'preview');
  assert.equal(await p.locator('[data-wa-id="budget-83"] .waPreview').getAttribute('data-media-state'),'opened');
  assert.equal(await p.locator('[data-wa-id="budget-83"] .waFetch').count(),0);
  await visit(83);
  assert.equal((await mounted()).height,hot.height);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='preview').length),fetched,'cached posters must remain reusable');
  console.log('Warm reopen of 24 photos',JSON.stringify({decodes:calls,visibleAndNearby:hot.count}));
  assert.deepEqual(errors,[]);
  console.log('Chat media geometry, native drawing, progressive detail and late revocation passed')
 }finally{if(browser)await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
