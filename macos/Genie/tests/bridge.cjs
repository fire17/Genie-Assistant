const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright-core');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking']});
 try {
  const view=fs.readFileSync('src/chat/media-view.js','utf8');
  for(const lang of ['ltr','rtl']) {
   const page=await browser.newPage({viewport:{width:320,height:600},hasTouch:true,isMobile:true});
   await page.route('**/*',r=>r.abort());
   await page.setContent('<meta name="viewport" content="width=device-width"><style>'+fs.readFileSync('src/chat/media-view.css','utf8')+'</style><div id="stage" dir="'+lang+'"><div id="glass"><div id="stream"><button class="waPreview">Photo</button></div><div id="viewer"><img id="still"></div></div></div>');
   await page.evaluate(async view=>{
    const viewer=document.querySelector('#viewer'),still=document.querySelector('#still'),stage=document.querySelector('#stage'),stream=document.querySelector('#stream'),glass=document.querySelector('#glass');
    const blank=document.createElement('canvas');blank.width=96;blank.height=72;still.src=blank.toDataURL();await still.decode();
    let viewerKey='photo';
    const node=(tag,css)=>{const n=document.createElement(tag);n.className=css||'';return n};
    const button=(label,fn,css)=>{const b=node('button',css);b.textContent=label;b.onclick=fn;return b};
    const lineArt={},iconEl=()=>node('span');
    window.sent=0;window.ready=true;
    window.GenieHost={hasMacViewer:()=>window.ready,openMacPhoto:raw=>{if(raw.startsWith('/9j'))window.sent++}};
    const gallery=eval(view+'\ngallery');
    window.openPhoto=(video=false,allowed=true)=>gallery.open(document.querySelector('.waPreview'),video,allowed?{id:'photo'}:null);
    window.openPhoto();
    window.stale=()=>{viewerKey='different'};
   },view);
   const mac=page.getByRole('button',{name:lang==='ltr'?'View on Mac':'הצגה במק'});
   assert.ok(await mac.isVisible());
   await mac.evaluate(b=>b.click());
   assert.equal(await page.evaluate(()=>sent),0);
   await mac.tap();
   assert.equal(await page.evaluate(()=>sent),1);
   await page.evaluate(()=>stale());
   await mac.tap();
   assert.equal(await page.evaluate(()=>sent),1);
   await page.evaluate(()=>openPhoto(true));
   assert.equal(await mac.count(),0);
   await page.evaluate(()=>openPhoto(false,false));
   assert.equal(await mac.count(),0);
   await page.evaluate(()=>{ready=false;openPhoto()});
   assert.equal(await mac.count(),0);
   await page.close();
  }
  console.log('Dual direction bridge checks passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
