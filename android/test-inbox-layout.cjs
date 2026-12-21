// Run against the packed app with invented identities and no external services.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
function pack(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-layout-'));
 try{
  const out=path.join(dir,'app.html');
  require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',out]);
  return fs.readFileSync(out,'utf8')
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
const html=pack();
function fixture(){
 const account='1'.repeat(64),at=Date.now()-3600000;
 const chats=['First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth','Ninth','Tenth']
 .map((name,i)=>({jid:'15550100'+String(i).padStart(3,'0')+'@s.whatsapp.net',name,at:at-i*1000,text:'Preview '+name,unread:i===1?3:0}));
 chats[4]={...chats[4],jid:'1234@g.us',group:true,name:'טיולים • Trips',text:'מחר at 10'};
 window.callsMade=[];window.layers=[];
 window.GenieHost={
  pinChat(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
  linkHealth(){},shareHealth(){},send(type,report){if(type==='T')window.probe=JSON.parse(report).viewport},listen(){},realtime(){},panelArt(){},panelTray:()=>true,
  rawInboxGestures:()=>true,clearPanels(){throw Error('Unexpected native fallback')},
  panels(json){
   window.layers=JSON.parse(json).layers.map(layer=>typeof layer==='number'?layers.find(x=>x.id===layer):layer);
   return true
  }
 };
 localStorage.setItem('genie.inbox',JSON.stringify('people'));
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);
  if(['thread','read','seen','send','archive','pin'].includes(q.op))callsMade.push(q.op);
  const result={state:{linked:true,phase:'online',rev:1,account},
   thread:{messages:[{id:'first',at,kind:'text',text:'Good morning שלום'}]},list:{chats:chats.filter(c=>!q.text||c.name.includes(q.text))}}[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(result)))
 }}
}
async function exercise(browser,dir){
 const p=await browser.newPage({viewport:{width:390,height:810},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];p.on('pageerror',e=>errors.push(e.stack));p.setDefaultTimeout(4500);
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(fixture);
  const cdp=await p.context().newCDPSession(p);
  const el=s=>p.locator(s),rows=el('#chatRows [data-contact]'),stack=el('#chatRows .stackHeader');
  const names=()=>rows.locator('.meta strong').allTextContents();
  const row=name=>rows.filter({hasText:name}).first();
  const action=id=>el('#chatActions [data-act='+id+']');
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints});
  async function point(item,fraction=.5){
   const b=await item.boundingBox();
   return {x:b.x+b.width*.55,y:b.y+b.height*fraction}
  }
  async function enter(){
   if(p.url()!=='about:blank')assert.deepEqual(await p.evaluate(()=>callsMade),[]);
   await p.goto('https://appassets.androidplatform.net/index.html');
   await p.evaluate(dir=>{deviceInsets(390,810,32,24,0);document.querySelector('#stage').dir=dir},dir);
   await row('Fourth').waitFor()
  }
  async function drag(from,to,part=.5,dwell=false,cancel=false){
   await touch('Start',await point(from));
   try{
    await el('#chatRows .layoutArmed').waitFor();
    await touch('Move',await point(to,part));
    await el('.layoutGhost').waitFor();
    await el(dwell?'.dropJoin':'.dropBefore,.dropAfter').first().waitFor()
   }finally{await touch(cancel?'Cancel':'End')}
   await el('.layoutGhost').waitFor({state:'detached'})
  }
  await enter();
  const type=async locator=>locator.evaluateAll(nodes=>nodes.map(n=>{
   const s=getComputedStyle(n);return [s.fontWeight,s.fontFamily]
  }));
  const titles=await type(rows.locator('.meta > strong'));
  assert(titles.length>=4&&titles.every(([w,f])=>w==='400'&&f.startsWith('Roboto, "Noto Sans Hebrew", system-ui')));
  const group=row('טיולים');
  assert.deepEqual(await type(group.locator('.meta > strong')),[titles[0]]);
  assert.equal((await type(group.locator('.summary small')))[0][1],titles[0][1]);
  assert((await type(rows.locator('.summary .count'))).some(([w])=>+w>500));
  await p.waitForFunction(()=>layers.some(l=>l.kind==='header'));
  // The native header owns the tap, but the moving light stays on the page.
  const magic=el('#magicButton'),label=dir==='rtl'?'קסם':'Magic';
  await p.waitForFunction(label=>layers.some(l=>l.kind==='header'&&l.taps.some(t=>t.label===label)),label);
  const bounds=await magic.boundingBox();
  assert.deepEqual(await magic.evaluate((button,label)=>{
   const target=layers.find(l=>l.kind==='header').taps.find(t=>t.label===label);
   panelClient.action(target.id,'tap',0);
   return button.getAnimations({subtree:true}).map(a=>[a.id,a.effect.getKeyframes().some(f=>'transform' in f)])
  },label),[['magicTap',false]],'Reduced motion should only fade');
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.waitForFunction(()=>document.querySelector('#magicButton').getAnimations({subtree:true}).some(a=>a.animationName==='genieGlimmer'));
  await magic.tap();
  assert(await magic.evaluate(button=>{
   const taps=()=>button.getAnimations({subtree:true}).filter(a=>a.id==='magicTap');
   const first=taps().length;
   for(let i=0;i<8;i++)button.click();
   return first>1&&taps().length===first
  }),'Rapid tapping must replace the previous burst');
  await p.waitForFunction(()=>!document.querySelector('#magicButton').getAnimations({subtree:true}).some(a=>a.id==='magicTap'));
  assert.deepEqual(await magic.boundingBox(),bounds);
  assert.deepEqual(await p.evaluate(()=>callsMade),[]);
  await p.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await p.evaluate(()=>layers.some(l=>l.kind==='contacts')),false,'Native taps must not swallow drag gestures');
  await p.evaluate(()=>document.body.setAttribute('data-lab',''));
  await p.waitForFunction(()=>!layers.length);
  await p.evaluate(()=>document.body.removeAttribute('data-lab'));
  await p.waitForFunction(()=>layers.some(l=>l.kind==='header'));
  for(const ime of [0,325,0]){
   await p.evaluate(ime=>deviceInsets(390,810,32,24,ime),ime);
   await p.waitForFunction(ime=>{
    deviceEvent('Q','');
    const v=window.probe;
    return v.typing===!!ime&&v.dragList?.[0]>0&&v.dragList[1]>=v.dragList[0]&&
     layers.some(l=>l.kind==='header')&&layers.some(l=>l.kind==='search')&&
     layers.some(l=>l.kind==='dock')===!ime
   },ime)
  }
  await el('#inboxMore').tap();
  const settings=el('#menu button').filter({hasText:dir==='rtl'?'הגדרות ג׳יני':'Settings'}).first();
  await settings.waitFor();
  assert(await settings.evaluate(button=>{
   const menu=button.closest('#menu').getBoundingClientRect(),box=button.getBoundingClientRect();
   return box.top>=menu.top&&box.bottom<=menu.bottom&&button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
  }),'Settings needs a visible hit target without scrolling the privacy menu');
  await el('#veil').evaluate(v=>v.click());
  const original=await names();
  assert.deepEqual(original.slice(0,4),['First','Second','Third','Fourth']);
  await drag(row('Second'),row('First'),.1,false,true);
  assert.deepEqual(await names(),original,'cancel must not write positions');
  await drag(row('Second'),row('First'),.1);
  assert.deepEqual((await names()).slice(0,3),['Second','First','Third']);
  await enter();
  assert.deepEqual((await names()).slice(0,3),['Second','First','Third']);
  await drag(row('First'),row('Second'),.5,true);
  assert.equal(await stack.count(),1);
  assert.deepEqual(await type(stack.locator('.meta > strong')),[titles[0]]);
  assert.equal(await stack.locator('.stackFaces .face').count(),2);
  assert.equal(await stack.locator('.meta strong').textContent(),'First','Most recent chat leads the stack');
  assert.equal(await stack.locator('.count').textContent(),'3');
  // Start on the stack itself. Holding both fingers past the long-press
  // threshold must not select a row, reorder anything or expand the stack.
  const overview=el('#chatInfo .superOverview');
  async function pinch(radius,hold=false){
   const {x,y}=await point(stack);
   const pair=r=>[{id:1,x:x-r,y},{id:2,x:x+r,y}];
   await touch('Start',...pair(80));
   try{
    if(hold)await p.waitForTimeout(520);
    if(radius)await touch('Move',...pair(radius))
   }finally{await touch(radius?'End':'Cancel')}
   assert.equal(await el('#pickBar:visible,.layoutGhost,.layoutArmed').count(),0);
   assert.deepEqual(await p.evaluate(()=>callsMade),[])
  }
  await pinch(123,true);
  await pinch(0);
  assert.equal(await overview.isVisible(),false);
  await pinch(36);
  await overview.waitFor();
  const manual=overview.locator('[data-list=manual]');
  assert.equal(await manual.locator('.superCount').innerText(),'3');
  await manual.tap();
  assert.deepEqual(await el('.superMember bdi').allTextContents(),['First','Second']);
  assert.deepEqual(await p.evaluate(()=>callsMade),[]);
  await el('#chatInfo .infoBar button:first-child').tap();
  await overview.waitFor();
  await el('#chatInfo .infoBar button:first-child').tap();
  await overview.waitFor({state:'hidden'});
  assert.equal(await stack.getAttribute('aria-expanded'),'false');
  assert.deepEqual((await names()).slice(0,2),['Third','Fourth']);
  await stack.tap();
  assert.equal(await stack.getAttribute('aria-expanded'),'true');
  assert.deepEqual((await names()).slice(0,3),['First','Second','Third']);
  await stack.tap();
  assert.deepEqual((await names()).slice(0,2),['Third','Fourth']);
  await el('[data-filter=unread]').first().tap();
  assert.deepEqual(await names(),['Second']);
  assert.equal(await stack.count(),0);
  await el('[data-filter=all]').first().tap();
  await el('#sourceStrip [data-inbox-source=whatsapp]').tap();
  assert(await magic.isHidden());
  assert.deepEqual(await names(),original);
  await el('#sourceStrip [data-inbox-source=main]').tap();
  assert(await magic.isVisible());
  await stack.tap();
  await row('Second').dispatchEvent('contextmenu',{bubbles:true,cancelable:true});
  await el('#pickBar [data-act=more]').tap();
  await action('extract').tap();
  assert.equal(await stack.count(),0);
  assert.deepEqual((await names()).slice(0,3),['First','Second','Third']);
  await row('Third').press('Alt+ArrowUp');
  assert.deepEqual((await names()).slice(0,3),['First','Third','Second']);
  await row('Third').press('Shift+F10');
  await row('First').tap();
  await el('#pickBar [data-act=more]').tap();
  await action('stack').tap();
  await enter();assert.equal(await stack.count(),1,'Stack survives reload');
  // Simulate an adapter updating the same account after grouping. No
  // conversation may be opened just to obtain its activity or draft.
  await p.evaluate(()=>{
   const t=waChat.rows.find(t=>t.name==='Third');
   t.posts.at(-1).at=Date.now()+1;
   document.querySelector('[data-filter=all]').click()
  });
  await p.waitForFunction(()=>document.querySelector('.stackHeader .meta strong')?.textContent==='Third');
  await stack.tap();
  await drag(row('First'),row('Second'),.86);
  assert.equal(await stack.count(),0,'Drag out restores plain chat rows');
  assert.deepEqual((await names()).slice(0,3),['Third','Second','First']);
  await p.evaluate(()=>{
   const t=waChat.rows.find(t=>t.name==='First');
   t.draft='unfinished';t.draftAt=Date.now()+100;
   document.querySelector('[data-filter=all]').click()
  });
  assert.equal((await names())[0],'First','Draft promotes without changing placement');
  await row('Third').press('Alt+ArrowDown');
  assert.deepEqual((await names()).slice(0,3),['First','Second','Third']);
  await p.evaluate(()=>{
   const t=waChat.rows.find(t=>t.name==='First');
   t.draft='';t.draftAt=0;
   document.querySelector('[data-filter=all]').click()
  });
  assert.deepEqual((await names()).slice(0,3),['Second','Third','First'],'Reordering other rows must not pin a draft');
  await row('First').press('Shift+F10');
  await el('#pickBar [data-act=more]').tap();
  await action('resetOrder').tap();
  assert.equal(await p.evaluate(()=>localStorage.getItem('genie.inbox.layout.v1')),null);
  assert.deepEqual(await p.evaluate(()=>callsMade),[]);
  await group.tap();
  const caption=el('#history .caption').filter({hasText:'Good morning'});
  await caption.waitFor();
  await p.waitForFunction(()=>layers.some(l=>l.kind==='draft'));
  assert.equal(await p.evaluate(()=>layers.some(l=>l.kind==='history')),false,'Linked text must keep system fonts after settling');
  assert.equal((await type(caption))[0][1],titles[0][1]);
  assert((await type(el('#who strong'))).some(([w])=>+w>=600),'Header hierarchy preserved')
 }finally{
  await p.close();
  assert.deepEqual(errors,[])
 }
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  for(const dir of ['ltr','rtl'])await exercise(browser,dir);
  console.log('Press and drag, cancel, stack, SuperList pinch, newest preview, unread filters, source isolation, keyboard and persistence passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
