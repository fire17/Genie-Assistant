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
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(kind,name){if(kind==='screen')window.route=name}};
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[{...alice,at:Date.now()}];break;
     case 'thread':v.messages=[];break;
     case 'pickGroupPeople':v.members=[alice,ben].filter(c=>c.name.includes(r.text));break;
     case 'reviewGroup':v={id:'fixture',sealed:!r.flag,count:r.offset+r.members.length};break;
     case 'createGroup':v=window.approve?{created:true,cached:true,unconfirmed:[ben],...team}:{error:'cancelled'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),8)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const click=text=>p.locator('.ngPanel').getByText(text,{exact:true}).click();
  const rows=p.locator('.ngPeople .ngRow');
  const screen=async name=>assert.equal(await p.evaluate(()=>window.route),name);
  const open=async()=>{
   await p.locator('#inboxMore').click();await p.getByText('קבוצה חדשה',{exact:true}).click();
   await rows.first().waitFor();assert.equal(await rows.count(),2);
   assert.ok(await p.locator('.ngPanel .waAction').isDisabled());
   await p.getByPlaceholder('שם הקבוצה').fill('הטיול שלנו');
   await rows.first().click();await rows.last().click();
   await p.getByPlaceholder('חיפוש לפי שם או מספר').fill('בן');
   await p.waitForFunction(()=>document.querySelectorAll('.ngPeople .ngRow').length===1);
   assert.equal(await rows.first().getAttribute('aria-pressed'),'true');
   await p.getByPlaceholder('חיפוש לפי שם או מספר').fill('');
   await rows.nth(1).waitFor();
   await p.evaluate(()=>deviceInsets(390,900,32,24,330));
   await shot('group-form-ime');
   const rect=await p.locator('.ngPanel .waAction').boundingBox();
   assert.ok(rect.y+rect.height<=570);
   await p.evaluate(()=>deviceInsets(390,900,32,24,0));
   await p.getByPlaceholder('חיפוש לפי שם או מספר').blur();
   await screen('actions');await shot('group-form');
   await click('לבדיקה · 2');await p.locator('.ngReview .ngRow').first().waitFor()
  };
  await open();await screen('actions');await shot('group-review');
  assert.equal((await calls('createGroup')).length,0);
  await click('עריכה');assert.equal((await calls('cancelGroup')).length,1);
  await click('לבדיקה · 2');await click('ביטול');
  assert.equal((await calls('createGroup')).length,0);
  await screen('inbox');
  await open();await click('יצירת הקבוצה ב־WhatsApp');
  await p.getByText('הקבוצה לא נוצרה. אפשר לערוך או לבטל.').waitFor();
  const r=(await calls('createGroup'))[0];
  assert.equal(r.phase,undefined);assert.equal(r.id,'fixture');assert.equal(r.members,undefined);
  const review=(await calls('reviewGroup')).at(-1);assert.equal(review.text,'הטיול שלנו');
  assert.deepEqual(review.members.map(m=>m.name),['אלה','בן']);
  await p.evaluate(()=>window.approve=true);
  await click('יצירת הקבוצה ב־WhatsApp');
  await p.getByText('צירוף המשתתפים הבאים לא אושר').waitFor();
  assert.equal(await p.locator('.ngReview .ngRow').count(),1);
  await shot('group-result');
  await click('פתיחת הקבוצה');
  await p.locator('#who').getByText('הטיול שלנו').waitFor();
  await screen('thread');
  assert.equal((await calls('thread')).at(-1).jid,'100@g.us');
  assert.equal((await calls('send')).length,0);
  assert.deepEqual(errors,[]);
  console.log('Linked group selection, keyboard bounds, cancellation, host consent and partial results passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
