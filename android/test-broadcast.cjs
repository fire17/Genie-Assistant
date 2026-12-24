// Isolated Android page and browser app. No network, devices or accounts.
const {chromium,webkit}=require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {routeApp}=require('../scripts/test-iphone-chats.cjs');
function fixture(web){
 const at=Date.now()-20000;
 window.ops=[];window.sent=[];window.change=0;
 const chats=['Noa Test','Dan Test'].map((name,i)=>({
  name,jid:'1555010000'+i+'@s.whatsapp.net',at:at-i*1000,text:'Sample',unread:2
 }));
 window.snapshot=chats;
 function answer(r){
  const {op,jid}=r;
  if(!['state','list','avatar','preview','contacts'].includes(op))ops.push([op,jid]);
  if(op==='state')return {linked:true,phase:'online',rev:1+change,account:'a'.repeat(64)};
  if(op==='list')return {chats};
  if(op==='thread')return {messages:[{kind:'text',mine:true,text:jid===chats[0].jid?'היי פגישה פרטית':'Dinner private'}]};
  if(op==='send'){
   sent.push([jid,r.text]);
   if(window.problem)return {error:'timeout'};
   return {id:'test'+sent.length,cached:true}
  }
  return {}
 }
 if(web){
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.wa.session.v1','1');
  window.Worker=class{
   postMessage({id,request}){
    const response=JSON.stringify(answer(JSON.parse(request)));
    queueMicrotask(()=>this.onmessage({data:{id,response}}))
   }
   terminate(){}
  }
 }else{
  localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true}}));
  window.GenieSms={request(id,json){
   const r=JSON.parse(json);
   if(r.op==='send')sent.push([r.jid,r.text]);
   const result={state:{enabled:true,contacts:true},list:{chats:[{
    jid:'1@sms',phone:'+15550100001',name:'Dan Test',text:'SMS',at:at-1e4,canSend:true
   }]},send:{sent:true}}[r.op]||{};
   queueMicrotask(()=>smsReply(id,JSON.stringify(result)))
  }};
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},
   pinChat(){},rawInboxGestures:()=>true};
  window.GenieWhatsApp={request(id,json){
   const value=answer(JSON.parse(json));queueMicrotask(()=>waReply(id,JSON.stringify(value)))
  }}
 }
}
async function run(browser,html,dir,width=360){
 const web=!html;
 const p=await browser.newPage({serviceWorkers:'block',viewport:{width,height:780},isMobile:width<800,hasTouch:true,reducedMotion:'reduce',locale:dir==='rtl'?'he-IL':'en-US'});
 const errors=[];p.setDefaultTimeout(7000);p.on('pageerror',e=>errors.push(e.stack));
 try{
  if(web)await routeApp(p);
  else await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.routeWebSocket('**/*',socket=>socket.close());
  await p.addInitScript(fixture,web);
  const el=s=>p.locator(s),tap=s=>el(s).first().tap(),back=()=>tap('.superHead button:first-child');
  await p.goto(web?'https://test.invalid/iphone/app.html':'https://appassets.androidplatform.net/index.html');
  if(!web)await p.evaluate(({dir,width})=>{deviceInsets(width,780,28,22,0);document.querySelector('#stage').dir=dir},{dir,width});
  await el('#chatRows .contact').filter({hasText:'Noa Test'}).waitFor();
  await tap('#inboxMore');await el('#menu button').filter({hasText:'SuperLists'}).tap();
  await tap('.superCard[data-list=unread]');
  await tap('.castStart');
  const shot=async n=>{
   if(process.env.CAST_SHOTS)await p.screenshot({path:process.env.CAST_SHOTS+'/'+n+'-'+width+'-'+dir+'.png'});
   assert(await p.evaluate(()=>Array.from(document.querySelectorAll('.castPanel,.castList,.castCard,.castFoot,.castField,.superBody')).every(t=>t.scrollWidth<=t.clientWidth+1)),'Horizontal overflow')
  };
  await shot('write');
  const cards=el('.castList .castCard');
  assert.equal(await cards.count(),2);
  await cards.first().locator('summary').tap();
  const person=cards.first();
  await person.locator('select').first().selectOption('f');
  await person.locator('select').nth(1).selectOption('formal');
  await person.locator('.castRemember input').check();
  await shot('profile');
  await el('.castPanel>label textarea').fill('תוכל להגיע מחר?');
  await tap('.castAction');
  const previews=el('.castCard textarea');
  assert.equal(await previews.first().inputValue(),'שלום רב Noa,\nתוכלי להגיע מחר?');
  assert.equal(await previews.last().inputValue(),'שלום Dan, אפשר להגיע מחר?');
  assert.deepEqual(await p.evaluate(()=>ops.filter(([op])=>['send','thread','readThrough','played','seen'].includes(op))),[]);
  await back();await tap('.castOptions .castLink');await tap('.castAction');
  await previews.first().waitFor();
  assert.match(await previews.first().inputValue(),/הפגישה/);
  assert.doesNotMatch(await previews.first().inputValue(),/פרטית|Dinner|ארוחת/);
  assert.match(await previews.last().inputValue(),/ארוחת הערב/);
  await shot('review');
  await previews.last().fill('Only for Dan');
  await p.evaluate(()=>document.querySelector('.castAction').click());
  assert.equal(await p.evaluate(()=>sent.length),0);
  await tap('.castAction');
  await p.waitForFunction(n=>sent.length===n,web?2:1);
  if(!web)await tap('.castAction');
  await el('[data-result=sent]').last().waitFor();
  assert.deepEqual(await p.evaluate(()=>sent),[
   ['15550100000@s.whatsapp.net','שלום רב Noa,\nבהמשך לשיחה על הפגישה — תוכלי להגיע מחר?'],
   ['15550100001@s.whatsapp.net','Only for Dan']
  ]);
  await tap('.castAction');await tap('.castStart');
  await el('.castPanel>label textarea').fill('Next');
  await tap('.castAction');
  assert.equal(await previews.first().inputValue(),'Dear Noa,\nNext');
  assert.equal(await p.evaluate(()=>ops.filter(([op])=>op==='thread').length),2,'one-time consent leaked');
  assert(!await p.evaluate(()=>Object.keys(localStorage).some(k=>String(localStorage[k]).includes('Only for Dan'))));
  if(!web){
   await back();
   await cards.last().locator('summary').tap();
   await cards.last().locator('select').first().selectOption('1');
   await cards.first().locator('input[type=checkbox]').first().uncheck();
   await tap('.castAction');
   await tap('.castAction');
   await el('[data-result=sent]').waitFor();
   assert.deepEqual(await p.evaluate(()=>sent.pop()),['1@sms','Hi Dan, Next']);
   await tap('.castAction');await tap('.castStart');
   await el('.castPanel>label textarea').fill('Next');await tap('.castAction')
  }
  await p.evaluate(()=>window.problem=true);
  await tap('.castAction');await el('[data-result=unknown]').waitFor();
  assert.equal(await p.evaluate(()=>sent.length),3,'failed batch replayed');
  await back();await tap('.castStart');
  await el('.castPanel>label textarea').fill('Final');
  await tap('.castAction');
  await p.evaluate(()=>{snapshot.shift();change++});
  await el('.castAction:disabled').waitFor();
  assert.equal(await p.evaluate(()=>sent.length),3);
  console.log('Smart broadcast passed',web?'web':'Android',dir,width)
 }catch(e){
  console.error(errors,await p.locator('#chatInfo').innerText({timeout:500}).catch(()=>''));
  throw e
 }finally{await p.close();assert.deepEqual(errors,[])}
}
(async()=>{
 const webOnly=process.argv.includes('--web-only')||process.env.GENIE_TEST_WEBKIT;
 const dir=webOnly?null:fs.mkdtempSync(path.join(os.tmpdir(),'genie-broadcast-'));
 try{
  const browser=process.env.GENIE_TEST_WEBKIT?await webkit.launch():await chromium.launch({channel:'chrome'});
  try{
   if(dir){
    const file=path.join(dir,'index.html');
    execFileSync(process.execPath,['android/pack.cjs',file]);
    await run(browser,fs.readFileSync(file,'utf8'),'rtl',320)
   }
   await run(browser,null,'ltr',390);
   await run(browser,null,'rtl',1200)
  }finally{await browser.close()}
 }finally{if(dir)fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
