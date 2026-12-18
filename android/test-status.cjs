// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-status-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=r.text?[]:[{...alice,at:Date.now()}];break;
     case 'channels':v={channels:[]};break;
     case 'statusUpdates': {
      const base={jid:alice.jid,name:alice.name,kind:'text',expires:window.expiry,at:Date.now()};
      v={revision:1,updates:[{...base,id:'one',text:'Sunlit <img>'},{...base,id:'two',kind:'photo',text:'Beach'}]};break
     }
     case 'openVisual':v={token:'A'.repeat(26)};break;
     case 'pollAudio':v={status:'loading'};break;
     case 'addressBook':v={contacts:[alice,{name:'חדש',jid:'15550100123@s.whatsapp.net'}],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const q=s=>p.locator(s);
  await q('#chatRows .contact').first().waitFor();
  async function open(ttl){
   await p.evaluate(ms=>window.expiry=Date.now()+ms,ttl);
   await q('#inboxMore').tap();await p.getByText(/^(Status|סטטוס)$/).tap();await q('.updatePerson').waitFor()
  }
  await open(30000);
  assert(await q('#compose').isHidden());
  assert.equal(await q('.updateNumber').textContent(),'2');
  await q('.updatePerson').tap();
  assert.equal(await q('.updateText').textContent(),'Sunlit <img>');
  assert.equal(await q('.updateText img').count(),0);
  await q('.updateNav').last().tap();await q('.updateCaption').waitFor();
  assert.equal(await q('.updateCaption').textContent(),'Beach');
  await q('#chatInfo .infoBack').tap();
  await p.waitForFunction(()=>requests.some(r=>r.op==='closeAudio'));
  await q('#chatInfo .infoBack').tap();
  await open(1600);await q('.updatePerson').tap();await q('.updateText').waitFor();
  await q('.updateText').waitFor({state:'detached'});
  await q('.updateEmpty').waitFor();
  await q('#chatInfo .updateSwitch').tap();
  await q('.chBody').waitFor();await q('#chatInfo .updateSwitch').tap();
  await q('.updateList').waitFor();
  assert(!await p.evaluate(()=>requests.some(r=>['sendReadReceipt','send','thread','seen'].includes(r.op))));
  assert.deepEqual(errors,[]);console.log('Status grouping, escaping, media release, expiration and inbox isolation passed')
 } finally {await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
