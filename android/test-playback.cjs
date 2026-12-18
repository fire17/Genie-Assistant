// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-playback-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5500);
  // Procedural silent WAV. No account, exported messages, or recordings.
  const data=Buffer.alloc(44+9*1024*1024);
  data.write('RIFF',0);data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
  data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
  data.writeUInt32LE(16000,24);data.writeUInt32LE(32000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);
  data.write('data',36);data.writeUInt32LE(data.length-44,40);
  const urls=[];
  await p.route('**/*',async r=>{
   const req=r.request();
   if(req.resourceType()==='document')return r.fulfill({contentType:'text/html',path:file});
   if(req.resourceType()!=='media')return r.abort();
   urls.push(req.url());
   const offset=Number(req.headers().range?.match(/^bytes=(\d+)-/)?.[1]||0);
   try{await r.fulfill({body:data.subarray(offset),status:206,contentType:'audio/wav',headers:{
    'accept-ranges':'bytes','cache-control':'no-store','content-range':'bytes '+offset+'-'+(data.length-1)+'/'+data.length
   }})}catch{}
  });
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'audio',seconds:295,text:'קול',at},token='T'.repeat(26);
   window.ops=[];window.ready=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const v=r.op==='state'?{phase:'online',linked:true,rev:2}:
     r.op==='list'?{chats:[{...out,jid:'test@example',name:'אור'}]}:
     r.op==='thread'?{messages:[out,{id:'2',kind:'once',text:'(1)',at:at-1500}]}:
     r.op==='openAudio'?{token}:
     r.op==='pollAudio'?{status:ready?'ready':'loading',size:9437228,received:5000000}:{};
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows').getByText('אור').first().click();
  const key=p.locator('#history .waDownload');
  await key.waitFor();assert.equal(await key.count(),1);
  await key.click();await key.getByText('52%').waitFor();
  await key.click();await p.waitForFunction(()=>ops.some(r=>r.op==='closeAudio'));
  assert.equal(urls.length,0);
  await p.evaluate(()=>{window.ready=true});
  await key.click();
  await p.waitForFunction(()=>document.querySelector('audio.waMedia')?.duration>290);
  assert(urls.length>0&&urls.every(u=>u==='https://appassets.androidplatform.net/genie-audio/'+'T'.repeat(26)));
  await p.evaluate(()=>{document.querySelector('audio.waMedia').currentTime=284});
  await p.waitForFunction(()=>document.querySelector('audio.waMedia').currentTime>=284);
  await p.evaluate(()=>waChat.bind(null));await key.waitFor();
  await p.waitForFunction(()=>ops.filter(r=>r.op==='closeAudio').length===2);
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op==='media')),false);
  assert.deepEqual(errors,[]);
  console.log('Long note playback, private wrappers, cancel, seek and navigation cleanup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
