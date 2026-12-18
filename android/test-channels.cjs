// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-channels-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];window.mode='ok';
   const at=Date.now(),sample={jid:'test@example',name:'Chat',unread:7,text:'Hi',at};
   const channels=[
    {name:'אור ראשון',description:'מקומות יפים לטיולים בסוף השבוע',verified:true,followers:32000,jid:'123@newsletter'},
    {name:'Studio sessions',description:'Live music, on stage and backstage',followers:342000,jid:'456@newsletter'},
    {name:'גן התבלינים',description:'מתכונים עונתיים',followers:7900,jid:'789@newsletter'}
   ];
   const posts=[{id:'39',kind:'text',text:'*הזריחה בשעה שש*\nמחר ניפגש ליד הגשר להליכה לאורכו של הנחל.',at,views:280,reactions:[{symbol:'💙',count:23},{symbol:'🌱',count:14}]},{id:'38',kind:'photo',text:'First light',thumbnail:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aV8AAAAASUVORK5CYII=',mime:'image/png',at:at-7200000},{id:'37',kind:'unavailable',at:at-85200000}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[sample];break;
     case 'channels':v=mode==='offline'?{error:'connection'}:{channels:mode==='empty'?[]:channels};break;
     case 'channelPosts':v=mode==='gone'?{gone:true}:mode==='offline'?{error:'connection'}:r.before?{posts:[posts[2],{id:'36',kind:'text',text:'<img src=x onerror=alert(1)>',at:at-86400000}]}:{posts,before:'37'};break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),mode==='slow'&&r.op==='channelPosts'?350:10)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const shot=async name=>{if(process.env.SHOTS){await p.waitForTimeout(250);await p.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const mode=value=>p.evaluate(v=>window.mode=v,value);
  const open=async label=>{await p.locator('#inboxMore').click();await p.locator('#menu').getByText(label,{exact:true}).click()};
  const rows=p.locator('.chRow'),post=p.locator('.chPost'),back=p.locator('.infoBack'),refresh=p.locator('.chRefresh');
  await p.locator('#chatRows .contact').first().waitFor();
  assert.equal((await calls('channels')).length,0);
  await open('ערוצים');await rows.first().waitFor();
  assert.equal(await rows.count(),3);assert.equal((await calls('channelPosts')).length,0);
  await shot('channels');
  await p.locator('.chLookup input').fill('נחל אחר');
  assert.equal(await rows.count(),0);
  await p.locator('.chLookup input').fill('טיולים');
  assert.equal(await rows.count(),1);
  await rows.first().click();await post.first().waitFor();
  assert.equal((await calls('channelPosts'))[0].jid,'123@newsletter');
  assert.equal(await post.count(),3);assert.equal(await post.first().locator('strong').count(),1);
  assert.equal(await p.locator('.chReaction').count(),2);
  assert.equal(await p.locator('.chMissing').count(),1);
  assert.equal(await p.locator('.chPost img').count(),1);
  await shot('updates');
  await p.locator('.chState button').click();await post.nth(3).waitFor();
  assert.equal((await calls('channelPosts')).at(-1).before,'37');
  assert.equal(await post.count(),4);assert.equal(await post.last().locator('img').count(),0);
  await mode('offline');await refresh.click();await p.locator('.chState button').waitFor();
  assert.equal(await post.count(),4);
  await mode('gone');await p.locator('.chState button').click();await p.getByText('הערוץ כבר לא זמין').waitFor();
  assert.equal(await post.count(),0);
  await back.click();assert.equal(await rows.count(),0);await p.locator('.chLookup input').fill('');
  assert.equal(await rows.count(),2);
  await mode('slow');await rows.first().click();await back.click();await p.waitForTimeout(430);
  assert.equal(await post.count(),0);assert.equal(await rows.count(),2);await back.click();
  await mode('offline');await p.evaluate(()=>document.querySelector('#stage').dir='ltr');
  await open('Channels');await p.getByText('Try again').click({trial:true});
  await mode('empty');await p.getByText('Try again').click();await p.getByText(/not following any channels/).waitFor();
  await mode('ok');await refresh.click();await rows.first().waitFor();
  await shot('channels-en');
  await p.locator('.chLookup input').fill('studio');await rows.first().click();await post.first().waitFor();
  await p.evaluate(()=>chatInfo.back());assert.equal(await rows.count(),1);
  await p.evaluate(()=>chatInfo.back());assert.equal(await p.locator('.chBody').count(),0);
  assert.deepEqual(await p.evaluate(()=>[...new Set(requests.map(r=>r.op).filter(op=>!['state','list','avatar','channels','channelPosts'].includes(op)))]),[]);
  assert.ok((await calls('avatar')).every(r=>r.jid==='test@example'));
  assert.deepEqual(errors,[]);
  console.log('Channels list, scoped search, posts, pagination, privacy, stale reads, retries and navigation passed offline');
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
