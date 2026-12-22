// Switching between the Android panels and the shared menu/selection surface
// must preserve the same message layout. The only data source is this fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');

async function exercise(browser,file,width,dir){
 const deviceScaleFactor=width===411?2.625:1;
 const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor,isMobile:true,hasTouch:true});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(6000);
 const url='https://appassets.androidplatform.net/index.html';
 await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',path:file}):r.abort());
 await page.addInitScript(()=>{
  let layers=[];
  window.layer=kind=>layers.find(l=>l.kind===kind);
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
   shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},panelTray:()=>true,panelBounds:()=>true,panelArt(){},
   clearPanels(){throw Error('Unexpected native fallback')},
   panels(raw){
    const scene=JSON.parse(raw);
    if(scene.layers.length&&scene.cssWidthPx!==innerWidth*devicePixelRatio)issues.add('Scene lost the fractional viewport width');
    layers=scene.layers.map(l=>typeof l==='number'?layers.find(x=>x.id===l):
     l.boundsOf?{...layers.find(x=>x.id===l.boundsOf),b:l.b,top:l.top}:l);
    return true
   }
  };
  const at=Date.now(),chats=[{jid:'test@s.whatsapp.net',name:'Lee',text:'Last message',at}];
  const messages=Array.from({length:20},(_,i)=>({id:'msg'+i,kind:'text',at:at-i*1000,mine:i%2===0,text:'Message '+i}));
  Object.assign(messages[1],{replyId:'msg2',reply:'Message 2',replyMine:true,text:'תודה'});
  Object.assign(messages[2],{replyId:'msg3',reply:'Message 3',replyAuthor:'Lee',replyMine:false});
  window.GenieWhatsApp={request(id,raw){
   const {op}=JSON.parse(raw),result=({state:{phase:'online',linked:true,rev:1},list:{chats},thread:{messages}})[op]||{};
   if(op==='thread')window.readThread=true;
   setTimeout(()=>waReply(id,JSON.stringify(result)),8)
  }};
  // Translate each paint operation to the same 390-unit coordinates as
  // the packaged layout. In particular scrollTop is already in logical units.
  const box=s=>{
   const r=document.querySelector(s).getBoundingClientRect();
   return [r.left,r.top,r.width,r.height].map(v=>v*390/innerWidth)
  };
  const near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<=1);
  const atBox=(l,b)=>[l.b[0]+b[0],l.b[1]+b[1]-l.top,b[2],b[3]];
  const ink=(l,b,kind='box')=>l.paint.find(p=>p.k===kind&&near(atBox(l,p.b),b));
  window.press=(name,selector,event)=>{
   const l=layer(name),b=box(selector),tap=l.taps.find(t=>near(atBox(l,t.b),b));
   if(!tap||event==='hold'&&!tap.hold)throw Error('Missing '+event+' on '+selector);
   panelClient.action(tap.id,event,0)
  };
  const bubbles=[0,1,2].map(i=>'[data-wa-id=msg'+i+'] .bubble');
  const quotes=bubbles.slice(1).map(s=>s+' .waQuote');
  const watch=['#history','#sendForm','#draft','#record','#record svg',...bubbles,...quotes];
  window.issues=new Set();
  let origins;
  window.checkFrame=()=>{
   const h=layer('history'),tray=layer('tray');
   for(const [selector,native] of [['#history',h],['#sendForm',tray]]){
    const opacity=Number(getComputedStyle(document.querySelector(selector)).opacity);
    if(opacity!==(native?0:1))issues.add(selector+' lost or duplicated during handoff')
   }
   if(!origins)return;
   for(const selector of watch)if(!near(origins[selector],box(selector)))issues.add(selector+' moved');
   if(h){
    for(const selector of bubbles){
     const fill=ink(h,origins[selector]);
     if(!fill?.stroke||!fill.inset)issues.add(selector+' missing inset outline or moved')
    }
    for(const selector of quotes){
     const c=getComputedStyle(document.querySelector(selector)),[x,y,w,height]=origins[selector];
     const left=parseFloat(c.borderLeftWidth)>0;
     const rgb=c.borderInlineStartColor.match(/\d+/g).slice(0,3).reduce((n,x)=>n*256+Number(x),0);
     const stripe=ink(h,[left?x:x+w-3,y,3,height]);
     if(!ink(h,origins[selector])||stripe?.b[2]!==3||Math.sign(stripe.rail)!==(left?1:-1)||
        (stripe.color&0xffffff)!==rgb)issues.add(selector+' missing quoted reply accent or moved')
    }
   }
   if(tray){
    const record=ink(tray,origins['#record']);
    if(!record?.gradient||!record.inset||!ink(tray,origins['#record svg'],'image'))issues.add('Record artwork moved')
   }
   if(layer('draft')&&!near(layer('draft').b,origins['#draft']))issues.add('Native editor moved')
  };
  window.anchor=()=>{origins=Object.fromEntries(watch.map(s=>[s,box(s)]));checkFrame()}
 });
 await page.goto(url);
 // 1080px / 2.625 rounds to 411 CSS px. Width error compounds down the screen.
 await page.evaluate(d=>{
  if(innerWidth===411)deviceInsets(1080,2365,84,63,0);
  else deviceInsets(innerWidth,innerHeight,32,24,0);
  document.querySelector('#stage').dir=d
 },dir);
 // A first list paint may still be replaced during hydration. Require the
 // same live row and native target on consecutive frames, then tap once in
 // that frame. A detached target is intentionally ignored by panelClient.
 await page.waitForFunction(()=>{
  const row=document.querySelector('#chatRows .contact');
  const tap=layer('contacts')?.taps.find(t=>t.label.includes('Lee'));
  if(!row||!tap||row.closest('[hidden],[inert]')||row.disabled){window.readyRow=null;return false}
  if(window.readyRow!==row||window.readyTap!==tap.id){
   window.readyRow=row;window.readyTap=tap.id;return false
  }
  press('contacts','#chatRows .contact','tap');
  function sample(){if(document.querySelector('[data-wa-id=msg0]'))checkFrame();requestAnimationFrame(sample)}
  requestAnimationFrame(sample);
  return true
 });
 const native=()=>page.waitForFunction(()=>!!(layer('history')&&layer('tray')&&layer('draft')));
 try{await native()}catch(error){
  console.error(width,dir,errors,await page.evaluate(()=>({
   threadRequested:!!window.readThread,rows:document.querySelectorAll('[data-wa-id]').length,
   layers:['contacts','history','tray','draft'].filter(layerName=>layer(layerName)),issues:[...issues]
  })));
  throw error
 }
 await page.evaluate(()=>{
  if(!layer('history').top)throw Error('Fixture must exercise scrolled history');
  anchor()
 });
 async function shared(selector){
  await page.locator(selector).waitFor();
  await page.waitForFunction(()=>!layer('history')&&!layer('tray'));
  await page.evaluate(()=>checkFrame())
 }
 for(let i=0;i<2;i++){
  await page.evaluate(()=>press('header','#roomMore','tap'));
  await shared('#menu');
  await page.touchscreen.tap(width/2,690);
  await page.locator('#menu').waitFor({state:'hidden'});
  await native()
 }
 await page.evaluate(()=>press('history','[data-wa-id=msg1] .bubble','hold'));
 await shared('#pickBar');
 await page.locator('#pickBar [data-act=cancel]').tap();
 await native();
 assert.deepEqual(await page.evaluate(()=>{checkFrame();return [...issues]}),[],dir+' chat continuity');
 assert.deepEqual(errors,[]);
 await page.close()
}
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-continuity-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  browser=await chromium.launch({channel:'chrome'});
  await exercise(browser,file,390,'ltr');
  await exercise(browser,file,411,'rtl');
  console.log('Chat layout, outlines, quote accents and Record survived menu and selection handoffs in both directions')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
