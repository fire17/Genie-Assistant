// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-profile-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const at=Date.now(),first={jid:'test@example',name:'Demo',unread:2,text:'Hello',at};
   const next={jid:'other@example',name:'דנה',text:'היי',at:at-60000};
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':
      if(r.phase==='cached'&&window.finishBoot===undefined){
       const canvas=document.createElement('canvas');canvas.width=canvas.height=4;
       const avatar={mime:'image/jpeg',bytes:canvas.toDataURL('image/jpeg').split(',')[1],ttl:100};
       window.finishBoot=()=>waReply(id,JSON.stringify({chats:[{...first,avatar},next]}));
       return
      }
      v.chats=[first,next];break;
     case 'avatar':
      if(r.jid===first.jid)v={mime:'image/png',bytes:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
      break;
     case 'thread':v.messages=[{id:'one',at,kind:'text',text:'Hello'}];break;
     case 'chatmute':first.muted=r.flag;break;
     case 'pin':v.error='offline';break;
     case 'fav':first.fav=r.flag;break;
     case 'findPosts':v.matches=[];break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const q=s=>p.locator(s),calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const first=q('#chatRows .contact').first(),face=first.locator('.face'),preview=q('.avatarPreview');
  await p.waitForFunction(()=>window.finishBoot);
  assert(await q('#stage[data-wa-screen=loading]').count());
  assert(!await q('.waBrand').isVisible());
  assert(!await q('#stage.in-chat').count());
  await p.evaluate(()=>window.finishBoot());
  await face.locator('img').waitFor();
  assert(!(await calls('avatar')).some(r=>r.jid==='test@example'));
  await face.tap();await preview.locator('img').waitFor();
  assert.equal((await calls('thread')).length,0);
  assert(await preview.locator('.face').evaluate(e=>e.getBoundingClientRect().width>210));
  await q('.avatarClose').tap();
  assert.equal(await first.locator('.count').textContent(),'2');
  await first.press('Alt+Enter');await preview.waitFor();await p.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});
  await q('#chatRows .contact .face').nth(1).tap();
  await q('.avatarMissing').waitFor();
  assert.equal(await preview.locator('img').count(),0);
  await q('.avatarClose').tap();
  assert.equal((await calls('thread')).length,0);
  await first.locator('.about').tap();await q('#who strong').waitFor();
  await q('#draft').fill('unsent');
  await q('#who .face').tap();await preview.locator('img').waitFor();await q('.avatarClose').tap();
  await q('#who strong').tap();await q('.infoHero').waitFor();
  assert.equal(await q('#chatInfo').evaluate(e=>getComputedStyle(e).animationName),'profileEnter');
  await q('.infoPhoto').tap();await preview.locator('img').waitFor();await p.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});assert(await q('.infoHero').isVisible());
  const mute=q('[data-setting=chatmute]'),pin=q('[data-setting=pin]'),fav=q('[data-setting=fav]');
  await mute.tap();await q('[data-setting=chatmute][aria-pressed=true]').waitFor();
  assert.equal((await calls('chatmute'))[0].jid,'test@example');
  await pin.tap();await q('[data-setting=pin]:enabled').waitFor();assert.equal(await pin.getAttribute('aria-pressed'),'false');
  await fav.tap();await q('[data-setting=fav][aria-pressed=true]').waitFor();
  assert.equal(await q('#star').getAttribute('aria-pressed'),'true');
  for(const category of ['file','links','audio']){
   await q('.profileTypes [data-library='+category+']').tap();
   await p.waitForFunction(c=>requests.some(r=>r.op==='findPosts'&&r.category===c&&r.jid==='test@example'),category);
   await q('.infoBack').tap();await q('.infoHero').waitFor()
  }
  await q('.infoBack').tap();assert.equal(await q('#draft').inputValue(),'unsent');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.evaluate(()=>{document.querySelector('#stage').dir='ltr';deviceInsets(320,740,32,20,0)});
  await q('#who strong').tap();await q('.infoHero').waitFor();
  assert.equal(await q('#chatInfo').evaluate(e=>getComputedStyle(e).animationName),'none');
  assert(await q('.profileShortcuts').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await q('.profileShortcuts').getByText('Message').tap();
  assert.equal(await p.evaluate(()=>document.activeElement.id),'draft');
  await q('#leaveRoom').tap();await face.tap();await preview.getByText('Message').tap();
  await q('#who strong').waitFor();assert.equal(await q('#who strong').textContent(),'Demo');
  assert.equal(await p.evaluate(()=>requests.some(r=>['dial','send','seen','sendReadReceipt'].includes(r.op))),false);
  assert.deepEqual(errors,[]);
  console.log('Avatar preview, fallback, keyboard, profile actions, scoped files, motion and drafts passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
