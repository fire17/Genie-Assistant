// All bridge operations terminate in this fixture. No account or network.
const {chromium}=require('playwright-core'),{execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve(__dirname,'..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-actions-')),file=path.join(dir,'index.html');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  execFileSync(process.execPath,['android/pack.cjs',file],{cwd:root});
  const p=await browser.newPage({viewport:{width:390,height:900},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(3900);
  await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
  await p.addInitScript(()=>{
   window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){}};
   window.requests=[];const at=Date.now(),first={jid:'test@example',name:'מאיה לוי',unread:152,text:'קבענו לשבע?',at},other={jid:'other@example',name:'יונתן',text:'היי',at:at-60000};
   const rows=[{id:'a',text:'קבענו לשבע?',kind:'text',at},{id:'b',text:'מה לגבי הערב?',kind:'text',at:at-60000,mine:true},{id:'c',kind:'video',caption:'ים',text:'ים',at:at-70000,width:600,height:310,seconds:14},{id:'d',text:'Message unavailable',kind:'unavailable',reason:'missing_history',at:at-90000}];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[first,other];break;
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
  const action=id=>p.locator(':is(#pickBar,#chatActions) [data-act="'+id+'"]:visible');
  const post=id=>p.locator('[data-wa-id="'+id+'"] .bubble');
  const hold=async target=>{await target.dispatchEvent('contextmenu',{bubbles:true,cancelable:true});await action('cancel').waitFor()};
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const contact=p.locator('#chatRows .contact').first();
  await contact.waitFor();await hold(contact);assert(await p.locator('#chatActions').isHidden());await shot('conversation-options');
  await p.locator('#chatRows .contact').last().tap();
  assert.equal(await p.locator('#chatRows .picked').count(),2);
  await p.locator('#chatRows .contact').last().tap();
  assert.equal(await p.locator('#chatRows .picked').count(),1);
  assert.equal((await calls('thread')).length,0);
  await action('pin').click();await p.locator('.selPinMark').waitFor();assert.equal((await calls('pin'))[0].flag,true);
  await contact.click();await post('a').waitFor();await p.waitForTimeout(310);
  await post('c').locator('.waRecover').click();await post('d').locator('.waRecover').click();
  assert.deepEqual((await calls('recover')).map(r=>r.id),['c','d']);
  await hold(post('a'));assert(await p.locator('#chatActions').isHidden());
  await post('b').tap();assert.equal(await p.locator('#pickBar strong').innerText(),'2');await shot('bulk');
  await p.locator('#pickBar [data-act=forward]').click();await p.locator('.selPerson').last().click();
  assert.equal(await p.locator('.selText').innerText(),'מה לגבי הערב?\nקבענו לשבע?');
  await action('cancel').click();assert.equal((await calls('send')).length,0);
  await hold(post('a'));await shot('message-options');
  await action('reply').click();assert.equal(await p.locator('#quoteBox span').textContent(),'קבענו לשבע?');
  await p.locator('#draft').fill('כן');await p.locator('#send').click();await post('new').waitFor();
  assert.equal((await calls('send'))[0].id,'a');assert.equal(await post('new').locator('.snippet').textContent(),'קבענו לשבע?');
  await hold(post('a'));await action('more').click();await action('react').click();await p.locator('.selReact button').first().click();
  await post('a').locator('.waReactions').waitFor();assert.equal((await calls('react'))[0].text,'👍');
  await hold(post('a'));await action('star').click();await post('a').locator('.messageStar').waitFor();
  await hold(post('b'));await action('more').click();await action('edit').click();await p.locator('.selEdit').fill('קפה בערב?');await action('save').click();
  await p.waitForFunction(()=>document.querySelector('[data-wa-id=b] .caption').textContent==='קפה בערב?');
  await hold(post('a'));await action('forward').click();await p.locator('.selPerson').last().click();await action('cancel').click();
  assert.equal((await calls('send')).length,1);
  await hold(post('a'));await action('delete').click();assert.equal(await action('revoke').count(),0);
  await action('hide').click();await post('a').waitFor({state:'detached'});
  await p.waitForTimeout(620);assert.equal(await post('a').count(),0,'stale sync must not resurrect a hidden row');
  assert.equal((await calls('hide'))[0].id,'a');assert.deepEqual(errors,[]);
  console.log('Linked chat options, quote, star, reaction, edit, forward cancellation, local hide, expired media and history recovery passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
