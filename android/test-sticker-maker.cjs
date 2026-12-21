// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-maker-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),out={id:'1',kind:'text',mine:true,text:'בדיקה',at};
   const first={jid:'test@example',name:'צוות',...out};
   const items=['🌈','✨','🐢','🪷','🌻','🌴','🌍','💌','🍉'].map((icon,i)=>({jid:'source@example',id:'s'+i,favorite:i===3,icon}));
   window.ops=[];window.choice='cancelled';
   window.GenieWhatsApp={singleTapUploads:()=>true,request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const item=items.find(i=>i.id===r.id);
    let v=r.op==='state'?{phase:'online',linked:true,rev:1}:
     r.op==='list'?{chats:[first]}:
     r.op==='thread'?{messages:[out]}:
     r.op==='stickers'?{items:items.filter(i=>!r.flag||i.favorite)}:
     r.op==='favoriteSticker'?{favorite:item.favorite=r.flag}:
     r.op==='sendMadeSticker'?choice?{error:choice}:{id:'new',cached:true}:{};
    if(r.op==='preview'){
     const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
     canvas.width=canvas.height=90;c.font='64px sans-serif';c.fillText(item.icon,3,69);
     v={bytes:canvas.toDataURL('image/webp').split(',')[1],mime:'image/webp',source:'sticker'}
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),12)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows').getByText('צוות').first().click();
  const q=s=>p.locator(s);
  await q('#draft').fill('draft');
  await q('#happy').tap();await q('#stickerSwitch').tap();
  async function shot(name){
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})
  }
  const source=await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=400;c.height=320;
   const ctx=c.getContext('2d');ctx.fillStyle='#bcf4e9';ctx.fillRect(0,0,400,320);
   ctx.fillStyle='#5147c9';ctx.beginPath();ctx.arc(200,160,128,0,2*Math.PI);ctx.fill();
   ctx.fillStyle='#bcf4e9';for(const x of [150,250]){ctx.beginPath();ctx.arc(x,143,16,0,2*Math.PI);ctx.fill()}
   ctx.strokeStyle='#bcf4e9';ctx.lineWidth=14;ctx.lineCap='round';ctx.beginPath();ctx.arc(200,157,69,.2*Math.PI,.8*Math.PI);ctx.stroke();
   return c.toDataURL('image/png').split(',')[1]
  });
  const pick=async buffer=>{
   const request=p.waitForEvent('filechooser');
   await q('.makeSticker').tap();const chooser=await request;
   await chooser.setFiles({name:'private-name.png',mimeType:'image/png',buffer})
  };
  const choose=()=>pick(Buffer.from(source,'base64'));
  const canvas=q('.makeCanvas canvas');
  const alpha=(x,y)=>canvas.evaluate((c,[a,b])=>c.getContext('2d').getImageData(a,b,1,1).data[3],[x,y]);
  const sends=()=>p.evaluate(()=>ops.filter(r=>r.op==='sendMadeSticker'));
  await choose();await q('.makeSend:enabled').waitFor();
  assert.equal(await q('.makeDest strong').textContent(),'צוות');
  assert.equal(await alpha(5,5),0);assert.equal(await alpha(75,120),255);
  await shot('design');
  await q('.makeCut').tap();assert(await q('.makeSend').isDisabled());
  const rect=await canvas.boundingBox();
  await p.touchscreen.tap(rect.x+.15*rect.width,rect.y+.25*rect.height);
  await q('.makeSend:enabled').waitFor();
  assert.equal(await alpha(75,120),0);
  assert.equal(await alpha(200,236),255); // matching colour inside the outlined subject
  assert.equal(await alpha(256,256),255);
  await shot('cut');
  await q('.makeReset').tap();
  await q('.makeShape button').last().tap();
  assert.equal(await alpha(62,115),0);
  await q('.makeSlider input').first().fill('21');
  assert.equal(await alpha(256,64),0);
  assert.equal((await sends()).length,0);
  await q('.makeSend').tap();await q('.makeSend:enabled').waitFor();
  assert(await q('.makeBody').isVisible());
  const [first]=await sends();
  assert.deepEqual(Object.keys(first).sort(),['jid','name','op','sticker','text','transfer']);
  const intents=await p.evaluate(()=>ops.filter(r=>['beginUpload','sendMadeSticker'].includes(r.op)).map(({op,jid,transfer,kind})=>[op,jid,transfer,kind??null]));
  assert.match(first.transfer,/^[0-9a-f-]{36}$/);
  assert.deepEqual(intents,[['beginUpload',first.jid,first.transfer,'sticker'],['sendMadeSticker',first.jid,first.transfer,null]]);
  assert(first.jid==='test@example'&&first.name==='צוות'&&!first.phase);
  assert(Buffer.byteLength(JSON.stringify(first))<100000);
  const raw=Buffer.from(first.sticker,'base64');
  assert.equal(raw.toString('ascii',8,12),'WEBP');assert.equal(raw.toString('ascii',0,4),'RIFF');
  const dims=await p.evaluate(async()=>{
   const s=ops.find(r=>r.op==='sendMadeSticker').sticker;
   const img=await createImageBitmap(new Blob([Uint8Array.from(atob(s),x=>x.charCodeAt(0))],{type:'image/webp'}));
   return [img.width,img.height]
  });assert.deepEqual(dims,[512,512]);
  await p.evaluate(()=>window.choice='');
  await q('.makeSend').tap();await p.waitForFunction(()=>document.querySelector('#chatInfo').hidden);
  assert.equal((await sends()).length,2);
  assert.equal(await q('#draft').inputValue(),'draft');
  await q('#happy').tap();await q('#stickerSwitch').tap();await pick(Buffer.from('bad'));
  await p.getByText(/JPEG/).waitFor();
  assert(await q('.makeSend').isHidden());
  await q('.infoBack').tap();await q('#chatInfo').waitFor({state:'hidden'});
  assert.equal((await sends()).length,2);
  assert.equal(await p.evaluate(()=>ops.some(r=>r.op.startsWith('upload')||r.op==='send'||r.op==='sendSticker'||JSON.stringify(r).includes('private-name.png'))),false);
  assert.deepEqual(errors,[]);
  console.log('Photo sticker editor, connected-color cutout, padding, crop, host cancellation, WebP, invalid input and draft safety passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
