// Packed chat renderer with synthetic posts, a local fixture and a local Android bridge fixture.
// No external request, real account or phone.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process');
(async()=>{
 const root=path.resolve(__dirname,'..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'link-player-'));
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const file=path.join(tmp,'index.html');
  execFileSync(process.execPath,['android/pack.cjs',file,'--preview-build'],{cwd:root});
  const html=fs.readFileSync(file,'utf8').replace('makeVideoLinkCard(linkedVideo);',
   'makeVideoLinkCard(linkedVideo);window.fixtureVideo=linkedVideo;window.testPost=addPost;');
  assert(html.includes('window.testPost=addPost'));
  const p=await browser.newPage({viewport:{width:390,height:870},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(4700);
  const errors=[],media=[],origin='https://appassets.androidplatform.net',src=origin+'/genie-video/'+'a'.repeat(32);
  p.on('pageerror',e=>errors.push(e.stack));
  await p.route('**/*',r=>{
   if(r.request().url()===origin+'/index.html')return r.fulfill({contentType:'text/html',body:html});
   if(r.request().url()===src){
    media.push(src);
    return r.fulfill({contentType:'video/mp4',path:path.join(root,'src/chat/media/opal.mp4')})
   }
   errors.push(r.request().resourceType());return r.abort()
  });
  const reel='https://www.instagram.com/reel/demo_54/?share=sample';
  await p.addInitScript(({reel,jpeg,src})=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.opened=[];window.jobs=[];window.saved=new Set();
   const settings={state:'settings',auto:true,delay:2,version:'',checked:0};
   window.GenieHost.linkedVideo=(id,action,url)=>{
    const respond=data=>queueMicrotask(()=>genieVideoResult(id,data));
    if(action==='cancel'){const old=jobs.find(j=>j.id===id);if(old)old.cancelled=true;return}
    if(action==='status')return respond({state:saved.has(url)?'saved':'idle'});
    if(['settings','configure','update'].includes(action)){
     if(action==='configure')Object.assign(settings,JSON.parse(url));
     if(action==='update')settings.version='2026.01.01';
     return respond({...settings})
    }
    const job={id,url,action,cancelled:false,reply(info){
     if(info.state==='saved'&&action==='save'&&!job.cancelled)saved.add(url);
     if(action==='remove'&&info.state==='idle')saved.delete(url);
     respond(action==='save'&&info.state==='saved'?{state:'saved'}:info)
    }};
    jobs.push(job)
   };
   const at=Date.now()-2000,chat={jid:'test@example',name:'Sample',kind:'text',at,text:reel};
   window.GenieWhatsApp={openWeb:url=>opened.push(url),request(id,raw){
    const r=JSON.parse(raw);
    const reply={
     state:{linked:true,phase:'online',rev:1,account:'a'.repeat(64)},list:{chats:[chat]},
     thread:{messages:[
      {id:'plain',at,kind:'text',text:'https://example.org/normal'},
      {id:'literal',at,kind:'text',text:'`'+reel+'` https://user:pass@www.instagram.com/reel/demo/'},
      {id:'shorts',at,kind:'text',mine:true,text:'https://www.youtube.com/shorts/demoID12345'},
      {id:'reel',at,kind:'text',text:'Watch '+reel+'.',linkPreview:{matched:reel,title:'<b>Sample</b>',description:'A shared video',jpeg}}
     ]}
    }[r.op]||{};
    queueMicrotask(()=>waReply(id,JSON.stringify(reply)))
   }}
  },{reel,src,jpeg:fs.readFileSync(path.join(root,'src/chat/media/poster.jpg'),'base64')});
  await p.goto(origin+'/index.html');
  await p.evaluate(()=>deviceInsets(390,870,28,20,0));
  const open=()=>p.locator('#chatRows .contact').first().tap();
  await p.locator('#chatRows .contact').first().waitFor();
  assert.equal(await p.locator('#chatRows .videoLinkCard').count(),0);
  await open();
  const q=s=>p.locator('#history [data-wa-id=reel] '+s);
  const primary=q('.vlPrimary'),alt=q('.vlAlternate'),storage=q('.vlStorage');
  const state=()=>p.evaluate(()=>jobs.map(j=>j.action));
  const reply=(info,index=-1)=>p.evaluate(({info,index})=>jobs.at(index).reply(info),{info,index});
  await primary.waitFor();
  assert.equal(await q('.title').textContent(),'<b>Sample</b>');
  assert.equal(await q('.waTextLink').textContent(),reel);
  assert.equal(await p.locator('.videoLinkCard').count(),2);
  assert.equal(await p.locator('[data-wa-id=plain] .waTextLink').count(),1);
  assert.equal(await p.locator('[data-wa-id=literal] .waTextLink').count(),0);
  await p.evaluate(()=>{
   const at=Date.now();
   testPost({at,feed:'sms',text:'https://youtu.be/demoID12345'});
   testPost({at,feed:'telegram',text:'https://www.tiktok.com/@example/video/1234567891234567891'});
   testPost({at,feed:'telegram',text:'https://www.instagram.com/reel/demo/',entities:[{type:'spoiler',offset:0,length:36}]})
  });
  assert.equal(await p.locator('[data-feed=sms] .videoLinkCard').count(),1);
  assert.equal(await p.locator('[data-feed=telegram] .videoLinkCard').count(),1);
  for(const [width,height,dir] of [[320,660,'rtl'],[390,870,'ltr'],[740,360,'rtl'],[1120,760,'ltr']]){
   await p.setViewportSize({width,height});
   await p.evaluate(([w,h,d])=>{document.querySelector('#stage').dir=d;deviceInsets(w,h,24,16,0)},[width,height,dir]);
   await p.waitForTimeout(120);
   assert.equal(await primary.getAttribute('aria-label'),dir==='ltr'?'Play here':'ניגון כאן');
   assert(await p.locator('.videoLinkCard').evaluateAll(cards=>cards.every(card=>{
    const box=card.getBoundingClientRect(),parent=card.closest('.bubble').getBoundingClientRect();
    const controls=Array.from(card.querySelectorAll('button:not([hidden])'));
    return box.width>140&&parent.width-box.width<30&&box.left>=parent.left-1&&box.right<=parent.right+1&&card.scrollWidth<=card.clientWidth+1&&
     controls.every(b=>b.offsetHeight>=44&&b.getAttribute('aria-label')&&!b.querySelector('button,path[d=undefined]'))
   })),dir+' '+width)
  }
  await p.setViewportSize({width:390,height:870});await p.evaluate(()=>deviceInsets(390,870,28,20,0));
  await primary.evaluate(b=>b.click());
  assert.deepEqual(await state(),[]);assert.deepEqual(media,[]);
  await alt.tap();await q('.waTextLink').tap();
  assert.deepEqual(await p.evaluate(()=>opened),[reel,reel]);
  await q('.vlSettings').tap();
  const dialog=p.locator('dialog.vlPreferences');
  assert.equal(await dialog.locator('input[type=number]').inputValue(),'2');
  assert(await dialog.locator('input[type=checkbox]').isChecked());
  await dialog.locator('input[type=number]').fill('7');
  await dialog.locator('h2').tap();
  await dialog.locator('.vlCheck').tap();
  assert.match(await dialog.locator('.vlInfo').textContent(),/2026.01.01/);
  await dialog.locator('[data-mode=original]').tap();
  await dialog.locator('header button').tap();
  await primary.tap();
  assert.deepEqual(await p.evaluate(()=>opened),[reel,reel,reel]);
  await alt.tap();assert.deepEqual(await state(),['play']);
  await primary.tap();assert(await p.evaluate(()=>jobs.at(-1).cancelled));
  await reply({state:'playing',src});
  assert.equal(await q('video').count(),0);
  await q('.vlSettings').tap();
  assert.equal(await dialog.locator('input[type=number]').inputValue(),'7');
  await dialog.locator('[data-mode=inline]').tap();
  await p.evaluate(()=>deviceBack());await dialog.waitFor({state:'detached'});
  await primary.tap();
  await reply({state:'playing',src:'https://invalid.example/file.mp4'});
  assert.equal(await q('video').count(),0);assert.deepEqual(media,[]);
  await primary.tap();await reply({state:'error',error:'update'});
  await q('.vlRepair').tap();assert.equal((await state()).at(-1),'repair');
  await reply({state:'playing',src});
  await p.waitForFunction(()=>document.querySelector('.videoLinkCard video')?.currentTime>0);
  assert(await q('video').evaluate(v=>v.controls&&v.playsInline));
  await storage.tap();await reply({state:'downloading',percent:51});
  assert.match(await q('.vlProgress').textContent(),/51%/);
  await storage.tap();assert(await p.evaluate(()=>jobs.at(-1).cancelled));
  await reply({state:'saved',src});assert.equal(await q('.vlSaved').count(),0);
  await storage.tap();await reply({state:'error',error:'download'});
  await storage.tap();assert.equal((await state()).at(-1),'save');
  await reply({state:'saved',src});await q('.vlSaved').waitFor();
  await q('.vlClose').tap();assert(await p.evaluate(()=>jobs.find(j=>j.action==='repair').cancelled));
  await p.locator('#leaveRoom').tap();await open();await q('.vlSaved').waitFor();
  await primary.tap();await reply({state:'playing',src});await q('video').waitFor();
  await storage.tap();assert.equal((await state()).at(-1),'remove');
  await reply({state:'idle'});assert.equal(await q('.vlSaved').count(),0);assert.equal(await q('video').count(),0);
  await primary.tap();await p.locator('#leaveRoom').tap();
  await p.waitForFunction(()=>jobs.at(-1).cancelled);await reply({state:'playing',src});
  assert.equal(await p.locator('.videoLinkCard video').count(),0);
  assert.deepEqual(await p.evaluate(async url=>{
   const api=fixtureVideo,block=new AbortController(),states=[];
   const tool=api.tool(url,{allowed:['save','status'],signal:block.signal});
   tool.invoke({action:'remove'},r=>states.push(r.error));
   tool.invoke({action:'status'},r=>states.push(r.state));
   tool.invoke({action:'save'},r=>states.push(r.state));block.abort();
   const last=jobs.at(-1);last.reply({state:'saved'});
   await Promise.resolve();
   return [last.url,last.cancelled,states,tool.parameters.properties.action.enum,
    ...['ftp://youtu.be/demoID12345','https://www.instagram.com.evil.invalid/reel/demo_54/',
      'https://youtube.com/watch?v=demoID12345&v=abc','https://me@www.instagram.com/reel/demo_54/'].map(api.supports)]
  },reel),['https://www.instagram.com/reel/demo_54/',true,['unsupported'],['status','save'],false,false,false,false]);
  assert.deepEqual(errors,[]);
  console.log('Video cards passed: local playback, original target, preferences, storage, repair, dismissal, RTL/LTR and narrow layouts')
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
