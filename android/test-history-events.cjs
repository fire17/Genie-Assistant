// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-actions-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];
   const at=Date.now(),chat={jid:'test@example',name:'Fixture',at};
   const history=[
    {id:'call',kind:'notice',at,text:'Missed voice call'},
    {id:'meta',kind:'unavailable',reason:'missing_history',at:at-1000},
    {id:'ordinary',kind:'text',text:'An ordinary message',at:at-2000},
    {id:'earlier',kind:'unavailable',reason:'missing_history',at:at-3000}
   ];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:window.revision||1};break;
     case 'list':v.chats=[chat];break;
     case 'thread':
      v.messages=window.revision===2?[history[0],history[2]]:history;
      // Place one placeholder in a prepended page and another in the
      // original window. Relative slots on both sides must stay valid.
      if(r.before)v.messages=[{id:'page-gap',kind:'unavailable',at:at-4000},
       {id:'oldest',kind:'text',at:at-5000,text:'Oldest message'}];
      if(window.revision===3)v.messages=[history[0],{...history[2],text:'Revised message'},{id:'oldest',kind:'text',at:at-5000,text:'Oldest message'}];
      v.more=!r.before&&window.revision!==3;
      break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  await p.locator('#chatRows .contact').first().tap();
  const row=id=>p.locator('#history [data-wa-id="'+id+'"]');
  await row('meta').locator('.waRecover').waitFor();
  assert.equal(await row('call').locator('span').textContent(),'Missed voice call');
  assert.equal(await row('call').locator('.bubble,button').count(),0);
  await row('call').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  assert.equal(await p.locator('#pickBar:visible').count(),0);
  await p.locator('#history .waLocalPage').tap();
  await row('page-gap').waitFor();
  await p.evaluate(()=>{window.revision=2;document.dispatchEvent(new Event('visibilitychange'))});
  await row('meta').waitFor({state:'detached'});
  assert.equal(await row('earlier').count(),1,'keep placeholders outside returned window');
  assert.equal(await row('ordinary').count(),1);
  assert.equal(await row('page-gap').count(),1);
  await p.evaluate(()=>{window.revision=3;document.dispatchEvent(new Event('visibilitychange'))});
  await row('page-gap').waitFor({state:'detached'});
  assert.equal(await row('earlier').count(),0);
  assert.equal(await row('oldest').count(),1);
  assert.match(await row('ordinary').innerText(),/Revised message/);
  assert.equal(await p.evaluate(()=>requests.some(r=>['recover','dial','react'].includes(r.op))),false);
  assert.deepEqual(errors,[]);
  console.log('Passive notices and scoped removal of replayed metadata passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
