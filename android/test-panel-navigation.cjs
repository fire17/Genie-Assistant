// Run against the packaged Android adapter with synthetic contacts only.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright-core');
async function check(browser,html,dir){
 const p=await browser.newPage({viewport:{width:390,height:903},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  const assets=new Set();
  window.scene={rev:0,layers:[]};window.issues=[];
  window.layer=kind=>scene.layers.find(l=>l.kind===kind);
  window.GenieHost={
   overlay:()=>true,selected:()=>true,dismissOverlay(){},overlayBounds(){},paired:()=>false,lineMode:()=>'home',
   overlayAllowed:()=>true,homeAccess:()=>true,linkState:()=>'online',shareHealth(){},linkHealth(){},sharingHealth:()=>false,
   listen(){},directTap:()=>false,send(){},drafts:()=>'[]',keepDrafts(){},clearPanels(){issues.push('renderer fallback')},
   panelArt(key,bytes){
    if(key==='purge'){assets.clear();window.purged=true;return}
    if(/^[ap]\d+$/.test(key)&&(!bytes||bytes.includes('data:')||assets.has(key)))issues.push('bad thumbnail asset');
    assets.add(key)
   },
   panels(raw){
    const m=JSON.parse(raw);
    if(m.rev<=scene.rev||m.base&&m.base!==scene.rev||raw.includes('data:image/'))issues.push('bad scene packet');
    m.layers=m.layers.map(l=>typeof l==='number'?scene.layers.find(o=>o.id===l):l);
    scene=m;
    const thread=document.getElementById('glass').classList.contains('thread');
    if(layer(thread?'contacts':'history')||thread&&layer('dock'))issues.push('stale panel');
    for(const record of scene.layers){
     for(const item of record.paint){
      if(/^[ap]\d+$/.test(item.src)&&!assets.has(item.src))issues.push('unbound preview');
     }
    }
    return true
   }
  };
  window.inlineImage=mime=>{
   const img=new Image(),canvas=document.createElement('canvas');
   canvas.width=32;canvas.height=24;
   canvas.getContext('2d').fillRect(0,0,20,20);
   img.src=canvas.toDataURL(mime);return img
  };
 });
 try{
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(async direction=>{
   deviceInsets(390,903,32,24,0,0,0,740);deviceEvent('L','');deviceEvent('assist','0.83');
   deviceEvent('J',JSON.stringify({type:'ready'}));document.getElementById('stage').dir=direction;
   await new Promise(resolve=>setTimeout(resolve,150));deviceEvent('J',JSON.stringify({type:'open_messages'}))
  },dir);
  const wait=kind=>p.waitForFunction(k=>!!layer(k),kind);
  await wait('contacts');
  const nav=await p.evaluate(()=>{
   const root=()=>[document.getElementById('boxTitle').textContent,document.getElementById('exitChat').getClientRects().length];
   const arrow=svg=>[svg.querySelector('path').getAttribute('d'),getComputedStyle(svg).width,getComputedStyle(svg).scale];
   const initial=root();
   document.getElementById('compose').click();
   const back=document.getElementById('exitChat'),reference=arrow(back.querySelector('svg'));
   if(!back.getClientRects().length)throw Error('Missing Back in New Chat');
   back.click();
   const pages=['projects','wishes'].map(tab=>{
    document.querySelector('[data-dock="'+tab+'"]').click();
    const button=document.querySelector('#dockPage .titlebar button.next');
    const icon=arrow(button.querySelector('svg'));button.click();
    return [icon,document.getElementById('glass').dataset.page]
   });
   return {initial,reference,pages,returned:root()}
  });
  assert.deepEqual(nav.initial,[dir==='ltr'?'Genie':'ג׳יני',0]);
  assert.deepEqual(nav.returned,nav.initial);
  assert.equal(nav.reference[1],'27px');
  for(const [icon,page] of nav.pages){assert.deepEqual(icon,nav.reference);assert.equal(page,'chat')}
  await wait('contacts');
  await p.evaluate(()=>{
   document.getElementById('glass').dataset.wa='online';
   document.querySelector('#contacts .face').replaceChildren(inlineImage('image/jpeg'))
  });
  await p.waitForFunction(()=>layer('contacts')?.paint.some(item=>/^a\d+$/.test(item.src)&&item.rad>0));
  const recovered=await p.evaluate(()=>{
   const avatar=()=>layer('contacts').paint.find(item=>/^a\d+$/.test(item.src))?.src;
   const before=avatar();
   const rects=Range.prototype.getClientRects;
   let reads=0;
   Range.prototype.getClientRects=function(){
    if(this.startContainer.parentElement?.closest('#contacts'))reads++;
    return rects.call(this)
   };
   try{
    panelClient.travel();panelClient.travel();
    const idle=reads;
    panelClient.trimImages();panelClient.travel();
    const ok=!!avatar()&&avatar()!==before&&window.purged;
    window.purged=false;
    return {idle,ok}
   }finally{Range.prototype.getClientRects=rects}
  });
  assert.deepEqual(recovered,{idle:0,ok:true});
  async function navigate(open){
   const state=await p.evaluate(async open=>{
    if(open)document.querySelector('#contacts .contact').click();
    else document.querySelector('#leaveRoom').click();
    // The old painter must be gone even before the first animation frame.
    await Promise.resolve();
    return [document.getElementById('glass').classList.contains('thread'),scene.layers.length,
      document.querySelectorAll('[data-platform-paint]').length]
   },open);
   assert.deepEqual(state,[open,0,0])
  }
  await navigate(true);await wait('history');
  await p.evaluate(()=>{
   const button=document.createElement('button');button.className='waPreview';
   button.style.cssText='border-radius:16px;width:190px;height:125px';
   const img=inlineImage('image/webp');img.className='waThumb';
   button.append(img);document.getElementById('history').append(button)
  });
  await p.waitForFunction(()=>layer('history')?.paint.some(item=>/^p\d+$/.test(item.src)&&item.rad===16));
  await p.evaluate(()=>{document.getElementById('picture').hidden=false});
  assert.equal(await p.evaluate(()=>scene.layers.length),0);
  await p.evaluate(()=>{document.getElementById('picture').hidden=true});
  await wait('history');
  await navigate(false);await wait('contacts');
  await navigate(true);await p.waitForTimeout(55);
  await navigate(false);await p.waitForTimeout(35);
  await navigate(true);await wait('history');
  await navigate(false);await wait('contacts');
  await p.evaluate(()=>{
   document.getElementById('stage').dataset.waScreen='welcome';
   document.getElementById('glass').removeAttribute('data-wa')
  });
  assert.deepEqual(await p.evaluate(()=>[window.purged,scene.layers.length]),[true,0]);
  await p.evaluate(()=>{
   document.getElementById('glass').dataset.wa='online';
   document.getElementById('stage').removeAttribute('data-wa-screen');
   document.querySelector('#contacts .face').replaceChildren(inlineImage('image/jpeg'))
  });
  await p.waitForFunction(()=>layer('contacts')?.paint.some(item=>/^a\d+$/.test(item.src)));
  assert.deepEqual(await p.evaluate(()=>issues),[]);assert.deepEqual(errors,[]);
  console.log('Passed immediate release, reversal, local previews, viewer handoff and unlink',dir)
 }catch(error){console.error(errors,await p.evaluate(()=>({phase:document.getElementById('stage').className,glass:document.getElementById('glass').className,screen:document.getElementById('stage').getAttribute('data-wa-screen'),issues:window.issues,panels:window.scene?.layers?.map(l=>l.kind)})));throw error}finally{await p.close()}
}
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'panel-nav-'));let browser;
 try{
  const file=path.join(tmp,'app.html');
  require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',file]);
  const html=fs.readFileSync(file,'utf8');
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  for(const dir of ['rtl','ltr'])await check(browser,html,dir)
 }finally{await browser?.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
