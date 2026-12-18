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
     r.op==='thread'?{messages:[out,
      {id:'s1',kind:'sticker',sender:'Sender',mine:false,at:at+1},
      {id:'s2',kind:'sticker',mine:true,receipt:{status:4},at:at+2}]}:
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
  await q('#history .waSticker.waReady').last().waitFor();
  const stickers=q('#history .waSticker');
  assert.equal(await stickers.count(),2);
  for(const sticker of await stickers.all()){
   assert.deepEqual(await sticker.evaluate(key=>{
    const b=key.closest('.bubble'),style=getComputedStyle(b);
    return [style.backgroundColor,style.backgroundImage,style.boxShadow,
      getComputedStyle(key).backgroundColor,!!b.querySelector('.stamp time'),key.disabled]
   }),['rgba(0, 0, 0, 0)','none','none','rgba(0, 0, 0, 0)',true,false])
  }
  assert.equal(await q('#history .waSender').textContent(),'Sender');
  assert.equal(await q('#history .waSticker~.stamp .waReceipt').getAttribute('data-status'),'4');
  assert.notEqual(await q('[data-wa-id="1"] .bubble').evaluate(b=>getComputedStyle(b).backgroundImage),'none');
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
  // Keyboard navigation preserves the chosen action in the RTL grid.
  await q('#happy').tap();await q('#stickerSwitch').press('Enter');
  const recent=q('.waShelfHead button').nth(1),favorites=q('.waShelfHead button').last();
  const focused=el=>el.evaluate(b=>b===document.activeElement);
  assert(await focused(recent));
  assert.equal(await q('#emojis').getAttribute('aria-label'),'מדבקות');
  await star.waitFor();
  const stars=q('.waTileStar');
  await star.press('ArrowLeft');assert(await focused(stars.nth(1)));
  await p.keyboard.press('ArrowDown');assert(await focused(stars.nth(5)));
  await p.keyboard.press('Home');assert(await focused(star));
  await key.press('End');assert(await focused(q('.waStickerTile .waTile').last()));
  await p.keyboard.press('Escape');assert(await focused(q('#stickerSwitch')));
  assert.equal(await q('#emojis').getAttribute('aria-label'),'אימוג׳י');
  await q('#stickerSwitch').press('Enter');
  await favorites.press('Enter');
  await p.waitForFunction(()=>document.querySelectorAll('.waStickerTile').length===2);
  const reads=()=>p.evaluate(()=>ops.filter(x=>x.op==='stickers').length);
  const before=await reads();
  await favorites.press('Enter');
  await star.press('Enter');
  await p.waitForFunction(()=>document.querySelectorAll('.waStickerTile').length===1);
  assert(await focused(star));
  assert.equal(await q('.waStickerTile').getAttribute('aria-label'),'מדבקה 1 מתוך 1');
  await p.keyboard.press('Enter');
  await q('#stickerShelf [role=status]').waitFor();
  assert(await focused(favorites));
  assert.equal(await reads(),before);
  assert.equal(await p.evaluate(()=>ops.filter(r=>r.op==='sendSticker').length),2);
  assert.equal(await q('#draft').inputValue(),'draft');
  await p.evaluate(()=>genieEmoji.open(()=>{}));assert(await q('#stickerSwitch').isHidden());
  assert.deepEqual(errors,[]);
  console.log('Sticker shelf, recent, favorite, lazy preview, confirmation, cancellation and draft safety passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
