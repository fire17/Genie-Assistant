// Packed chat page and Android scene adapter, using synthetic offline messages.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
(async()=>{
 const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-geometry-'));
 const file=path.join(tmp,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  browser=await chromium.launch({channel:'chrome'});
  const p=await browser.newPage({viewport:{width:390,height:980},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5500);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(portrait=>{
   const art=new Map();
   let layers=[];
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
    shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},panelGlyphs:q=>'1'.repeat(JSON.parse(q).length),
    panelArt(key,bytes){if(/^p\d+$/.test(key))art.set(key,bytes)},
    clearPanels(){layers=[]},panels(raw){
     layers=JSON.parse(raw).layers.map(l=>typeof l==='number'?layers.find(old=>old.id===l):l);
     return true
    }};
   // Match the bitmap in the actual native history display list to its DOM source.
   window.paint=id=>{
    const img=document.querySelector('[data-wa-id="'+id+'"] .waThumb');
    if(!img)return null;
    return layers.find(l=>l.kind==='history')?.paint.find(o=>o.k==='image'&&art.get(o.src)===img.src.split(',')[1])
   };
   window.painted=()=>layers.find(l=>l.kind==='history')?.paint.filter(o=>o.k==='image'&&art.has(o.src)).length;
   function sample(w,h){
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d');
    c.fillStyle='#183655';c.fillRect(0,0,w,h);
    c.fillStyle='#f6d596';c.fillRect(0,0,w,3);c.fillRect(0,h-3,w,3);
    c.fillStyle='#abcfdd';for(let y=10;y<h-6;y+=9)c.fillRect(3,y,w-8,2);
    return canvas.toDataURL('image/jpeg').split(',')[1]
   }
   const tiny={portrait:sample(36,64),landscape:sample(320,180),screen:sample(36,80),scan:sample(120,192),page:sample(240,160)};
   const at=Date.now(),chats=[{name:'Photos',jid:'a@example',at},{name:'Screens',jid:'b@example',at:at-1000},{name:'Files',jid:'c@example',at:at-2000}];
   const row=(id,kind,width,height,n)=>({id,kind,width,height,at:at-n*1000,text:'',thumbRev:'rev-'+id});
   const deleted={id:'screen',kind:'deleted',text:'Message deleted',at};
   window.ops=[];window.removed=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);let v={};
    if(r.op==='state')v={phase:'online',linked:true,rev:removed?2:1,privacyRev:+removed};
    if(r.op==='list')v={chats};
    if(r.op==='thread'){
     if(r.checkIDs)v.blocked=removed?[deleted]:[];
     else if(r.jid===chats[2].jid)v.messages=[
      {...row('scan','file',0,0,0),docThumb:true,mime:'image/png',canSave:true,filename:'screen.png',size:92000},
      {...row('page','file',240,160,1),docThumb:true,mime:'application/pdf',canSave:true,filename:'overview.pdf',size:88000}];
     else v.messages=r.jid===chats[0].jid?[row('portrait','photo',720,1280,0),row('landscape','video',0,0,1)]:
      [removed?deleted:row('screen','photo',1080,2400,0),row('expired','ephemeral',1,1,1),row('protected','once',1,1,2)]
    }
    if(r.op==='preview'){
     if(r.phase){
      window.pendingUpgrade=()=>{delete window.pendingUpgrade;waReply(id,JSON.stringify({mime:'image/jpeg',source:'photo',
       bytes:r.id==='portrait'?portrait:sample(288,640)}))};
      return
     }
     v={mime:'image/jpeg',bytes:tiny[r.id],source:r.id==='screen'?'thumbnail':'embedded',
        upgrade:r.id==='portrait'?'detail':r.id==='screen'?'original':undefined}
    }
    queueMicrotask(()=>waReply(id,JSON.stringify(v)))
   }}
  },fs.readFileSync(path.join(root,'src/chat/media/opal1.jpg'),'base64'));
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,980,32,24,0));
  const open=async jid=>{
   await p.waitForFunction(id=>window.waChat?.rows.some(t=>t.jid===id),jid);
   await p.evaluate(id=>waChat.open(waChat.rows.find(t=>t.jid===id)),jid)
  };
  const geometry=async(id,ratio,width)=>{
   await p.waitForFunction(([id,width])=>paint(id)&&document.querySelector('[data-wa-id="'+id+'"] .waThumb')?.naturalWidth===width,[id,width]);
   const result=await p.evaluate(id=>{
    const image=document.querySelector('[data-wa-id="'+id+'"] .waThumb'),frame=image.closest('.waPreview');
    const {width:w,height:h}=frame.getBoundingClientRect();
    return {w,h,fit:getComputedStyle(image).objectFit,cmd:paint(id)}
   },id);
   assert.equal(result.fit,'contain',id);
   assert(Math.abs(result.w/result.h-ratio)<.01,JSON.stringify({id,ratio,result}));
   assert.equal(result.cmd.contain,true,'native '+id+' must preserve proportions');
   assert(Math.abs(result.cmd.b[2]-result.w)<1&&Math.abs(result.cmd.b[3]-result.h)<1,'native frame diverged '+id);
   return result
  };
  await open('a@example');
  await p.waitForFunction(()=>!!window.pendingUpgrade);
  const before=await geometry('portrait',9/16,36);
  await geometry('landscape',16/9,320);
  await p.evaluate(()=>pendingUpgrade());
  const after=await geometry('portrait',9/16,720);
  assert.deepEqual([after.w,after.h],[before.w,before.h],'upgrade moved layout');
  assert.notEqual(after.cmd.src,before.cmd.src,'native painter retained blurry asset');
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await open('c@example');
  await geometry('scan',120/192,120);
  await geometry('page',240/160,240);
  assert.equal(await p.locator('#history .waDocHead:enabled').count(),2);
  assert.equal(await p.evaluate(()=>ops.filter(o=>o.op==='document').length),0);
  if(process.env.SHOTS){
   // The mock consumes draw commands without painting. Reveal the identical source for snapshots.
   const css=await p.addStyleTag({content:'#history[data-platform-paint=all]{opacity:1!important}'});
   await p.screenshot({path:path.join(process.env.SHOTS,'files.png')});
   await css.evaluate(el=>el.remove())
  }
  await p.evaluate(()=>document.querySelector('#leaveRoom').click());
  await open('b@example');
  await p.waitForFunction(()=>!!window.pendingUpgrade);
  await geometry('screen',1080/2400,36);
  await p.evaluate(()=>{window.removed=true;document.dispatchEvent(new Event('visibilitychange'))});
  await p.waitForFunction(()=>painted()===0&&document.querySelector('[data-wa-id=screen]')?.textContent.includes('Message deleted'));
  await p.evaluate(()=>pendingUpgrade());
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert.equal(await p.locator('#history .waThumb,#history .waPreview').count(),0,'late image restored restricted content');
  assert.equal(await p.evaluate(()=>painted()),0);
  const requests=await p.evaluate(()=>ops.filter(r=>r.op==='preview'||r.op==='media'));
  assert.deepEqual(requests.filter(r=>r.phase).map(r=>[r.id,r.phase,r.before]),
   [['portrait','detail','rev-portrait'],['screen','original','rev-screen']]);
  assert.deepEqual(requests.filter(r=>!r.phase).map(r=>r.id).sort(),['landscape','page','portrait','scan','screen']);
  assert.deepEqual(errors,[]);
  console.log('Chat media geometry, native drawing, progressive detail and late revocation passed')
 }finally{if(browser)await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
