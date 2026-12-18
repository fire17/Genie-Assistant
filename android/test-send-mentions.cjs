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
   const team={jid:'444-555@g.us',group:true,name:'Team',at:Date.now()},other={jid:'777@lid',name:'Other',at:Date.now()-100};
   const members=[{name:'אור',jid:'200@s.whatsapp.net',identity:'+200'},{name:'Alex',jid:'300@lid',identity:'WhatsApp ID · 300'}];
   window.requests=[];
   window.GenieWhatsApp={request(id,raw){
    const r=JSON.parse(raw);requests.push(r);let v={};
    switch(r.op){
     case 'state':v={phase:'online',linked:true,rev:1};break;
     case 'list':v.chats=[team,other];break;
     case 'thread':
      v.messages=[];
      if(r.jid===team.jid&&window.restoreMarks){v.draft='@Alex ';v.draftTags=[{start:0,end:5,jid:'300@lid'}]}
      break;
     case 'mentionRoster':
      if(window.defer){window.release=()=>waReply(id,JSON.stringify({members}));return}
      v={members};break;
     case 'sendMention':
      window.approve=ok=>{delete window.approve;waReply(id,JSON.stringify(ok?{cached:true,id:'sent-'+id,at:Date.now(),text:'🎉 @200 @300!',mentions:{'@200':'@אור','@300':'@Alex'}}:{error:'cancelled'}))};
      return;
     case 'send':v.error='cancelled';break;
    }
    setTimeout(()=>waReply(id,JSON.stringify(v)),7)
   }}
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  await p.evaluate(()=>deviceInsets(390,900,32,24,0));
  const room=name=>p.locator('#chatRows .contact').filter({hasText:name}).tap();
  const editor=p.locator('#draft'),choices=p.locator('.waTagChoice'),chips=p.locator('.waTagPill');
  const calls=op=>p.evaluate(op=>requests.filter(r=>r.op===op),op);
  const leave=()=>p.locator('#leaveRoom').tap();
  await room('Team');await editor.tap();
  assert.equal((await calls('mentionRoster')).length,0);
  await p.keyboard.insertText('mail@example');
  assert.equal((await calls('mentionRoster')).length,0);
  await editor.fill('  🎉 ');
  await p.keyboard.insertText('@');
  await choices.first().waitFor();
  assert.equal(await choices.count(),2);
  await choices.first().evaluate(el=>el.click());
  assert.equal(await chips.count(),0);
  await choices.first().tap();
  assert.equal(await editor.inputValue(),'  🎉 @אור ');
  await p.keyboard.insertText('@');await p.keyboard.type('Al');
  assert.equal(await choices.count(),1);
  await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
  assert.equal(await chips.count(),2);
  await p.keyboard.press('Backspace');await p.keyboard.insertText('!');
  assert.equal((await calls('sendMention')).length,0);
  assert.deepEqual(await calls('mentionRoster'),[{op:'mentionRoster',jid:'444-555@g.us'}]);
  const send=async()=>{await p.locator('#send').tap();await p.waitForFunction(()=>window.approve!==undefined)};
  await send();
  const r=(await calls('sendMention'))[0];
  assert.equal(r.text,'🎉 @אור @Alex!');
  assert.deepEqual(r.tags,[{start:3,end:7,jid:'200@s.whatsapp.net'},{start:8,end:13,jid:'300@lid'}]);
  await p.evaluate(()=>approve(false));
  assert.equal(await chips.count(),2);
  await p.waitForFunction(()=>requests.some(r=>r.op==='saveDraft'&&r.tags?.length===2));
  await leave();await room('Other');await editor.tap();await p.keyboard.insertText('@');
  assert.equal(await chips.count(),0);
  assert.equal((await calls('mentionRoster')).length,1);
  await leave();await room('Team');await chips.first().waitFor();
  assert.equal(await chips.count(),2);
  await send();await p.evaluate(()=>approve(true));await p.locator('#history .waMention').first().waitFor();
  assert.equal(await p.locator('#history .waMention').count(),2);
  assert.equal(await editor.inputValue(),'');
  assert.equal(await chips.count(),0);
  await editor.tap();await p.keyboard.insertText('@');
  await choices.last().tap();await chips.first().tap();
  assert.equal(await chips.count(),0);assert.equal(await editor.inputValue(),'@Alex ');
  await p.locator('#send').tap();await p.waitForFunction(()=>requests.some(r=>r.op==='send'));
  assert.equal((await calls('send'))[0].tags,undefined);
  await editor.fill('');await leave();
  await p.evaluate(()=>window.defer=true);await room('Team');
  await editor.tap();await p.keyboard.insertText('@');await p.waitForFunction(()=>window.release!==undefined);
  await leave();await room('Other');await p.evaluate(()=>release());
  assert.equal(await choices.count(),0);
  assert.equal(await chips.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Linked group mentions, local search, explicit picks, UTF-16 offsets, draft safety and stale roster teardown passed')
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
