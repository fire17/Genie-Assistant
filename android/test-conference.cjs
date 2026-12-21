// The fixture is the only bridge. No real group, participants or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-groups-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(4100);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   const team={jid:'team@g.us',group:true,name:'קבוצת הטיול',at:Date.now()},other={jid:'10000000001@s.whatsapp.net',name:'אמיר',at:Date.now()};
   window.requests=[];window.teamInfo={subject:team.name,topic:'מסלולים ורעיונות לשבת',version:'v1',canAdd:true,admin:true,locked:true,announce:false,members:[
    {name:'אלה',jid:'111@lid',self:false,admin:true,owner:true},
    {name:'נועם',jid:'333@lid',self:true,admin:true,owner:false},
    {name:'אורי',jid:'222@lid',self:false,admin:false,owner:false}
   ]};
   window.videoOpens=[];window.GenieWhatsApp={videoApp(id){window.videoOpens.push(id)},request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1,call:window.current};break;
     case 'list':v.chats=[team,other];break;
     case 'thread':v.messages=[];break;
     case 'group':v=teamInfo;break;
     case 'reviewConference':v={id:'ticket'};break;
     case 'dialGroup':v=window.confirmFixture?{call:window.current={id:'active',jid:team.jid,group:true,invited:['אלה','אורי'],name:team.name,phase:'active',since:Date.now()}}:{error:'cancelled'};break;
     case 'hangup':window.current=null;break;
     case 'mute':current.muted=r.flag;v.call=current;break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  await p.locator('#chatRows .contact').filter({hasText:'קבוצת הטיול'}).click();
  const handoff=async()=>{
   assert(await p.locator('#star').isHidden());
   await p.locator('#waVideoDial').tap();
   await p.locator('#who').click();
   await p.getByText('שיחת וידאו ב־WhatsApp',{exact:true}).click();
   await p.locator('#chatInfo .infoBack').click();
  };
  await shot('call-header');await handoff();
  await p.locator('#leaveRoom').click();
  await p.locator('#chatRows .contact').filter({hasText:'אמיר'}).click();
  await handoff();
  assert.deepEqual(await p.evaluate(()=>window.videoOpens),['','','10000000001@s.whatsapp.net','10000000001@s.whatsapp.net']);
  await p.locator('#roomMore').click();await p.locator('#menu button:has(svg.star)').click();
  await p.waitForFunction(()=>document.getElementById('star').getAttribute('aria-pressed')==='true');
  assert.equal((await calls('fav'))[0].jid,'10000000001@s.whatsapp.net');
  assert.equal((await calls('dialGroup')).length,0);
  await p.locator('#leaveRoom').click();
  await p.locator('#chatRows .contact').filter({hasText:'קבוצת הטיול'}).click();
  await p.locator('#waGroupDial').click();
  const members=p.locator('.waConference .ngRow');
  await members.first().waitFor();
  assert.equal(await members.count(),2);
  const submit=p.locator('.waConference .waAction');
  await members.first().click();assert.ok(await submit.isDisabled());
  await members.last().click();assert.ok(await submit.isEnabled());
  await shot('voice-select');
  assert.equal((await calls('dialGroup')).length,0);
  await submit.click();
  await p.waitForFunction(()=>requests.some(r=>r.op==='cancelConference'));
  const prep=(await calls('reviewConference'))[0];
  assert.deepEqual(prep.members,[{jid:'111@lid'},{jid:'222@lid'}]);assert.equal(prep.before,'v1');
  assert.deepEqual((await calls('dialGroup'))[0],{op:'dialGroup',id:'ticket'});
  await p.evaluate(()=>window.confirmFixture=true);
  await submit.click();await p.locator('.waInviteList').waitFor();await shot('voice-active');
  await p.locator('.waMute').click();await p.locator('.waMute[aria-pressed=true]').waitFor();
  assert(await p.locator('.waCallVideo').isDisabled());
  await p.locator('.waEnd').click();await p.locator('#waGroupDial').waitFor();
  assert.equal((await calls('dial')).length,0);assert.deepEqual(errors,[]);
  console.log('Linked group audio selection, cancellation, mute and hangup passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
