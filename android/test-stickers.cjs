// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-stickers-')),file=path.join(dir,'index.html');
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
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);ops.push(r);
    const item=items.find(i=>i.id===r.id);
    let v=r.op==='state'?{phase:'online',linked:true,rev:1}:
     r.op==='list'?{chats:[first]}:
     r.op==='thread'?{messages:[out]}:
     r.op==='stickers'?{items:items.filter(i=>!r.flag||i.favorite)}:
     r.op==='favoriteSticker'?{favorite:item.favorite=r.flag}:
     r.op==='sendSticker'?choice?{error:choice}:{id:'new',cached:true}:{};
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
  const star=q('.waStickerTile .waTileStar').first();
  await q('.waStickerTile .waReady').first().waitFor();
  await star.tap();await q('.waStickerTile:first-child .waTileStar[aria-pressed=true]').waitFor();
  if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'stickers.png')});
  await q('.waShelfHead button').last().tap();
  await p.waitForFunction(()=>document.querySelectorAll('.waStickerTile').length===2);
  const key=q('.waStickerTile .waReady').first();
  await key.tap();await p.waitForFunction(()=>ops.some(x=>x.op==='sendSticker'));
  await q('.waStickerTile .waReady:not([aria-busy])').first().waitFor();
  assert(await q('#stickerShelf').isVisible());
  await p.evaluate(()=>{window.choice=''});await key.tap();await q('#emojis').waitFor({state:'hidden'});
  assert.equal(await q('#draft').inputValue(),'draft');
  const calls=await p.evaluate(()=>ops.filter(r=>r.op==='sendSticker'));
  assert.equal(calls.length,2);
  assert(calls.every(x=>x.id==='s0'&&x.jid==='test@example'&&x.before==='source@example'&&!x.phase));
  await p.evaluate(()=>genieEmoji.open(()=>{}));assert(await q('#stickerSwitch').isHidden());
  assert.deepEqual(errors,[]);
  console.log('Sticker shelf, recent, favorite, lazy preview, confirmation, cancellation and draft safety passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
