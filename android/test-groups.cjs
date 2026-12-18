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
   const team={jid:'team@g.us',group:true,name:'קבוצת הטיול',at:Date.now()},other={jid:'new@example',name:'אמיר',at:team.at+1};
   window.copies=[];
   Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>copies.push(text)}});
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
     case 'groupInvite':
      v=window.showLink?{invite:'https://chat.whatsapp.com/SyntheticInvite_Only-77'}:{error:'cancelled'};
      if(window.delayLink){window.respond=()=>waReply(id,JSON.stringify(v));return}
      break;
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
  // A direct chat can be newer even when both fixtures are created in the same tick.
  await p.locator('#chatRows .contact').filter({hasText:'קבוצת הטיול'}).click();
  await p.locator('#who').click();await p.locator('.waGroupOpen').click();
  const options=p.locator('.gpMembers button.gpMember');
  await options.waitFor();
  assert.equal(await p.locator('.gpMembers .gpMember').count(),3);
  assert.equal(await options.count(),1);
  await shot('group');
  const invite=()=>click('קישור הזמנה לקבוצה');
  const code=p.locator('.gpInviteCode');
  assert.equal((await calls('groupInvite')).length,0);
  await p.locator('#chatInfo .infoItem').filter({hasText:'קישור הזמנה לקבוצה'}).evaluate(el=>el.click());
  assert.equal((await calls('groupInvite')).length,0,'programmatic click is not approval');
  await invite();
  await p.locator('.gpMembers').waitFor();
  assert.equal(await code.count(),0);
  assert.equal((await calls('groupInvite'))[0].phase,undefined);
  assert.equal((await calls('groupInvite'))[0].before,'v1');
  await p.evaluate(()=>{window.showLink=true;window.delayLink=true});
  await invite();await p.waitForFunction(()=>window.respond);
  await back();await p.evaluate(()=>{window.respond();window.delayLink=false});
  assert.equal(await code.count(),0,'stale result after back');
  await invite();await code.waitFor();
  assert.equal(await p.locator('.gpInvite a').count(),0);
  assert.equal(await p.evaluate(()=>copies.length),0);
  await p.evaluate(()=>{window.oldCode=document.querySelector('.gpInviteCode');deviceEvent('pause','');window.dispatchEvent(new Event('waHideInvitation'))});
  await p.locator('.gpMembers').waitFor();
  assert.equal(await p.evaluate(()=>oldCode.textContent),'');
  await invite();await code.waitFor();
  await click('העתקת הקישור');await p.locator('.gpMembers').waitFor();
  assert.deepEqual(await p.evaluate(()=>copies),['https://chat.whatsapp.com/SyntheticInvite_Only-77']);
  assert.equal(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage,requests]).includes('SyntheticInvite_Only-77')),false);
  assert.equal(await code.count(),0);
  assert.equal((await calls('send')).length,0);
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
  assert.equal((await calls('groupInvite')).length,4);
  assert.equal(await p.locator('#chatInfo .infoItem').count(),0);
  assert.equal((await calls('groupRemove')).length,0);
  assert.deepEqual(errors,[]);
  console.log('Group roles, participant filter, add/promote cancellation, renaming and restrictions passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
