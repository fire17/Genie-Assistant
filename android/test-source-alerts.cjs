// Exercise Android's packaged feed boundaries using local messages only.
const assert=require('node:assert/strict');
module.exports=async(browser,file)=>{
 const p=await browser.newPage({viewport:{width:390,height:850}});
 p.setDefaultTimeout(4500);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',path:file}):r.abort());
 await p.addInitScript(()=>{
  window.cards=[];window.styleCode=2;
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
   overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},
   shareHealth(){},pinChat(){},storyEnabled:()=>false,story(){},sourceAlertStyle:()=>styleCode,
   sourceAlert:(token,json)=>cards.push({token,...(json?JSON.parse(json):{clear:true})})};
  window.sms={jid:'1@sms',phone:'+15550100001',name:'Ada',mine:false,text:'Earlier',at:Date.now()-1000,unread:1};
  window.GenieSms={request(id,raw){
   const {op}=JSON.parse(raw);
   const data={prepare:{},state:{enabled:true,contacts:true},list:{chats:[sms]},
    thread:{messages:[{id:'a',at:sms.at,text:sms.text,mine:false}]}};
   queueMicrotask(()=>smsReply(id,JSON.stringify(data[op]||{})))
  }};
  window.GenieWhatsApp={request(id,raw){
   const {op}=JSON.parse(raw);
   const data={state:{linked:true,phase:'online',rev:1,account:'a'.repeat(64)},list:{chats:[]}};
   queueMicrotask(()=>waReply(id,JSON.stringify(data[op]||{})))
  }};
  localStorage.setItem('genie.inbox.sources.v1',JSON.stringify({defaults:{sms:true}}))
 });
 await p.goto('https://appassets.androidplatform.net/index.html');
 await p.evaluate(()=>deviceInsets(390,850,32,24,0));
 await p.locator('#chatRows .contact').filter({hasText:'Earlier'}).first().waitFor();
 const update=fields=>p.evaluate(async fields=>{
  Object.assign(sms,{at:sms.at+100},fields);
  await chatFeeds.changed('sms');
  return cards.filter(r=>!r.clear)
 },fields);
 assert.deepEqual(await p.evaluate(()=>cards),[]);
 assert.deepEqual(await update({text:'sent',mine:true}),[]);
 assert.deepEqual(await update({text:'mute',mine:false,muted:true}),[]);
 assert.deepEqual(await update({text:'hidden',muted:false,once:true}),[]);
 let posted=await update({text:'שלום',once:false});
 assert.equal(posted.length,1);
 assert.equal(posted[0].detail.name,'Ada');assert.equal(posted[0].detail.text,'שלום');
 assert.equal(posted[0].source,'SMS');assert.match(posted[0].token,/^[\da-f]{32}$/);
 assert(!JSON.stringify(posted).includes('1@sms'));
 await p.evaluate(()=>chatFeeds.changed('sms'));
 assert.equal(await p.evaluate(()=>cards.filter(r=>!r.clear).length),1);
 await p.evaluate(()=>window.styleCode=0);
 posted=await update({text:'private'});
 assert.equal(posted.length,2);assert(!posted[1].detail);
 assert.equal(posted[0].token,posted[1].token);
 await p.evaluate(()=>window.styleCode=-1);
 assert.equal((await update({text:'disabled'})).length,2);
 await p.evaluate(()=>window.styleCode=2);
 posted=await update({text:'Latest'});
 await p.evaluate(key=>genieSourceAlerts.open(key),posted.at(-1).token);
 await p.locator('#history').getByText('Latest').first().waitFor();
 assert.equal((await update({text:'Already here'})).length,3);
 await p.evaluate(()=>{
  const a=genieSourceAlerts;
  a.notify('telegram','tg.1.2','44',()=>false,()=>({text:'Muted'}),Date.now(),1);
  a.notify('telegram','tg.1.2','45',()=>true,()=>null,Date.now(),1);
  a.notify('telegram','tg.1.2','46',()=>true,()=>({text:'Fresh',name:'Group',sender:'Jo',group:true}),Date.now(),1);
  a.agent({name:'QA',key:'agent-1',unread:1,posts:[{id:'x',at:Date.now(),voice:true}]},'voice',false);
  a.agent({name:'QA',key:'agent-1',unread:1,posts:[{id:'p',at:Date.now(),text:'photo.jpg',attachment:new Blob(['photo'],{type:'image/jpeg'})}]},'media',false);
  a.agent({name:'QA',key:'agent-1',unread:1,posts:[{id:'y',at:Date.now(),mine:true}]},'text',false)
 });
 const others=await p.evaluate(()=>cards.filter(r=>!r.clear&&r.source!=='SMS'));
 assert.equal(others.length,4);assert(!others[0].detail);assert.equal(others[1].detail.sender,'Jo');
 assert.equal(others[2].detail.text,'🎙 Voice message');
 assert.equal(others[3].detail.kind,'image');
 assert.deepEqual(errors,[]);await p.close();
 console.log('Packaged source alerts: first snapshot, private/disabled, inbound only, tap, foreground, protection, group and voice passed')
}
