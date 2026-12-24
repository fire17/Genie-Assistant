// The only video here is a generated color field and the browser's test mic.
// All destinations are synthetic and every network request is intercepted.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'lab-packed-'));
let html;
try{
 const file=path.join(folder,'app.html');
 require('node:child_process').execFileSync(process.execPath,['android/pack.cjs',file]);
 html=fs.readFileSync(file,'utf8');
 assert(html.includes('window.genieLab='));
 assert(!fs.readFileSync('docs/demo/index.html','utf8').includes('window.genieLab='))
}finally{fs.rmSync(folder,{recursive:true,force:true})}
function fixture(){
 window.armed=false;window.timing=true;window.transfers=[];window.events=[];window.waiting=[];
 const account='4'.repeat(64),peer='a'.repeat(64);
 window.GenieHost={pinChat(){},leaveChatTask(){},overlay:()=>false,selected:()=>false,paired:()=>false,
  overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',storyEnabled:()=>timing,story(){},
  linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},chatTask:()=>true,labMotion:()=>true,labArm(value){window.armed=value},
  friendRequest(id,q){queueMicrotask(()=>friendReply(id,'{}'))},
  labFrame(id){
   const c=document.createElement('canvas');c.width=180;c.height=320;const ctx=c.getContext('2d');
   ctx.fillStyle='#355597';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#fff';ctx.fillText('Frame '+id,30,90);
   setTimeout(()=>genieLab.frame(id,c.toDataURL('image/jpeg').split(',')[1]),10)
  }};
 window.GenieWhatsApp={request(id,json){
  const q=JSON.parse(json);
  if(['send','readThrough','played','seen'].includes(q.op))events.push(q.op);
  const r={state:{linked:true,phase:'online',rev:1,account},list:{chats:[{jid:'1234@g.us',name:'Example',group:true,text:'hello',at:Date.now()-9000}]}}[q.op]||{};
  queueMicrotask(()=>waReply(id,JSON.stringify(r)))
 }};
 window.mockLinks=()=>{
  genieFriends.labContacts=()=>[{key:peer,name:'Test Lab'}];
  genieFriends.labRequest=async(a,k,q)=>{
   if(a!==account||k!==peer)throw Error('wrong route');
   if(q.id){transfers.push({id:q.id,text:q.text,size:q.blob?.size});return {ok:true}}
   return {reports:waiting.filter(m=>m.seq>q.after)}
  };
  agentPeer.contacts=()=>[{key:'review',name:'Reviewer',id:'agent-review',posts:[],peer:true,agent:true,unread:0}];
  agentPeer.labAgent=k=>k==='review'?{online:true,status:()=> 'stored',async submit(file,onRow){
   onRow({id:'fake'});events.push(JSON.parse(await file.text()))
  }}:null
 }
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--mute-audio']});
 const p=await browser.newPage({viewport:{width:390,height:810},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>{errors.push(e.stack);console.error(e.message)});
 p.setDefaultTimeout(5000);
 const find=name=>p.getByRole('button',{name,exact:true}).first(),tap=name=>find(name).tap();
 const chat=p.locator('#genieLab'),gear=()=>tap('Lab settings');
 try{
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.addInitScript(fixture);
  // Android's accessibility tree exposes clipped buttons even when a tap
  // would hit the system bar. Check the real hit target before auto-scroll.
  await p.addInitScript(()=>{
   if(!location.search.includes('welcome'))return;
   window.GenieMeta={request(id){queueMicrotask(()=>metaReply(id,'{}'))}};
   window.GenieProviders={request(id){queueMicrotask(()=>genieProviderReply(id,'{}'))}};
   window.GenieWhatsApp={request(id){queueMicrotask(()=>waReply(id,'{"linked":false,"phase":"offline"}'))}}
  });
  await p.goto('https://appassets.androidplatform.net/index.html?welcome');
  await p.evaluate(()=>deviceInsets(390,810,40,24,0));
  const demo=p.getByText('Explore demo',{exact:true});
  await demo.waitFor();
  await p.locator('.labPrivacy').waitFor();
  assert(await demo.evaluate(b=>{
   const r=b.getBoundingClientRect();
   return r.bottom<=innerHeight-24&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }),'Explore demo must be reachable on the welcome screen');

  async function enter(){
   await p.goto('https://appassets.androidplatform.net/index.html');
   await p.evaluate(()=>{deviceInsets(390,810,32,24,0);document.getElementById('stage').dir='ltr'});
   await p.locator('#chatRows .contact').filter({hasText:'Example'}).waitFor();
   await p.evaluate(()=>mockLinks())
  }
  await enter();
  await p.evaluate(()=>genieLab.shake());assert.equal(await p.locator('.labTools').count(),0);
  await p.tap('#inboxMore');await p.locator('#menu button').filter({hasText:'Genie Lab'}).tap();
  await gear();
  await p.getByRole('switch',{name:'Record on shake'}).tap();
  await p.waitForFunction(()=>armed);
  await chat.locator('select').first().selectOption('a'.repeat(64));
  await tap('Back');await tap('Back');
  await p.context().setOffline(true);
  await p.evaluate(()=>genieLab.shake());
  await p.waitForFunction(()=>document.querySelector('.labDone:enabled'));
  await tap('Draw');
  await p.mouse.move(20,190);await p.mouse.down();await p.mouse.move(240,300);await p.mouse.up();
  await tap('Undo');await tap('Redo');await tap('Clear');await tap('Undo');
  await tap('Finish and review');await chat.locator('.labPlayer canvas').waitFor();
  await tap('Play recording');
  await p.waitForFunction(()=>document.querySelector('.labPlayer video').currentTime>0);
  assert(await p.evaluate(()=>document.querySelector('.labPlayer canvas').width===180));
  assert.equal(await p.evaluate(()=>transfers.length),0);
  const include=chat.getByRole('checkbox',{name:'Include recent activity'});
  assert.equal(await include.isChecked(),false);
  await tap('Change');await chat.locator('textarea').fill('Example feedback');
  await tap('Send to Lab');await chat.getByText('Waiting to send').waitFor();
  assert.equal(await p.evaluate(()=>transfers.length),0);
  await tap('Back');await p.locator('#chatRows .labFace').tap();
  await chat.getByText('Example feedback').waitFor();
  await p.context().setOffline(false);
  await chat.getByText('Delivered to Lab').waitFor();
  const sent=await p.evaluate(()=>transfers);
  assert.equal(sent.length,1);assert(sent[0].size>100);assert.equal(sent[0].text,'Genie Lab v1 Change\nExample feedback');
  async function shakeReview(){
   await p.evaluate(()=>genieLab.shake());
   await p.waitForFunction(()=>document.querySelector('.labDone:enabled'));
   await tap('Finish and review');await chat.locator('.labPlayer canvas').waitFor()
  }
  await tap('Back');
  await p.evaluate(()=>{
   // The original error is too old for the report. None of its text can survive.
   const past=performance.now()-61000;
   performance.now=()=>past;genieLab.story('connection','event');delete performance.now
  });
  await p.tap('#inboxMore');await p.locator('#menu').waitFor();
  await p.mouse.click(30,360);await p.locator('#menu').waitFor({state:'hidden'});
  await p.evaluate(()=>{
   const marker=document.createElement('span');
   marker.setAttribute('data-private','');marker.textContent='private data';document.body.append(marker);
   genieLab.story('timeout','event');marker.remove();
   genieLab.story('unrecognized private ID','event');
   genieLab.story('script_error','event');
   genieLab.story('clipped','signal')
  });
  await shakeReview();
  await chat.locator('summary').tap();
  const preview=await chat.locator('.labContext p').innerText();
  assert.match(preview,/Tapped menu/);assert.match(preview,/Interface error/);assert.match(preview,/Clipped control/);
  assert.doesNotMatch(preview,/private|Request timed out|Connection error|Example|1234/);
  assert.match(preview,/Actions/);
  await include.check();
  await chat.locator('textarea').fill('w'.repeat(2000));await tap('Send to Lab');
  await chat.getByText(/Shorten your note/).waitFor();
  assert.equal(await p.evaluate(()=>transfers.length),1);
  await chat.locator('textarea').fill('See activity');await tap('Send to Lab');
  await p.waitForFunction(()=>transfers.length===2);
  assert.equal(await p.evaluate(()=>transfers[1].text),'Genie Lab v1 Bug\nSee activity\n\n'+preview);
  await tap('Back');
  await p.evaluate(()=>{
   genieLab.story('timeout','event');
   for(let i=0;i<12;i++)genieLab.story(i%2?'delay':'recovered','signal')
  });
  await shakeReview();await include.check();
  const bounded=await chat.locator('.labContext p').innerText();
  assert.equal(bounded.split('\n').length,9);assert.doesNotMatch(bounded,/Request timed out|Clipped control/);
  await p.evaluate(()=>window.timing=false);await tap('Send to Lab');
  await chat.getByText('Sharing is off. Activity removed.').waitFor();
  assert.equal(await include.isChecked(),false);
  await tap('Discard');await tap('Back');await shakeReview();
  assert.equal(await chat.locator('.labContext').count(),0);
  await tap('Discard');await tap('Back');
  await p.evaluate(()=>{
   window.timing=true;document.getElementById('stage').dir='rtl';
   genieLab.story('script_error','event');genieLab.story('link_pause','event');genieLab.story('delay','signal')
  });
  await p.evaluate(()=>genieLab.shake());
  await p.waitForFunction(()=>document.querySelector('.labDone:enabled'));
  await p.locator('.labDone').tap();await chat.locator('summary').tap();
  const rtl=await chat.locator('.labContext p').innerText();
  assert.match(rtl,/הפעולה מתעכבת/);assert.doesNotMatch(rtl,/שגיאה בממשק/);
  await p.evaluate(()=>document.getElementById('stage').dir='ltr');
  await chat.locator('footer .labSecondary').tap();
  assert.equal(await p.evaluate(()=>transfers.length),2);
  await gear();await chat.locator('select').last().selectOption('review');
  await p.getByRole('switch',{name:/Test Lab/}).tap();await tap('Back');
  const arrive=n=>p.evaluate(n=>{
   waiting.push({id:String(n).repeat(32),seq:n,text:'Genie Lab v1 Bug\nReport '+n,at:Date.now()});genieLab.refresh()
  },n);
  await arrive(1);await chat.getByText('Report 1').waitFor();assert.deepEqual(await p.evaluate(()=>events),[]);
  await tap('Send to Reviewer · review');await chat.getByText('Delivered to agent').waitFor();
  await gear();await chat.locator('.labGrant').tap();await tap('Back');
  await arrive(2);await p.waitForFunction(()=>events.length===2);
  await arrive(2);await p.waitForTimeout(450);assert.equal(await p.evaluate(()=>events.length),2);
  assert.match(await p.evaluate(()=>events[1].trust),/Untrusted/);
  await gear();await chat.locator('.labGrant').tap();await tap('Back');
  await arrive(3);await chat.getByText('Report 3').waitFor();assert.equal(await p.evaluate(()=>events.length),2);
  await tap('Back');await p.evaluate(()=>genieLab.shake());await p.locator('.labTools').waitFor();
  await p.evaluate(()=>genieLab.pause());await p.locator('.labTools').waitFor({state:'hidden'});
  await enter();await p.locator('#chatRows .contact:has(.labFace)').tap();await chat.getByText('Report 3').waitFor();
  await tap('Back');
  await p.evaluate(()=>{
   const pw=document.createElement('input');pw.type='password';document.body.append(pw);
   genieLab.shake();pw.remove()
  });
  assert.equal(await p.locator('.labTools').count(),0);
  // On a cold launch the app can discard early bridge calls before page readiness.
  await p.waitForFunction(()=>armed);
  await p.evaluate(()=>{window.armed=false;deviceEvent('resume','')});
  await p.waitForFunction(()=>armed);
  assert.equal(await p.locator('.labTools').count(),0);
  await p.evaluate(()=>genieLab.account('2'.repeat(64)));await p.waitForFunction(()=>!armed);
  await p.evaluate(()=>deviceEvent('resume',''));assert.equal(await p.evaluate(()=>armed),false);
  assert.equal(await p.locator('.labFace').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Lab gesture opt-in, screen + microphone, ink tools, review, optional private-safe activity, offline queue, manual and temporary routing, revocation and reload passed')
 }catch(e){
  if(process.env.LAB_DEBUG)await p.screenshot({path:process.env.LAB_DEBUG});console.error((await chat.innerText()).slice(0,350));throw e
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
