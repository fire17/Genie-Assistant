// Exercise the packaged page without contacting WhatsApp or any real recipient.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-wa-'));
(async()=>{
 const file=path.join(dir,'index.html');
 execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
 const html=fs.readFileSync(file,'utf8');
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
 const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 p.setDefaultTimeout(6500);
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 await p.addInitScript(()=>{
  window.GenieHost={
   pinChat(){},chatTask:()=>true,leaveChatTask:()=>{},overlay:()=>false,selected:()=>false,paired:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,linkState:()=>'offline',
   linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){}
  };
  window.ops=[];window.s={phase:'idle',linked:false,rev:1};
  const jid='client@s.whatsapp.net';
  window.GenieWhatsApp={request:(id,json)=>{
   const r=JSON.parse(json);ops.push(r);let v={};
   switch(r.op){
    case 'number':v.phone='+15550100123';break;
    case 'pair':Object.assign(s,{phase:'code',code:'TESTONLY'});break;
    case 'state':v=s;break;
    case 'calls':v.calls=[{jid,name:'Fixture',seconds:68,at:Date.now()}];break;
    case 'list':v.chats=[{jid,name:'Fixture <b>Test</b>',text:'History item',at:Date.now()+30000,unread:1},{jid:'group@g.us',group:true,name:'Group',at:Date.now()}];break;
    case 'thread':v.messages=[{id:'a',text:'Diagnostic message',at:Date.now()}];break;
    case 'send':v={id:'b',at:Date.now(),cached:true};break;
    case 'dial':s.call={name:'Fixture',phase:'ringing'};v=s;break;
    case 'mute':s.call.muted=r.flag;v=s;break;
    case 'hangup':s.call=null;break;
    case 'logout':Object.assign(s,{phase:'idle',linked:false});break;
   }
   setTimeout(()=>waReply(id,JSON.stringify(v)),15)
  }}
 });
 const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(410);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
 const text=t=>p.getByText(t,{exact:true}).first();
 await p.goto('https://appassets.androidplatform.net/index.html');
 await p.evaluate(()=>deviceInsets(390,900,32,24,0));
 await text('Continue with WhatsApp').waitFor();await shot('welcome');
 assert.deepEqual(await p.evaluate(()=>ops.map(o=>o.op)),['state']);
 await text('Continue with WhatsApp').click();
 await p.locator('.waNumber').waitFor();
 assert.equal(await p.locator('.waNumber').inputValue(),'+15550100123');
 await p.locator('.waNumber').fill('123');await text('Get linking code').click();await p.locator('.waWarning').waitFor();
 await p.locator('.waNumber').fill('+1 555 010 0124');
 await p.evaluate(()=>deviceInsets(390,900,32,24,320));await shot('number');
 await text('Get linking code').click();await p.evaluate(()=>deviceInsets(390,900,32,24,0));await p.locator('.waCode').waitFor();await shot('code');
 assert.equal(await p.evaluate(()=>ops.find(o=>o.op==='pair').phone),'+15550100124');
 await p.evaluate(()=>Object.assign(s,{linked:true,phase:'online',code:''}));
 await text('Fixture <b>Test</b>').waitFor();await shot('inbox');
 assert.equal(await p.locator('#chatRows').getByText('מאיה לוי',{exact:true}).count(),0);
 await text('Fixture <b>Test</b>').click();await text('Diagnostic message').waitFor();await shot('room');
 assert(!await p.evaluate(()=>ops.some(o=>o.op==='dial'||o.op==='send')));
 await p.locator('#draft').fill('טקסט 🎵');await p.locator('#send').click();
 await text('טקסט 🎵').waitFor();
 assert(!await p.evaluate(()=>Object.values(sessionStorage).join().includes('Diagnostic message')));
 await p.locator('#waDial').click();await text('Mute').click();await text('Unmute').waitFor();await shot('calling');
 await text('End call').click();await p.locator('#notice').waitFor({state:'hidden'});
 await p.locator('#leaveRoom').click();await text('Group').click();await text('Diagnostic message').waitFor();
 assert(await p.locator('#waDial').isHidden());await p.locator('#leaveRoom').click();
 await p.locator('[data-dock="calls"]').click();await text('שיחות אחרונות דרך ג׳יני').waitFor();
 assert.equal(await p.locator('#dockPage .callRow').count(),2);
 await shot('recents');await p.locator('[data-dock="chat"]').click();
 await p.locator('#inboxMore').click();await text('ניתוק WhatsApp').click();
 await text('Continue with WhatsApp').waitFor();assert.equal(await p.locator('#chatRows').getByText('Fixture <b>Test</b>').count(),0);
 await text('Explore demo').click();await text('מאיה לוי').waitFor();
 assert.deepEqual(errors,[]);console.log('WhatsApp setup, edited number, inbox isolation, messages, call actions, unlink and demo passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
