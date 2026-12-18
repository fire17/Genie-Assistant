// Packaged app, local media from this project, synthetic host. No account.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-visual-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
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
    const v=r.op==='state'?{phase:'online',linked:true,rev:2}:
     r.op==='list'?{chats:[{...clip,jid:'test@example',name:'אור'}]}:
     r.op==='thread'?{messages:[clip,{...clip,id:'P',kind:'photo',at:at-2000}]}:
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
  await clip.click();await clip.getByText('62%').waitFor();await clip.click();
  await p.waitForFunction(()=>ops.some(r=>r.op==='closeAudio'));assert.equal(urls.length,0);
  await p.evaluate(()=>window.ready=true);
  await clip.click();
  await p.waitForFunction(()=>document.querySelector('#picture video')?.duration>0);
  await p.evaluate(()=>{const video=document.querySelector('#picture video');video.pause();video.currentTime=video.duration*.8});
  await p.waitForFunction(()=>{const v=document.querySelector('#picture video');return v.currentTime>v.duration*.75&&!v.seeking});
  await p.locator('#closePicture').click();await clip.locator('.waThumb').waitFor();
  await photoButton.click();await p.waitForFunction(()=>document.querySelector('#picture img')?.naturalWidth>100);
  await p.locator('#closePicture').click();await photoButton.locator('.waThumb').waitFor();
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===3);
  assert(urls.some(u=>u.endsWith('P'))&&urls.some(u=>u.endsWith('V')));
  assert(await p.evaluate(()=>ops.filter(r=>r.op==='openVisual').every(r=>r.before==='r1')&&!ops.some(r=>r.op==='media')));
  assert.deepEqual(errors,[]);
  console.log('Large visual media playback and seek, no base64, cancel, frame previews and cleanup passed.')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
