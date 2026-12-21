// Packaged app, local media from this project, synthetic host. No account.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-visual-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(6800);
  const read=n=>fs.readFileSync(path.join(root,'src/chat/media',n));
  const large=Buffer.alloc(9*1024*1024);
  large.writeUInt32BE(large.length,0);large.write('free',4);
  const photo=Buffer.concat([read('opal1.jpg'),large]),film=Buffer.concat([read('opal.mp4'),large]);
  const urls=[];
  await p.route('**/*',async r=>{
   const req=r.request(),url=req.url();
   if(req.resourceType()==='document')return r.fulfill({contentType:'text/html',path:file});
   if(!/^https:\/\/appassets\.androidplatform\.net\/genie-audio\/[VP]{26}$/.test(url))return r.abort();
   urls.push(url);
   const movie=url.endsWith('V'),data=movie?film:photo;
   const range=req.headers().range?.match(/^bytes=(\d+)-(\d*)/);
   const offset=Number(range?.[1]||0),end=Number(range?.[2]||data.length-1);
   const headers={'accept-ranges':'bytes','cache-control':'no-store'};
   if(range)headers['content-range']='bytes '+offset+'-'+end+'/'+data.length;
   try{await r.fulfill({body:data.subarray(offset,end+1),status:range?206:200,contentType:movie?'video/mp4':'image/jpeg',headers})}catch{}
  });
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),clip={id:'V',kind:'video',seconds:10,text:'',at,thumbRev:'r1',streamMedia:true};
   window.ops=[];window.ready=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    if(r.op==='media'){
     const bytes=document.createElement('canvas').toDataURL().split(',')[1];
     window.legacyDone=()=>waReply(id,JSON.stringify({mime:'image/png',bytes}));return
    }
    if(r.op==='documentSave'){
     window.destination=()=>{window.eligible=window.waDocument.current(r.transfer);waReply(id,JSON.stringify(window.cancelSave?{error:'cancelled'}:{saved:true}));delete window.destination};
     return
    }
    const v=r.op==='document'?{token:'D'.repeat(26),size:10000000,filename:'Genie-test.jpg'}:
     r.op==='state'?{phase:'online',linked:true,rev:window.rev||2}:
     r.op==='list'?{chats:[{...clip,jid:'test@example',name:'אור'}]}:
     r.op==='thread'?{messages:[{...clip,star:!!window.starV,thumbRev:window.versionV||'r1'},{...clip,id:'P',kind:'photo',at:at-2000}]}:
     r.op==='preview'?{status:'too_large'}:
     r.op==='openVisual'?{token:r.id.repeat(26)}:
     r.op==='pollAudio'?{status:ready?'ready':'loading',size:10000000,received:6200000}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows').getByText('אור').first().click();
  const clip=p.locator('[data-wa-id=V] .waPreview'),photoButton=p.locator('[data-wa-id=P] .waPreview');
  const refresh=async(star,versionV='r1')=>{
   await p.evaluate(({star,versionV})=>{
    window.rev=(window.rev||2)+1;window.starV=star;window.versionV=versionV;
    document.dispatchEvent(new Event('visibilitychange'))
   },{star,versionV});
   await clip.locator('.messageStar').waitFor({state:star?'attached':'detached'});
   assert.equal(await clip.locator('.stamp').count(),1)
  };
  await clip.click();await clip.getByText('62%').waitFor();
  await refresh(true);
  assert.equal(await clip.getAttribute('aria-busy'),'true','a star must not abort the current download');
  await clip.click();
  await p.waitForFunction(()=>ops.some(r=>r.op==='closeAudio'));assert.equal(urls.length,0);
  await p.evaluate(()=>{
   window.ready=true;
   // Seek as soon as metadata is available. A paused decoder can expose
   // one blank canvas read after its last timeupdate, even with valid video.
   document.addEventListener('loadedmetadata',function seek({target:video}){
    if(!video.matches?.('#picture video'))return;
    document.removeEventListener('loadedmetadata',seek,true);
    video.pause();video.currentTime=video.duration*.8
   },true);
   const draw=CanvasRenderingContext2D.prototype.drawImage;
   CanvasRenderingContext2D.prototype.drawImage=function(media,...args){
    if(media instanceof HTMLVideoElement&&media.matches('#picture video')){
     CanvasRenderingContext2D.prototype.drawImage=draw;
     window.blankSample=true;return
    }
    return draw.call(this,media,...args)
   }
  });
  await clip.click();
  await p.waitForFunction(()=>document.querySelector('#picture video')?.duration>0);
  await p.waitForFunction(()=>{const v=document.querySelector('#picture video');return v.currentTime>v.duration*.75&&!v.seeking});
  await p.evaluate(()=>window.movie=document.querySelector('#picture video'));
  await refresh(false);
  assert(await p.evaluate(()=>movie.isConnected&&movie.paused&&movie.currentTime>movie.duration*.75),'metadata changes must keep the open decoder and offset');
  const save=p.locator('.waViewerSave');
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='document').length),0);
  await save.evaluate(el=>el.click());
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='document').length),0);
  await save.click();await p.waitForFunction(()=>!!window.destination);
  assert(await save.isDisabled());
  await p.evaluate(()=>{window.cancelSave=true;window.destination()});
  assert(await p.evaluate(()=>window.eligible));
  await p.waitForFunction(()=>ops.some(r=>r.op==='closeDocument'));
  const first=await p.evaluate(()=>ops.find(r=>r.op==='document'));
  assert.equal(first.phase,'visual');assert.equal(first.transfer,'V'.repeat(26));
  assert.equal(first.id,'V');assert.equal(first.before,'r1');
  await p.locator('#closePicture').click();await clip.locator('.waThumb').waitFor();
  assert(await p.evaluate(()=>window.blankSample),'the first paused video sample must exercise the blank-frame fallback');
  assert(await clip.locator('.waThumb').evaluate(img=>img.naturalWidth>0&&img.naturalHeight>0));
  await photoButton.click();await p.waitForFunction(()=>document.querySelector('#picture img')?.naturalWidth>100);
  const image=p.locator('#picture img'),nav=p.locator('.waViewNav');
  await save.click();await p.waitForFunction(()=>!!window.destination);
  await p.evaluate(()=>{window.cancelSave=false;window.destination()});
  assert(await p.evaluate(()=>window.eligible));
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeDocument').length===2);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='document').at(-1).transfer),'P'.repeat(26));
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='documentSave').length),2);
  // Browser downloads without a file picker require a scoped glass prompt.
  await p.evaluate(()=>{
   GenieWhatsApp.desktop=true;window.showSaveFilePicker=undefined;window.downloads=[];
   document.addEventListener('click',e=>{
    if(e.target.matches('a[download]')){e.preventDefault();downloads.push(e.target.download)}
   },true)
  });
  const consent=p.locator('#genieConsent');
  await save.click();assert.equal(await consent.locator('#consentDetail').textContent(),'Genie-test.jpg');
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeDocument').length===3);
  assert.deepEqual(await p.evaluate(()=>downloads),[]);
  await p.waitForFunction(()=>document.activeElement?.matches('.waViewerSave'));
  await save.click();await consent.locator('.consentGo').click();
  await p.waitForFunction(()=>downloads.length===1);
  assert.deepEqual(await p.evaluate(()=>downloads),['Genie-test.jpg']);
  await p.evaluate(()=>delete GenieWhatsApp.desktop);
  await image.dblclick();
  assert(await image.evaluate(el=>el.style.transform.includes('scale(2.5)')));
  await nav.locator('button').last().click();
  assert(await image.evaluate(el=>el.style.transform.includes('scale(1)')));
  assert.equal(await nav.locator('bdi').textContent(),'1 / 2');
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').length),3);
  const rect=await image.boundingBox(),cx=rect.x+rect.width/2,cy=rect.y+rect.height/2;
  const input=await p.context().newCDPSession(p);
  const finger=(id,dx,dy=0)=>({x:cx+dx,y:cy+dy,id});
  const touch=(type,...touchPoints)=>input.send('Input.dispatchTouchEvent',{type,touchPoints});
  const pull=async dy=>{
   await touch('touchStart',finger(1,0));
   await touch('touchMove',finger(1,0,dy))
  };
  const settled=()=>p.waitForFunction(()=>{
   const img=document.querySelector('#picture.waViewing img:not([hidden])');
   if(!img)return false;
   const t=new DOMMatrix(getComputedStyle(img).transform);
   return t.a===1&&t.f===0
  });
  await pull(42);
  assert(await image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).f>30));
  await touch('touchEnd');await settled();
  assert.notEqual(await image.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  await pull(110);await touch('touchCancel');await settled();
  await pull(28);await touch('touchMove',finger(1,100,20));await touch('touchEnd');await settled();
  await touch('touchStart',finger(1,-18),finger(2,18));
  // Pinching should transform only the photo, without repeated layout
  // reads or rewriting the zoom button for every touch sample.
  await p.evaluate(()=>{
   const view=document.querySelector('#picture'),zoom=view.querySelector('.waViewNav button:last-child');
   const rect=view.getBoundingClientRect;
   let reads=0,labels=0;
   view.getBoundingClientRect=function(){reads++;return rect.call(view)};
   const observer=new MutationObserver(records=>labels+=records.length);
   observer.observe(zoom,{childList:true,attributeFilter:['aria-label']});
   window.endProbe=()=>{delete view.getBoundingClientRect;observer.disconnect();return {reads,labels}}
  });
  for(let x=22;x<=50;x+=4)await touch('touchMove',finger(1,-x),finger(2,x));
  const probe=await p.evaluate(()=>endProbe());
  assert(probe.reads<=1&&probe.labels<=2,JSON.stringify(probe));
  // Lifting one finger after a pinch must let the other keep panning.
  const offsetX=()=>image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).e);
  await touch('touchEnd',finger(2,50));
  const beforePan=await offsetX();
  await touch('touchMove',finger(1,20));
  await touch('touchEnd');
  assert(Math.abs(await offsetX()-beforePan-70)<2,'the finger left on the photo should pan without a second touch');
  assert(await image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a>2));
  // A portrait pan can put the entire photo outside a rotated viewport.
  const rotate=async(width,height)=>{
   await p.setViewportSize({width,height});
   await p.evaluate(([w,h])=>deviceInsets(w,h,32,24,0),[width,height]);
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  };
  await touch('touchStart',finger(1,-160));await touch('touchMove',finger(1,155));await touch('touchEnd');
  assert(await offsetX()>300);
  await rotate(820,390);
  const landscape=await image.boundingBox();
  assert(Math.abs(landscape.x+landscape.width/2-410)<2,'a narrower photo should be centered in landscape');
  assert(await image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a>2),'rotation must preserve zoom');
  await rotate(390,900);
  await nav.locator('button').last().click();
  // A viewport change under a short pull must not turn it into a dismissal.
  await p.mouse.move(cx,cy);await p.mouse.down();await p.mouse.move(cx,cy+38);
  await rotate(390,700);await p.mouse.up();await settled();
  await rotate(390,900);
  // At minimum zoom the end of a pinch is not a new swipe.
  await touch('touchStart',finger(1,-50),finger(2,50));
  await touch('touchMove',finger(1,-20),finger(2,20));
  await touch('touchEnd',finger(2,20));
  await touch('touchMove',finger(1,0,110));
  await touch('touchEnd');await settled();
  // A second finger takes over a pull. Once zoomed, a long drag pans only.
  await pull(26);
  await touch('touchStart',finger(1,0,26),finger(2,36,26));
  await touch('touchMove',finger(1,-32,26),finger(2,68,26));
  await touch('touchEnd');
  assert(await image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a>2));
  await pull(110);await touch('touchEnd');
  assert(await image.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a>2));
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').length),3);
  await nav.locator('button').last().click();
  const delta=await p.locator('#stage').evaluate(s=>s.dir==='ltr'?-70:70);
  await touch('touchStart',finger(1,0));
  await touch('touchMove',finger(1,delta));
  await touch('touchEnd');
  await p.locator('#picture video').waitFor();
  assert.equal(await nav.locator('bdi').textContent(),'2 / 2');
  await p.locator('#picture video').press('ArrowLeft');
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').length),4);
  await p.locator('#closePicture').click();await photoButton.locator('.waThumb').waitFor();
  assert.equal(await nav.isVisible(),false);
  assert(await clip.evaluate(el=>el===document.activeElement));
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===4);
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('#stage').evaluate(s=>s.dir=s.dir==='ltr'?'rtl':'ltr');
  await photoButton.click();await image.waitFor();await settled();
  assert.equal(await nav.getAttribute('aria-label'),delta>0?'Media controls':'פקדי מדיה');
  await pull(42);await touch('touchEnd');await settled();
  assert.equal(await image.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  await pull(110);await touch('touchEnd');
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===5);
  assert.equal(await nav.isVisible(),false);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').length),5);
  await clip.click();await p.locator('#picture video').waitFor();
  await refresh(true,'r2');
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===6);
  assert.equal(await p.locator('#picture video').count(),0,'a different media revision must retire the old viewer');
  assert(urls.some(u=>u.endsWith('P'))&&urls.some(u=>u.endsWith('V')));
  assert(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').every(r=>r.before==='r1')&&!ops.some(r=>r.op==='media')));
  // A late legacy response must not replace the newer viewer or reopen
  // behind another screen. Direct clips must stop on hide, without a token.
  await p.route('**/genie-direct/**',r=>r.request().url().endsWith('/preview')?
   r.fulfill({contentType:'image/jpeg',body:read('opal1.jpg')}):r.fulfill({contentType:'video/mp4',body:read('opal.mp4')}));
  await p.evaluate(()=>{
   function item(post){
    const row=document.createElement('div'),bubble=document.createElement('div');
    row.className='post';bubble.className='bubble';row.append(bubble);
    waChat.media(post,bubble);document.querySelector('#history').append(row);
    return bubble.querySelector('.waPreview')
   }
   window.directKey=item({id:'direct:fixture',kind:'video',direct:true,token:'f'.repeat(64)});
   window.legacyKey=item({jid:'test@example',id:'legacy',kind:'photo'});
   legacyKey.click()
  });
  await p.waitForFunction(()=>!!window.legacyDone);
  await clip.click();await p.locator('#picture video').waitFor();
  await p.evaluate(()=>{window.liveVideo=document.querySelector('#picture video');legacyDone()});
  assert(await p.evaluate(()=>liveVideo.isConnected&&!legacyKey.hasAttribute('aria-busy')));
  await p.locator('#closePicture').click();
  await p.evaluate(()=>{legacyKey.click();legacyDone()});
  await p.waitForFunction(()=>document.querySelector('#picture:not([hidden]) img')?.src.startsWith('data:image/png'));
  await p.locator('#closePicture').click();
  await p.evaluate(()=>directKey.click());
  await p.waitForFunction(()=>document.querySelector('#picture video')?.duration>0);
  await p.evaluate(()=>document.querySelector('#picture video').play());
  await p.evaluate(()=>{
   window.localVideo=document.querySelector('#picture video');
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'))
  });
  assert(await p.evaluate(()=>localVideo.paused&&!localVideo.isConnected&&!localVideo.hasAttribute('src')));
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))});
  assert.equal(await nav.isVisible(),false);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='closeAudio').length),7);
  assert.deepEqual(errors,[]);
  console.log('Large media playback, save, seek, zoom, pull dismissal, reduced motion, focus return and cleanup passed.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
