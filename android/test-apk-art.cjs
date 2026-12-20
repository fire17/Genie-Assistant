// Keep Android artwork bundled, request the movie only on its own screen.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{gzipSync}=require('node:zlib'),{chromium}=require('playwright-core');
const root=path.resolve(__dirname,'..'),origin='https://appassets.androidplatform.net/';
const files=new Map([
 ['fonts/emoji.woff2',['font/woff2','src/chat/emoji.woff2']],
 ['art/home.webp',['image/webp','src/home.webp']],
 ['art/backdrop.webp',['image/webp','src/duplex/backdrop.webp']],
 ...['opal1.jpg','opal2.jpg','opal3.jpg','poster.jpg','opal.mp4'].map(name=>['art/'+name,[name.endsWith('.mp4')?'video/mp4':'image/jpeg','src/chat/media/'+name]])
]);
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-art-'));
 const file=path.join(dir,'index.html'),sun=path.join(dir,'sun.png');
 const pack=flags=>{
  execFileSync(process.execPath,['android/pack.cjs',file,sun,...flags],{cwd:root});
  return fs.readFileSync(file,'utf8')
 };
 let browser;
 try{
  execFileSync('java',['-Djava.awt.headless=true','android/PhotoAsset.java','src/chat/photos/sun.jpg',sun],{cwd:root});
  files.set('art/sun.png',['image/png',sun]);
  const full=pack([]),lean=pack(['--apk-font','--apk-art']);
  let restored=lean.replace('font-src data: '+origin+'fonts/emoji.woff2;','font-src data:;');
  for(const [name,[type,source]] of files){
   assert(lean.includes(origin+name),name);
   restored=restored.replaceAll(origin+name,'data:'+type+';base64,'+fs.readFileSync(path.resolve(root,source),'base64'))
  }
  assert(restored===full,'Android-only substitution must preserve bundled media bytes');
  console.log('Android page bytes',Buffer.byteLength(full),Buffer.byteLength(lean),'gzip',gzipSync(full).length,gzipSync(lean).length);
  browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
  async function launch(body){
   const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:900},isMobile:true,hasTouch:true});
   const requests=[],errors=[];
   p.setDefaultTimeout(4500);
   p.on('pageerror',err=>errors.push(err.message));
   await p.route('**/*',r=>{
    const req=r.request(),url=req.url(),name=url.slice(origin.length);
    if(url===origin+'index.html'&&req.resourceType()==='document')return r.fulfill({contentType:'text/html',body});
    if(!url.startsWith(origin)||!files.has(name)){errors.push('Unexpected '+req.resourceType());return r.abort()}
    requests.push(name);
    const [type,source]=files.get(name);
    return r.fulfill({contentType:type,path:path.resolve(root,source)})
   });
   await p.addInitScript(()=>{window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};});
   await p.goto(origin+'index.html');
   await p.evaluate(()=>deviceInsets(390,900,32,24,0));
   assert(!requests.some(name=>name.endsWith('.mp4')||name.endsWith('.jpg')));
   assert.deepEqual(errors,[]);
   assert(await p.evaluate(()=>window.genieReady===true));
   return {p,requests,errors}
  }
  if(process.env.GENIE_ART_BENCH){
   const samples=[[],[]];
   for(let turn=0;turn<10;turn++)for(const index of turn%2?[1,0]:[0,1]){
    const {p}=await launch(index?lean:full);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const metrics=await (await p.context().newCDPSession(p)).send('Runtime.getHeapUsage');
    const times=await p.evaluate(()=>{
     const n=performance.getEntriesByType('navigation')[0];
     return {domMs:n.domContentLoadedEventEnd,afterResponseMs:n.domContentLoadedEventEnd-n.responseEnd,
      firstPaintMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime}
    });
    samples[index].push({...times,heapKiB:metrics.usedSize/1024});
    await p.close()
   }
   const median=values=>{
    values=values.filter(Number.isFinite).sort((a,b)=>a-b);
    const a=values.length/2;
    return values.length?+((values[Math.floor(a)]+values[Math.ceil(a)-1])/2).toFixed(2):null
   };
   console.log('Ten cold pages per case, medians (embedded, local assets)',samples.map(group=>
    Object.fromEntries(Object.keys(group[0]).map(k=>[k,median(group.map(r=>r[k]))]))))
  }
  const {p,requests,errors}=await launch(lean);
  const open=p.getByText('Explore demo',{exact:true});
  if(await open.isVisible())await open.click();
  await p.locator('[data-dock="wishes"]').first().click();
  await p.locator('.wishSwitch [data-choice=library]').click();
  const images=await p.locator('.artTile img').evaluateAll(els=>Promise.all(els.map(async el=>{await el.decode();return el.naturalWidth})));
  assert(images.length>=4&&images.every(size=>size>0));
  assert(!requests.includes('art/opal.mp4'));
  await p.locator('.artTile[data-asset=film]').click();
  await p.waitForFunction(()=>document.querySelector('video.wishPreview')?.readyState>=2);
  assert(requests.includes('art/opal.mp4'));
  assert.deepEqual(errors,[]);
  console.log('Offline gallery poster and on-demand playback passed')
 }finally{fs.rmSync(dir,{recursive:true,force:true});await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
