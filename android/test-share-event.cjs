// No network, account or calendar access. Exercise the packaged attachment tray.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-event-'));
 let browser;
 try{
  const file=path.join(dir,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  browser=await chromium.launch({channel:'chrome'});
  for(const dir of ['ltr','rtl']){
   const page=await browser.newPage({viewport:{width:320,height:750},isMobile:true,hasTouch:true,timezoneId:'America/New_York'});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4800);
   await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
   await page.addInitScript(()=>{
    window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
    window.ops=[];window.GenieWhatsApp={videoApp(){},request(id,raw){
     const {op}=JSON.parse(raw);ops.push(op);
     const data={state:{phase:'online',linked:true,rev:1},list:{chats:[{jid:'fixture@s.whatsapp.net',name:'Test contact with very long display name',at:Date.now()}]},thread:{messages:[]}};
     queueMicrotask(()=>waReply(id,JSON.stringify(data[op]||{})))
    }}
   });
   await page.goto('https://appassets.androidplatform.net/index.html');
   await page.evaluate(dir=>{deviceInsets(320,750,25,20,0);document.getElementById('stage').dir=dir},dir);
   const $=s=>page.locator(s),draft=$('#draft'),title=$('.shareEvent input[type=text]').first(),add=$('.eventAdd');
   await $('#chatRows .contact').first().tap();await draft.fill('Draft ✨');
   const open=async()=>{
    await $('#photo').tap();await $('[data-attach=event]').tap();await title.waitFor();
    assert(await $('#waUpload').isHidden());
    assert(await add.isDisabled());
    assert.equal(await $('.shareEvent .eventRecipient span').innerText(),'WhatsApp');
    assert(await $('.shareEvent').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await title.fill('Meet <team>');assert(await add.isEnabled())
   };
   await open();await page.evaluate(()=>deviceBack());await $('#chatInfo').waitFor({state:'hidden'});
   assert.equal(await draft.inputValue(),'Draft ✨');
   await open();await $('.shareEvent input[type=date]').fill('2001-03-02');assert(await add.isDisabled());
   await $('.shareEvent input[type=date]').fill('2099-04-15');await $('.shareEvent input[type=time]').fill('18:05');
   await $('.shareEvent input[type=text]').last().fill('North entrance');
   await $('.shareEvent textarea').fill('Bring snacks!');
   const preview=await $('.eventPreview').textContent();
   for(const part of ['Meet <team>','2099','North entrance','Bring snacks!'])assert(preview.includes(part));
   await add.tap();assert.equal(await draft.inputValue(),'Draft ✨\n\n'+preview);
   assert(await draft.evaluate(el=>document.activeElement===el));assert(await $('#send').isEnabled());
   const full='f'.repeat(await draft.evaluate(el=>el.maxLength));
   await draft.fill(full);await $('#photo').tap();await $('[data-attach=event]').tap();
   await title.fill('Walk');assert(await add.isDisabled());await $('#chatInfo .infoBack').tap();assert.equal(await draft.inputValue(),full);
   await draft.fill('Safe');await open();
   await page.evaluate(()=>window.chatFeeds.attachmentRoute=()=>null);
   await add.tap();assert(await title.isVisible());assert.equal(await draft.inputValue(),'Safe');
   assert.deepEqual(await page.evaluate(()=>ops.filter(op=>/send|upload|event|dial/i.test(op))),[]);
   assert.deepEqual(errors,[]);await page.close()
  }
  console.log('Event invitation preview, draft, date, Back and destination guards passed in LTR and RTL')
 }finally{await browser?.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
