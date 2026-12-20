// Validate the packaged Android page against a strict, offline WebView origin.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{gzipSync}=require('node:zlib'),{chromium}=require('playwright-core');
const root=path.resolve(__dirname,'..'),font=fs.readFileSync(path.join(root,'src/chat/emoji.woff2'));
const origin='https://appassets.androidplatform.net/',asset=origin+'fonts/emoji.woff2';
function pack(folder,external){
 const file=path.join(folder,'index.html');
 execFileSync(process.execPath,['android/pack.cjs',file,...(external?['--apk-font']:[])],{cwd:root});
 return fs.readFileSync(file,'utf8')
}
async function check(browser,html,external){
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width:360,height:720},isMobile:true});
 const errors=[],requests=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(6500);
 await p.addInitScript(()=>{window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};});
 await p.route('**/*',route=>{
  const req=route.request(),url=req.url();
  if(req.resourceType()==='document'&&url===origin+'index.html')return route.fulfill({contentType:'text/html',body:html});
  requests.push([req.method(),req.resourceType(),url]);
  if(external&&url===asset)return route.fulfill({contentType:'font/woff2',body:font});
  return route.abort()
 });
 try{
  await p.goto(origin+'index.html');
  const result=await p.evaluate(async()=>{
   const glyphs='🙂👍🏽🫨👩‍💻🌈';
   const spec='28px GenieEmoji',faces=await document.fonts.load(spec,glyphs);
   const canvas=document.createElement('canvas');canvas.width=250;canvas.height=55;
   const ctx=canvas.getContext('2d');ctx.font=spec;ctx.fillText(glyphs,2,36);
   const pixels=ctx.getImageData(0,0,250,55).data;
   let color=false;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==pixels[i+1]&&pixels[i+3]){color=true;break}
   return {faces:faces.map(f=>[f.family,f.status]),color,width:ctx.measureText(glyphs).width,render:canvas.toDataURL(),
    dom:performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd}
  });
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,external?[['GET','font',asset]]:[]);
  assert.deepEqual(result.faces,[['GenieEmoji','loaded']]);
  assert(result.color&&result.width>0);
  return result
 }finally{await p.close()}
}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-font-'));
 let browser;
 try{
  const full=pack(dir,false),lean=pack(dir,true);
  const inline='data:font/woff2;base64,'+font.toString('base64');
  assert(!lean.includes(inline)&&lean.includes('font-src data: '+asset+';'));
  assert(lean.replace('font-src data: '+asset+';','font-src data:;').replace(asset,inline)===full,'Only the font URL and font policy should differ');
  assert(fs.readFileSync(path.join(root,'android/ui-host.py'),'utf8').includes("'src/chat/emoji.woff2'"));
  const saved=gzipSync(full).length-gzipSync(lean).length;
  assert(saved>font.length*.9,'UI downloads still carry the emoji font');
  browser=await chromium.launch({channel:'chrome'});
  const times=[[],[]];
  for(let i=0;i<(process.env.GENIE_FONT_BENCH?8:1);i++){
   const pair=[];
   for(const j of (i%2?[1,0]:[0,1])){
    pair[j]=await check(browser,j?lean:full,!!j);
    times[j].push(pair[j].dom)
   }
   assert(pair[0].render===pair[1].render&&pair[0].width===pair[1].width,'Emoji rendering changed')
  }
  console.log('Offline Android emoji match, HTML bytes saved',Buffer.byteLength(full)-Buffer.byteLength(lean),'gzip bytes saved',saved);
  if(process.env.GENIE_FONT_BENCH)console.log('DOMContentLoaded ms (inline, asset)',JSON.stringify(times))
 }finally{fs.rmSync(dir,{recursive:true,force:true});await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
