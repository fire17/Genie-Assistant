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
   const team={jid:'team@g.us',group:true,name:'קבוצת הטיול',at:Date.now()},other={jid:'new@example',name:'אמיר',at:Date.now()};
   window.requests=[];window.teamInfo={subject:team.name,topic:'מסלולים ורעיונות לשבת',version:'v1',canAdd:true,admin:true,locked:true,announce:false,members:[
    {name:'אלה',jid:'owner@example',self:false,admin:true,owner:true},
    {name:'נועם',jid:'mine@example',self:true,admin:true,owner:false},
    {name:'אורי',jid:'other@example',self:false,admin:false,owner:false}
   ]};
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[team,other];break;
     case 'thread':v.messages=[];break;
     case 'group':v=teamInfo;break;
     case 'groupSubject':teamInfo.subject=team.name=r.text;v.changed=true;break;
     case 'groupPromote':case 'groupAdd':case 'groupRemove':v.error='cancelled';break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const click=text=>p.locator('#chatInfo').getByText(text,{exact:true}).click();
  const back=()=>p.locator('#chatInfo .infoBack').click();
  await p.locator('#chatRows .contact').first().click();
  await p.locator('#who').click();await p.locator('.waGroupOpen').click();
  const options=p.locator('.gpMembers button.gpMember');
  await options.waitFor();
  assert.equal(await p.locator('.gpMembers .gpMember').count(),3);
  assert.equal(await options.count(),1);
  await shot('group');
  assert.equal(await p.locator('#stage').evaluate(el=>el.scrollTop),0);
  assert.ok((await p.locator('#chatInfo .infoBar').boundingBox()).y >=32);
  await p.getByPlaceholder('חיפוש משתתף').fill('אורי');
  assert.equal(await p.locator('.gpMembers .gpMember').count(),1);
  await options.click();await click('מינוי לניהול הקבוצה');
  assert.equal((await calls('groupPromote'))[0].id,'other@example');
  assert.equal((await calls('groupPromote'))[0].before,'v1');
  await back();await click('הוספת משתתף');await click('אמיר');
  assert.equal((await calls('groupAdd'))[0].id,'new@example');
  await back();await click('עריכת שם הקבוצה');
  await p.locator('.gpEdit').fill('שבת בצפון');
  await click('שמירה');
  await p.locator('.gpHero').getByText('שבת בצפון').waitFor();
  assert.equal((await calls('groupSubject'))[0].text,'שבת בצפון');
  await back();
  await p.evaluate(()=>Object.assign(teamInfo,{admin:false,canAdd:false}));
  await p.locator('.waGroupOpen').click();await p.locator('.gpMembers').waitFor();
  assert.equal(await options.count(),0);
  assert.equal(await p.locator('#chatInfo .infoItem').count(),0);
  assert.equal((await calls('groupRemove')).length,0);
  assert.deepEqual(errors,[]);
  console.log('Group roles, participant filter, add/promote cancellation, renaming and restrictions passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
