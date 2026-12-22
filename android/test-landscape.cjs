// Rotate a single packaged WebView, including overscan and a keyboard that
// reduces visual height without changing the physical orientation.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-rotation-'));
const file=path.join(dir,'chat.html');
async function check(browser,dir){
 const page=await browser.newPage({viewport:{width:390,height:860},deviceScaleFactor:2,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 try{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(4800);
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
 await page.addInitScript(()=>{
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}}
 });
 await page.goto('https://appassets.androidplatform.net/index.html');
 const q=s=>page.locator(s).first(),box=s=>q(s).boundingBox();
 let bounds;
 async function size(width,height,left=0,right=0,ime=0,resize=false){
  bounds={left,right:width-right,top:24,bottom:height-Math.max(ime,16)};
  await page.setViewportSize({width,height:resize?height-ime:height});
  await page.evaluate(frame=>deviceInsets(...frame),[width,height,24,16,ime,left,right].map(n=>n*2));
  await page.waitForFunction(w=>document.querySelector('#stage').classList.contains('landscape')===w,width>height);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
 }
 async function inside(sel,min=1){
  const r=await box(sel);
  assert(r&&r.x>=bounds.left-1&&r.y>=bounds.top-1&&r.x+r.width<=bounds.right+1&&r.y+r.height<=bounds.bottom+1&&
   r.width>=min&&r.height>=min,sel+' '+JSON.stringify({r,bounds}));return r
 }
 const disjoint=rows=>rows.forEach(({x,y,width:w,height:h},i)=>{
  for(const b of rows.slice(i+1))assert(x+w<=b.x+1||b.x+b.width<=x+1||y+h<=b.y+1||b.y+b.height<=y+1,'overlap '+JSON.stringify(rows))
 });
 await size(390,860);
 await q('#contacts .contact').waitFor();
 await page.evaluate(dir=>document.querySelector('#stage').dir=dir,dir);
 await page.evaluate(()=>document.fonts.ready);
 for(const frame of [[812,375,32,8],[660,320,0,40],[930,440,48,0],[520,360,8,0]]){
  await size(...frame);
  for(const kind of ['agents','people','both']){
   await q('#chatKinds').tap();await q('#chatKinds [data-kind='+kind+']').tap();
   assert(await q('#magicButton').isHidden());
   disjoint(await Promise.all(['#boxTitle','#searchBox','#chatKinds','#sourceSettings','#compose','#inboxMore'].map(s=>inside(s))));
  }
  await inside('#sourceStrip');
  const list=await inside('#contacts');
  assert(list.height>=85,'No space for conversations');
  assert((await inside('#appDock .dockTabs')).y>list.y+list.height);
  assert.equal(await q('.glass-content').evaluate(el=>el.offsetWidth),frame[0]-frame[2]-frame[3]);
  assert((await inside('#compose')).y<list.y);
 }
 await size(812,375,32,8);
 await q('#searchBox').focus();await size(812,375,32,8,207);
 assert(await q('#appDock').isHidden());await inside('#searchBox');await inside('#contacts',42);
 assert(await q('#sourceStrip').isHidden(),'Leave room for search results above the landscape keyboard');
 await q('#searchBox').blur();await size(390,860);
 await q('#contacts .contact').tap();await page.waitForTimeout(420);
 const field=q('#draft');await field.fill('Keep this draft');
 await field.evaluate(e=>e.setSelectionRange(3,8));
 for(const frame of [[812,375,32,8,0],[812,375,32,8,202],[700,320,0,40,178],[800,360,0,35,182,true],[390,860,0,0,316],[390,860]]){
  await size(...frame);
  const send=await inside('#send',41),line=await box('#stripe');
  const gap=frame[0]>frame[1]?9:21;
  assert(Math.abs(send.y-line.y-line.height/2-gap)<1.2,'Line is not aligned '+JSON.stringify([frame,send,line]));
  assert(Math.abs(send.width-send.height)<1);
  assert((await inside('#history')).height>=22);
  assert.deepEqual(await field.evaluate(e=>[e.value,e.selectionStart,e.selectionEnd,document.activeElement===e]),['Keep this draft',3,8,true]);
 }
 await field.press('End');await page.keyboard.type('!');
 assert.equal(await field.inputValue(),'Keep this draft!');
 // Long, wrapped bubbles change height when the width changes. An unchanged
 // pixel offset would skip to a different message on the next rotation.
 await field.blur();
 await page.evaluate(()=>{
  const h=document.getElementById('history'),post=h.querySelector('.post');
  for(let i=0;i<45;i++){
   const b=post.cloneNode(true);
   b.dataset.sample=i;
   b.querySelector('.bubble').textContent='A long sentence that wraps differently on a portrait phone and in landscape. '.repeat(i%3+1);
   h.append(b)
  }
  h.scrollTop=h.scrollHeight*.56
 });
 const reading=()=>page.evaluate(()=>{
  const h=document.getElementById('history'),top=h.getBoundingClientRect().top;
  const row=Array.from(h.querySelectorAll('.post[data-sample]')).find(e=>e.getBoundingClientRect().bottom>top);
  const r=row.getBoundingClientRect();return [row.dataset.sample,(top-r.top)/r.height]
 });
 const before=await reading();
 for(const frame of [[812,375,32,8],[390,860]]){
  await size(...frame);
  const after=await reading();
  assert.equal(after[0],before[0]);assert(Math.abs(before[1]-after[1])<.035)
 }
 await q('#history').evaluate(h=>h.scrollTop=h.scrollHeight);
 await size(820,390,25);
 assert(await q('#history').evaluate(h=>h.scrollHeight-h.scrollTop-h.clientHeight<4));
 assert.deepEqual(errors,[]);
 console.log('Landscape controls, safe edges, navigation, keyboard, focus, selection, typing and portrait return passed',dir)
 }finally{await page.close()}
}
(async()=>{
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file]);
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl'])await check(browser,dir)
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1})
