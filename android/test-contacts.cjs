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
   const alice={jid:'111@s.whatsapp.net',name:'אלה'},ben={jid:'222@lid',name:'בן'},
    team={jid:'100@g.us',group:true,name:'הטיול שלנו',at:Date.now()};
   window.requests=[];window.approve=false;
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:window.namesReady?2:1,contactRev:window.namesReady?1:0};break;
     case 'list':v.chats=r.text?[]:[{...alice,at:Date.now()},{...ben,at:Date.now(),identityPhone:'+15550100129'}];break;
     case 'thread':
      v.messages=[];
      if(window.holdReopen&&r.phase==='recent'){
       window.holdReopen=false;window.releaseReopen=()=>waReply(id,JSON.stringify(v));return
      }
      break;
     case 'sendContact':v=window.approve?{cached:true,id:'card',at:Date.now()}:{error:'cancelled'};break;
     case 'addressBook':if(window.cards){
      v={contacts:[{jid:'15550100123@s.whatsapp.net',name:'Sam'},ben,team,{name:'אור',jid:'15550100124@s.whatsapp.net'},{jid:'15550100125@s.whatsapp.net',name:'self'}],self:'15550100125@s.whatsapp.net'};break
     }
     v={contacts:[alice,{name:'כפול',jid:'15550100129@s.whatsapp.net'},...(window.namesReady?[{name:'חדש',jid:'15550100123@s.whatsapp.net'}]:[])],self:'123@s.whatsapp.net'};break;
     case 'startContact':v={jid:r.jid||'15550100124@s.whatsapp.net',name:r.phone||'חדש'};break
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),15)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const search=p.locator('#searchBox'),calls=()=>p.evaluate(()=>requests.filter(r=>r.op==='startContact'));
  // The outgoing room stays visible during its exit animation. Check the
  // committed room and its recipient before inspecting the shared textarea.
  const room=p.locator('#glass.thread #room:not([inert])'),draft=room.locator('#draft');
  async function opened(name){
   await draft.waitFor();
   assert.equal(await room.locator('#who strong').textContent(),name)
  }
  await p.locator('#chatRows .contact').first().waitFor();
  await p.locator('#compose').tap();
  await p.getByText('הודעות לעצמי',{exact:true}).waitFor();
  assert.equal(await p.getByText('כפול',{exact:true}).count(),0);
  assert.equal(await p.getByText('חדש',{exact:true}).count(),0);
  await p.evaluate(()=>window.namesReady=true);
  await p.getByText('חדש',{exact:true}).waitFor();
  assert.equal(await p.getByText('כפול',{exact:true}).count(),0);
  await p.getByText('חדש',{exact:true}).click();
  await opened('חדש');await draft.fill('טיוטה');
  await p.locator('#leaveRoom').click();await p.locator('#compose').click();
  assert.deepEqual(await p.evaluate(()=>requests.filter(r=>r.op==='saveDraft')),[{op:'saveDraft',jid:'15550100123@s.whatsapp.net',text:'טיוטה'}]);
  await search.fill('+1 (555) 010-0124');
  await p.waitForTimeout(410);assert.deepEqual(await calls(),[{op:'startContact',jid:'15550100123@s.whatsapp.net'}]);
  await p.locator('.waStart').filter({hasText:'פתיחת שיחה ב־WhatsApp'}).click();
  await opened('+15550100124');
  assert.equal(await draft.inputValue(),'');
  assert.equal((await calls())[1].phone,'+15550100124');
  await p.locator('#leaveRoom').click();await p.locator('#compose').click();
  await p.evaluate(()=>window.holdReopen=true);
  await p.getByText('חדש',{exact:true}).click();
  await p.waitForFunction(()=>!!window.releaseReopen);
  assert.equal(await draft.count(),0);
  await p.evaluate(()=>window.releaseReopen());
  await opened('חדש');
  assert.equal(await draft.inputValue(),'טיוטה');
  await p.evaluate(()=>window.cards=true);
  const before=await calls();
  await p.locator('#photo').click();await p.locator('[data-attach=contact]').click();
  const picker=p.locator('.waShareContacts'),rows=picker.locator('.waShareRow'),filter=picker.locator('input');
  await rows.first().waitFor();assert.equal(await rows.count(),2);
  if(process.env.SHOTS){await p.waitForTimeout(310);await p.screenshot({path:path.join(process.env.SHOTS,'send-contact.png')})}
  await filter.fill('+1 (555) 010-0124');assert.equal(await rows.count(),1);
  assert.match(await rows.first().textContent(),/אור/);
  await filter.fill('0124');assert.equal(await rows.count(),1);
  await rows.first().click();await p.waitForFunction(()=>requests.some(r=>r.op==='sendContact'));
  await p.waitForFunction(()=>!document.querySelector('.waShareContacts input').disabled);
  assert(await picker.isVisible());
  await p.evaluate(()=>window.approve=true);
  await rows.first().click();await picker.waitFor({state:'hidden'});
  const cards=await p.evaluate(()=>requests.filter(r=>r.op==='sendContact'));
  assert.equal(cards.length,2);assert.deepEqual(cards[1],{op:'sendContact',jid:'15550100123@s.whatsapp.net',id:'15550100124@s.whatsapp.net',text:'אור'});
  assert.deepEqual(await calls(),before);
  assert.equal(await draft.inputValue(),'טיוטה');
  assert.equal(await p.evaluate(()=>requests.filter(r=>r.op==='send').length),0);
  assert.deepEqual(errors,[]);
  console.log('Synced contacts, explicit lookup, sharing with cancellation and draft isolation passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
