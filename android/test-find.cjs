// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-find-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.originalDraft='  saved\nשורה שנייה  '+'Z'.repeat(110);
   window.requests=[];const at=Date.now(),first={jid:'test@example',name:'מאיה לוי',unread:152,text:'קבענו לשבע?',at},other={jid:'other@example',name:'יונתן',text:'היי',at:at-60000};
   const rows=[{id:'a',text:'קבענו לשבע?',kind:'text',at},{id:'b',text:'מה לגבי הערב?',kind:'text',at:at-60000,mine:true},{id:'c',kind:'video',caption:'ים',text:'ים',at:at-70000,width:600,height:310,seconds:14},{id:'d',text:'Message unavailable',kind:'unavailable',reason:'missing_history',at:at-90000}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[first,other];break;
     case 'findPosts':v.matches=(r.category==='media'?[rows[2]]:rows.slice(0,2)).map(m=>({...m,jid:first.jid,name:first.name}));break;
     case 'around':v.messages=rows;v.historical=!window.latestResult;v.draft=originalDraft;break;
     case 'thread':v.messages=rows;break;
     case 'preview':v.status='expired';break;
     case 'recover':v.requested=true;break;
     case 'send':v={cached:true,id:'new',at:Date.now()};break;
     case 'pin':first.pinned=r.flag;break;
     case 'revise':rows[1].text=r.text;rows[1].edited=true;break;
     case 'star':rows[0].star=r.flag;break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  await p.locator('#chatRows .contact').first().waitFor();
  const menu=async (id,label)=>{await p.locator('#'+id).click();await p.locator('#menu').getByText(label,{exact:true}).click()};
  await menu('inboxMore','חיפוש בכל ההודעות');
  const found=p.locator('.waFound').first();
  await found.waitFor();
  assert.equal((await calls('thread')).length,0);
  await p.locator('.waFindTop input').fill('לשבע');
  await p.locator('.waAdvanced').click();
  await p.locator('.waFindFields input[type=date]').fill('2026-01-15');
  await p.locator('.waFindFields .waChip').click();
  await found.locator('mark').waitFor();
  const q=(await calls('findPosts')).at(-1);
  assert.equal(q.text,'לשבע');assert.equal(q.author,'@me');assert.equal(q.untilMS-q.fromMS,86400000);
  await shot('lookup');await found.click();
  await p.locator('#history [data-jump]').waitFor();
  const original=await p.evaluate(()=>originalDraft);
  assert.equal(await p.locator('#draft').inputValue(),original);
  await p.locator('.waLatest').click();await p.locator('.waLatest').waitFor({state:'hidden'});
  assert.equal(await p.locator('#draft').inputValue(),original);
  await p.locator('#draft').fill('להמשיך כאן');
  await p.locator('#who').click();
  await p.locator('#chatInfo').getByText('מדיה, קבצים וקישורים',{exact:true}).click();
  await p.locator('.waTile').waitFor();
  assert.equal((await calls('findPosts')).at(-1).jid,'test@example');
  await shot('gallery');await p.locator('.infoBack').click();
  await p.locator('#chatInfo .infoHero').waitFor();await p.locator('.infoBack').click();
  await menu('roomMore','חיפוש בשיחה');await found.click();
  await p.locator('.waLatest').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),'להמשיך כאן');
  // Cold start, jump directly to the newest window without opening the thread first.
  await p.reload();await p.evaluate(()=>{window.latestResult=true;deviceInsets(390,900,32,24,0)});
  await p.locator('#chatRows .contact').first().waitFor();
  await menu('inboxMore','חיפוש בכל ההודעות');await found.click();
  await p.locator('#history [data-jump]').waitFor();
  assert.equal(await p.locator('#draft').inputValue(),original);
  assert.equal((await calls('saveDraft')).length,0);
  assert.deepEqual(errors,[]);
  console.log('Local history, sender, date, jump, latest, profile gallery and draft recovery passed');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
