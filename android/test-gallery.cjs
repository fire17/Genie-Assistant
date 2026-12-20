// Exercise the bundled gallery with synthetic handles. No device media or server.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-gallery-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5200);
  await p.route(/^https?:/,r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.route('**/genie-gallery/*',r=>r.fulfill({contentType:'image/jpeg',path:path.join(root,'src/chat/photos/sun.jpg')}));
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.supported=true;window.pages=[];window.blocks=[];window.grant='none';
   const fire=(name,detail)=>setTimeout(()=>dispatchEvent(new CustomEvent(name,{detail})),4);
   Object.assign(GenieHost,{
    galleryPage(ticket,filter,cursor){
     pages.push([filter,cursor]);
     const items=grant==='none'?[]:Array.from({length:36},(_,i)=>{
      const video=i%3===2,key=String(+cursor+i+1),id=key.padStart(92,'a');
      return {id,key,video,seconds:35,mime:video?'video/mp4':'image/jpeg',thumb:'https://appassets.androidplatform.net/genie-gallery/'+id}
     });
     fire('genieGalleryPage',{ticket,items,next:+cursor<108&&items.length?String(+cursor+36):'',access:grant})
    },
    requestGalleryAccess(){window.grant='selected';fire('genieGalleryAccess')},
    closeGallery(){window.closedGallery=true},
    galleryPick(ids){window.selected=JSON.parse(ids);return 'application/x-genie-gallery-'+'a'.repeat(32)},
    prepareCopy(ticket){window.ticket=ticket;window.blocks=[]},
    saveCopy(ticket,mime){window.exportMime=mime;fire('genieSaveCopy',window.failSave?{ticket,error:'cancelled'}:{ticket,ready:true})},
    copyChunk(ticket,data,last){
     blocks.push(data);
     fire('genieSaveCopy',last?{ticket,saved:true}:{ticket,ready:true})
    },cancelCopy(){window.aborted=true}
   });
   const at=Date.now();
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);
    const result=r.op==='state'?{phase:'online',linked:true,rev:1,visualOnce:window.supported}:
     r.op==='list'?{chats:[{jid:'111@s.whatsapp.net',name:'Example',text:'Hello',at}]}:
     r.op==='thread'?{messages:Array.from({length:50},(_,i)=>({id:'m'+i,text:'Message '+i,at:at-i*1000,kind:'text'}))}:
     r.op==='uploadVisualPart'?{staged:true}:
     r.op==='uploadVisualOnce'?window.failure?{error:window.failure}:{cached:true,id:'done'}:{};
    setTimeout(()=>waReply(id,JSON.stringify(result)),5)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const tray=p.locator('#waUpload'),send=tray.locator('.selPrimary'),close=tray.locator('.selClose'),key=tray.locator('.waVisualOnce');
  const photo=path.join(root,'src/chat/photos/sun.jpg'),video=path.join(root,'src/chat/media/opal.mp4');
  const one=s=>p.locator(s).first(),tap=s=>one(s).tap();
  const shot=async name=>{
   if(process.env.SHOTS){await p.waitForTimeout(330);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}
  };
  const swipe=async (el,dx,dy,edge=false)=>{
   const b=await el.boundingBox(),x=b.x+(edge?3:b.width/2),y=b.y+b.height/2;
   await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:8});await p.mouse.up()
  };
  const review=async (button,files)=>{
   const [chooser]=await Promise.all([p.waitForEvent('filechooser'),tap(button)]);
   assert(chooser.isMultiple());await chooser.setFiles(files);
   await p.waitForFunction(()=>document.querySelector('.meReview .selPrimary')?.disabled===false)
  };
  await tap('#chatRows .contact');await tap('#photo');
  await one('.gaEmpty .gaBrowse').waitFor();
  assert.equal(await p.evaluate(()=>grant),'none');
  await tap('.gaEmpty .gaBrowse');await one('.gaTile').waitFor();
  await shot('compact');
  assert.equal(await p.evaluate(()=>pages.length),2);
  {
    const grid=tray.locator('.waAttachGrid');
    const cells=await grid.locator('[data-attach]').evaluateAll(els=>els.map(e=>{
     const {x,y,width,height}=e.getBoundingClientRect();
     return {x,y,width,height}
    }));
    const bounds=await grid.boundingBox();
    assert.equal(cells.length,9);
    assert(cells.every(({x,y,width,height})=>width>=44&&height>=44&&
     x>=bounds.x-1&&x+width<=bounds.x+bounds.width+1&&
     y>=bounds.y-1&&y+height<=bounds.y+bounds.height+1),'All nine controls fit without scrolling');
    const first=cells.slice(0,5),second=cells.slice(5);
    assert.equal(new Set(first.map(b=>b.x)).size,5);
    for(const row of [first,second])assert.equal(new Set(row.map(b=>b.y)).size,1);
    assert(second[0].y>=first[0].y+first[0].height);
    assert.deepEqual(first.slice(0,4).map(b=>b.x),second.map(b=>b.x));
  }
  await p.waitForTimeout(245);
  const history=one('#history'),gap=()=>p.evaluate(()=>{
   const h=document.querySelector('#history');return h.scrollHeight-h.scrollTop-h.clientHeight
  });
  await history.evaluate(h=>h.scrollTop=h.scrollHeight);
  const cdp=await p.context().newCDPSession(p);
  async function dragGrid(y,dy){
   for(let i=0;i<10;i++){
    await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:160,y:y+dy*i/9}]});
    await p.waitForTimeout(19)
   }
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  }
  // A compositor fling can continue long after touchEnd. Check a settled
  // scroll and a quick tap independently, with one real tap in each case.
  await p.evaluate(()=>{
   const h=document.querySelector('#history'),jump=document.querySelector('#jumpLatest');
   const scroll=h.scrollTo.bind(h);
   h.scrollTo=(...args)=>{jumpTrace.calls++;return scroll(...args)};
   window.jumpTrace={};
   h.addEventListener('scrollend',()=>{
    if(h.scrollHeight-h.scrollTop-h.clientHeight>210)jumpTrace.end=Math.round(h.scrollTop)
   });
   for(const type of ['pointerdown','pointercancel','pointerup','click'])
    jump.addEventListener(type,()=>jumpTrace[type]=Math.round(h.scrollTop),true)
  });
  for(const mode of ['settled','quick','no-click']){
   await p.evaluate(()=>{window.jumpTrace={calls:0}});
   await dragGrid(145,290);
   await one('#jumpLatest').waitFor();
   if(mode==='quick')await p.waitForTimeout(250);
   else await p.waitForFunction(()=>Number.isFinite(jumpTrace.end));
   assert(await gap()>210);
   if(mode==='settled')await shot('jump');
   if(mode==='no-click'){
    // Replay the WebView trace even on browsers that synthesize click.
    await one('#jumpLatest').evaluate(async button=>{
     const fire=(type,x=0)=>button.dispatchEvent(new PointerEvent(type,{pointerId:7,pointerType:'touch',isPrimary:true,clientX:x}));
     fire('pointerdown');fire('pointercancel');fire('pointerup');
     fire('pointerdown');fire('pointermove',45);fire('pointerup');
     await new Promise(requestAnimationFrame);
     if(jumpTrace.calls)throw Error('A cancelled tap or drag caused a jump');
     fire('pointerdown');fire('pointerup')
    })
   }else await tap('#jumpLatest');
   try{
    await p.waitForFunction(()=>{const h=document.querySelector('#history');return h.scrollHeight-h.scrollTop-h.clientHeight<=1});
   }catch(err){
    console.error('Gallery jump',mode,await p.evaluate(()=>jumpTrace),'remaining',await gap());
    throw err
   }
   assert.equal(await p.evaluate(()=>jumpTrace.calls),1,'one jump per tap');
   assert.equal(await tray.getAttribute('data-level'),'0');
  }
  await swipe(one('.gaHandle'),0,-94);
  await one('.gaSheet[data-level="1"]').waitFor();await p.waitForTimeout(290);
  await swipe(one('.gaHandle'),0,-105);
  await one('.gaSheet[data-level="2"]').waitFor();
  await p.waitForTimeout(280);
  assert(await p.locator('#room').evaluate(r=>r.inert));
  // Interrupt a real pull with another finger. The sheet must return to its
  // full height without selecting the tile or ignoring the next drag.
  const sheet=one('.gaSheet'),full=await sheet.evaluate(el=>el.offsetHeight);
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const first={id:1,x:160,y:282};
  await touch('touchStart',{...first,y:172});
  await touch('touchMove',first);
  await one('.gaSheet[data-moving]').waitFor();
  assert(await sheet.evaluate(el=>el.offsetHeight)<full-50);
  await touch('touchStart',first,{id:2,x:240,y:345});
  await touch('touchEnd');
  assert.deepEqual(await sheet.evaluate(el=>[el.dataset.level,el.hasAttribute('data-moving'),el.style.height]),['2',false,'']);
  await p.waitForFunction(h=>document.querySelector('.gaSheet').offsetHeight===h,full);
  assert(await one('.gaFoot').isHidden());
  await dragGrid(172,150);
  await one('.gaSheet[data-level="1"]').waitFor();await p.waitForTimeout(280);
  await dragGrid(605,-130);
  await one('.gaSheet[data-level="2"]').waitFor();await p.waitForTimeout(280);
  await tap('.gaTitle');await tap('.gaFolder[data-name=camera]');
  await p.waitForFunction(()=>pages.at(-1)[0]==='camera');
  await one('.gaScroll').evaluate(v=>{v.scrollTop=v.scrollHeight});
  await p.waitForFunction(()=>pages.at(-1)[1]==='36');
  await one('.gaScroll').evaluate(v=>{v.scrollTop=0});
  await p.waitForFunction(()=>document.querySelector('.gaTile img')?.src.endsWith('a1'));
  assert(await p.locator('.gaTile').count()<60);
  const tile=n=>one('.gaTile:has(img[src$="a'+n+'"])');
  await tile(2).tap();await tile(1).tap();
  assert.equal(await tile(2).innerText(),'1');assert.equal(await tile(1).innerText(),'2');
  assert.match(await tile(2).getAttribute('aria-label'),/2.*1/);
  await one('.gaCaption').fill('Album');await shot('grid');
  await review('.gaEdit',[photo,photo]);
  assert.deepEqual(await p.evaluate(()=>selected.map(s=>s.slice(-1))),['2','1']);
  assert.equal(await one('.meReview textarea').inputValue(),'Album');
  const reviewCaption=one('.meReview textarea'),caption=one('.gaCaption'),privateKey=one('.gaSingle');
  await reviewCaption.fill('Edited first\nפריט ראשון');
  await p.locator('.waFrame').nth(1).tap();
  await p.waitForFunction(()=>document.querySelector('.meReview .selPrimary')?.disabled===false);
  assert.equal(await reviewCaption.inputValue(),'');
  await reviewCaption.fill('Second only');
  await close.tap();await one('.gaFoot').waitFor();assert.equal(await one('.gaReview bdi').textContent(),'2');
  assert.equal(await caption.inputValue(),'Edited first\nפריט ראשון');
  await tile(2).tap();assert.equal(await caption.inputValue(),'Second only');
  await p.evaluate(()=>deviceBack());
  await tile(4).tap();assert.equal(await caption.inputValue(),'','Cleared selections must not leak captions');
  await tile(4).tap();await tile(2).tap();await tile(1).tap();
  await tile(1).tap();await tap('.gaSingle');
  await tile(1).tap();
  assert.equal(await one('.gaReview bdi').textContent(),'1','No silent downgrade to an ordinary album');
  assert.equal(await privateKey.getAttribute('aria-pressed'),'true');
  assert(await one('.gaWarning').isVisible());
  await review('.gaReview',[photo]);assert.equal(await key.getAttribute('aria-pressed'),'true');
  assert.equal(await reviewCaption.inputValue(),'Edited first\nפריט ראשון');
  await reviewCaption.fill('Private\ncaption');await key.tap();await close.tap();
  assert.equal(await caption.inputValue(),'Private\ncaption');
  assert.equal(await privateKey.getAttribute('aria-pressed'),'false');
  await review('.gaReview',[photo]);await key.tap();await close.tap();
  assert.equal(await privateKey.getAttribute('aria-pressed'),'true','Privacy changes in review must persist');
  await p.evaluate(()=>deviceBack());await tile(4).tap();
  assert.equal(await caption.inputValue(),'');
  await tile(2).tap();assert.equal(await one('.gaReview bdi').textContent(),'1');
  await tile(4).tap();await tile(2).tap();
  await review('.gaReview',[photo]);assert.equal(await key.getAttribute('aria-pressed'),'true');
  assert.equal(await reviewCaption.inputValue(),'Private\ncaption');
  const size=await one('.meOverlay').evaluate(c=>[c.width,c.height]);
  await tap('.meCrop');await tap('.meRotate');await p.waitForTimeout(90);
  await swipe(one('.meGuide'),59,0,true);await shot('crop');
  await tap('.meCropDone');await shot('edited');
  const after=await one('.meOverlay').evaluate(c=>[c.width,c.height]);
  assert(after[0]<size[1]&&after[1]>=size[0]-1,JSON.stringify({size,after}));
  await p.evaluate(()=>window.failSave=true);await tap('.meSave');await p.waitForFunction(()=>window.aborted);
  assert.equal(await p.evaluate(()=>blocks.length),0);
  await p.evaluate(()=>window.failSave=false);await tap('.meSave');
  await p.waitForFunction(()=>blocks.length&&!document.querySelector('[data-saving]'));
  const saved=await p.evaluate(async()=>{
   const image=await createImageBitmap(new Blob(blocks.map(data=>Uint8Array.from(atob(data),x=>x.charCodeAt(0))),{type:exportMime}));
   return [image.width,image.height,exportMime,Math.max(...blocks.map(data=>atob(data).length))]
  });
  assert.equal(saved[2],'image/jpeg');assert(saved[3]<=128*1024);assert(Math.abs(saved[0]/saved[1]-after[0]/after[1])<.01);
  await close.tap();await p.locator('.meDiscard button').last().tap();await tap('.gaHeader .gaControl');
  await tap('#photo');await review('.gaTile:has(img[src$="a3"])',[video]);await tap('.meSave');
  await p.waitForFunction(()=>window.exportMime==='video/mp4'&&blocks.length&&!document.querySelector('[data-saving]'));
  assert.equal(await p.evaluate(()=>blocks.reduce((n,b)=>n+atob(b).length,0)),fs.statSync(video).size);
  assert.equal(await p.evaluate(()=>requests.some(r=>r.op.startsWith('upload'))),false);
  await close.tap();await tray.waitFor({state:'hidden'});
  await tap('#photo');await one('.gaTile').waitFor();
  await tap('#draft');await tray.waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>document.activeElement.id),'draft');
  // Inspect what the fake native bridge actually receives after abandoning
  // and reselecting an item. A pressed icon by itself is not proof.
  // Distinguish a missed tap during entrance from a missing page or
  // a clipped first tile. Only observe this attempt, without retrying it.
  await p.evaluate(()=>{
   const start=pages.length,events=new AbortController();
   let tapped=false,received=0;
   const options={capture:true,signal:events.signal};
   document.addEventListener('click',e=>{if(e.target.closest('[data-attach=gallery]'))tapped=true},options);
   window.addEventListener('genieGalleryPage',e=>{received+=e.detail.items.length},options);
   window.galleryAttempt=()=>{
    events.abort();
    const sheet=document.querySelector('.gaSheet');
    return {tapped,level:sheet?.dataset.level,requests:pages.length-start,received,
     height:sheet?.querySelector('.gaScroll')?.clientHeight,tiles:sheet?.querySelectorAll('.gaTile').length}
   }
  });
  try{
   await tap('#photo');await tap('[data-attach=gallery]');
   await one('.gaSheet[data-level="1"]').waitFor();
   await tile(1).tap()
  }catch(error){
   console.error('Gallery reopen',await p.evaluate(()=>galleryAttempt()));throw error
  }
  await p.evaluate(()=>{galleryAttempt();delete window.galleryAttempt});
  await caption.fill('Private delivery');await privateKey.tap();
  await tile(2).tap();await p.evaluate(()=>deviceBack());await tile(1).tap();
  await review('.gaReview',[photo]);await reviewCaption.fill('Updated\ncaption');await close.tap();
  await review('.gaReview',[photo]);await send.tap();await tray.waitFor({state:'hidden'});
  const uploads=await p.evaluate(()=>requests.filter(r=>r.op.startsWith('upload')).map(r=>[r.op,r.flag,r.op==='uploadVisualOnce'?r.text:'']));
  assert(uploads.length>1&&uploads.slice(0,-1).every(([op,flag])=>op==='uploadVisualPart'&&flag===true));
  assert.deepEqual(uploads.at(-1),['uploadVisualOnce',true,'Updated\ncaption']);
  // The keyboard must meet the same recent media as touch, even after
  // recycling earlier rows, changing width and reopening a different album.
  const view=one('.gaScroll'),focused=b=>b.evaluate(el=>el===document.activeElement);
  for(const dir of ['ltr','rtl']){
   const forward=dir==='rtl'?'ArrowLeft':'ArrowRight';
   await p.locator('#stage').evaluate((s,dir)=>s.dir=dir,dir);
   // Mount only the horizontal recents strip. No camera access.
   await p.evaluate(()=>{
    const box=document.createElement('div');
    box.style.cssText='height:80px;width:320px;position:absolute;top:180px';
    document.getElementById('glass').append(box);
    const end=genieGallery.mount(box,{open(){},choose(){}});
    window.removeStrip=()=>{end();box.remove()}
   });
   const strip=one('.gaStrip');
   await tile(1).waitFor();
   await strip.evaluate((v,x)=>v.scrollLeft=x,dir==='rtl'?-480:480);
   await tile(1).waitFor({state:'detached'});
   await tile(7).press(forward);assert(await focused(tile(8)));
   await strip.evaluate(v=>v.scrollLeft=0);await tile(1).waitFor();
   assert(await strip.evaluate(v=>v.querySelector('img').src.endsWith('a1')));
   await p.evaluate(()=>removeStrip());
   await tap('#photo');await tile(4).waitFor();
   const x=await view.locator('.gaTile').evaluateAll(list=>list.map(b=>b.getBoundingClientRect().x));
   assert.equal(x.length,4,'only the visible dock row can receive focus');
   assert.equal(x[0]<x[1],dir==='ltr');
   // A fractional viewport can leave the dock one pixel shorter than a tile.
   await view.evaluate(v=>v.style.height=(Math.floor(v.clientWidth/4)-1)+'px');
   await tile(1).press(forward);assert(await focused(tile(2)));
   await tile(4).press('Tab');assert(await focused(one('.gaHandle')));
   assert.equal(await view.evaluate(v=>v.scrollTop),0);
   await view.evaluate(v=>v.style.removeProperty('height'));
   await tap('[data-attach=gallery]');await tile(17).waitFor();
   await view.evaluate(v=>v.scrollTop=320);await tile(1).waitFor({state:'detached'});
   await tile(17).tap();await tile(17).press('ArrowDown');await p.keyboard.press(forward);
   assert(await focused(tile(22)));
   assert.equal(await tile(17).locator('.gaIndex').evaluate(b=>b.offsetLeft>b.parentElement.clientWidth/2),dir==='ltr');
   const firstVisible=()=>view.evaluate(v=>v.scrollTop*4/v.clientWidth);
   const before=await firstVisible();
   for(const width of ['320px','']){
    await view.evaluate((v,w)=>v.style.width=w,width);
    await p.waitForFunction(()=>parseFloat(document.querySelector('.gaTile').style.width)*4===document.querySelector('.gaScroll').clientWidth);
    assert.equal(await view.evaluate(v=>v.scrollLeft),0);
    assert(Math.abs(await firstVisible()-before)<.02,'keep the same row in view');
    assert(await focused(tile(22)),'resizing must not replace the active tile')
   }
   await view.evaluate(v=>v.scrollTop=0);await tile(1).waitFor();
   assert(await view.evaluate(v=>v.querySelector('.gaTile img').src.endsWith('a1')),'earlier rows return in reading order');
   await tile(1).press('Tab');assert(await focused(tile(2)));
   await tile(1).tap();
   await one('.gaTitle').press('Enter');assert(await focused(one('.gaFolder[data-name=recent]')));
   await p.keyboard.press('Tab');await p.keyboard.press('Enter');
   await p.waitForFunction(()=>pages.at(-1)[0]==='camera');await tile(1).waitFor();
   assert(await focused(one('.gaTitle')));
   assert.equal(await tile(17).innerText(),'1');assert.equal(await tile(1).innerText(),'2');
   await tile(17).tap();assert.equal(await tile(1).innerText(),'1');
   await one('.gaReview').press('Escape');assert(await focused(one('.gaTitle')));
   await p.keyboard.press('Escape');assert(await focused(one('[data-attach=gallery]')));
   await p.keyboard.press('Escape');await tray.waitFor({state:'hidden'})
  }
  assert.deepEqual(errors,[]);
  console.log('Native gallery grant, paging, drag, RTL/LTR keyboard and touch order, resize, return, one-view, crop, local image and video exports passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
