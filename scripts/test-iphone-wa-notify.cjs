// Synthetic session, isolated notification registration. No real account,
// push subscription, browser permission prompt or network is used.
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright-core');
const path=require('node:path');
const src=file=>path.resolve(__dirname,'../src/iphone',file);
function cards(){
 // Extract exactly the shared worker portion in a realm with no page,
 // application state, notification registration or browser storage.
 const source=require('node:fs').readFileSync(src('push.js'),'utf8');
 const code=source.split('// BEGIN genieWaCard')[1].split('// END genieWaCard')[0];
 const format=require('node:vm').runInNewContext(code+'\ngenieWaCard');
 const detail={kind:'text',group:false,name:'Example\nContact',text:'*Morning*\n _team_ 👋'};
 assert.deepEqual({...format(detail,false)},{title:'Example Contact',body:'Morning team 👋'});
 assert.deepEqual({...format({...detail,group:true,kind:'photo',name:'Test group',sender:'בדיקה',text:'*Sunrise*'},true)},
  {title:'Test group',body:'בדיקה: 📷 Sunrise'});
 assert.equal(format({...detail,text:'a_b_c https://example.invalid/a_b_c ~old~ `new`'},false).body,
  'a_b_c https://example.invalid/a_b_c old new');
 for(const [kind,en,he] of [['audio','🎙 Voice message','🎙 הודעה קולית'],['file','📎 Document','📎 מסמך'],
   ['video','🎥 Video','🎥 סרטון'],['poll','📊 Poll','📊 סקר'],['location','📍 Location','📍 מיקום'],
   ['sticker','Sticker','מדבקה'],['contact','👤 Contact','👤 איש קשר']]){
  const value={kind,group:true,sender:'test@lid',name:'123456',text:''};
  assert.deepEqual({...format(value,false)},{title:'WhatsApp group',body:en});
  assert.deepEqual({...format(value,true)},{title:'קבוצה ב־WhatsApp',body:he})
 }
 assert.equal(format({...detail,kind:'audio',text:'🎵 Audio'},true).body,'🎵 שמע');
 for(const text of ['GENIE-ASSISTANT sample','GCF1.sample','member@s.whatsapp.net']){
  assert.equal(format({...detail,text},false).body,'New WhatsApp message')
 }
 const many='🙂'.repeat(240);
 assert.equal(format({...detail,text:many},false).body,'🙂'.repeat(199)+'…');
 for(const kind of ['unknown','masked','once','ephemeral','deleted'])assert.equal(format({...detail,kind},false),null);
 for(const invalid of [null,{}, {...detail,error:true}, {...detail,group:0}])assert.equal(format(invalid,false),null);
 console.log('Shared WhatsApp cards, no-window formatting, localized media and private content checks passed')
}
async function bridge(){
 const vm=require('node:vm'),fs=require('node:fs');
 const listeners={},swListeners={},clients={},messages=[],records=[],operations=[];
 const controller={},ticket='a'.repeat(32);
 let phase='offline',linked=null,local,reply,offline=0;
 const document={hidden:false,addEventListener(){}};
 const navigator={serviceWorker:{controller,ready:Promise.resolve({active:controller}),
  addEventListener(type,fn){listeners[type]=fn}}};
 const window={
  addEventListener(){},dispatchEvent(){},waReply(id,value){reply=JSON.parse(value)},
  genieConsent:()=>true,
  genieWaPush:{linked(account,submit){linked=submit??null;records.push(account)},offline(){offline++}},
  geniePush:{whatsapp(fn){local=fn}},
  waChat:{reading:jid=>jid==='test'}
 };
 class Worker{
  postMessage({id,request}){
   const item=JSON.parse(request);operations.push(item);
   const answer=item.op==='state'?{phase,linked:true,account:'synthetic'}:
    item.phase===ticket?{jid:'test',name:'Test',group:true}:item.op==='logout'?{phase:'idle'}:{ok:true};
   queueMicrotask(()=>this.onmessage({data:{id,response:JSON.stringify(answer)}}))
  }
  terminate(){}
 }
 vm.runInNewContext(require('./wa-client.cjs')(),{window,navigator,document,Worker,Event,setTimeout,clearTimeout,
  localStorage:{getItem:()=>'1',setItem(){},removeItem(){}}});
 const host=window.GenieWhatsApp;
 const send=async op=>{await host.request(1,JSON.stringify({op}));return reply};
 for(const op of ['browserAlert','browserAlertPreview','browserPushKey','browserPushRegister'])assert.equal((await send(op)).error,'unsupported');
 assert.equal(operations.length,0);
 const scope='https://genie.invalid/iphone/';
 const self={registration:{scope},clients,addEventListener(type,fn){swListeners[type]=fn}};
 vm.runInNewContext(fs.readFileSync(src('sw.js'),'utf8'),{self,URL,MessageChannel,setTimeout,clearTimeout});
 const target=scope+'app.html',opened=[];
 const view={url:target,focus:async()=>view,postMessage(data,ports){
  messages.push(data);listeners.message({data,ports,isTrusted:true,source:controller})
 }};
 clients.matchAll=async()=>[];
 clients.openWindow=async url=>{opened.push(url);return view};
 async function click(value){
  let done;
  swListeners.notificationclick({waitUntil(task){done=task},
   notification:{data:{waTicket:value},tag:'genie-wa-'+value,close(){}}});
  await done
 }
 await click('bad');assert.equal(messages.length,0);
 await click(ticket);assert.equal(messages.length,1);
 assert.deepEqual(opened,[target,target]);
 assert.equal(await host.takeAlert(),null);
 await send('state');assert(local.isOpen('test'));assert.equal(linked,null);
 assert.equal((await local('invalid')).unlinked,true);
 await local('start');assert.deepEqual(operations.at(-1),{op:'browserAlert',phase:'start'});
 const background={},version='b'.repeat(32),reader=local;
 const before=operations.length;
 await reader.preview(ticket,version);
 window.genieWaPreview={enabled:()=>true,owns:async source=>source===background};
 await reader.preview(ticket,'bad');
 await reader.preview([ticket],version);
 assert.equal(operations.length,before);
 await reader.preview(ticket,version);
 assert.deepEqual(operations.at(-1),{op:'browserAlertPreview',ticket,version});
 document.hidden=true;assert.equal(await host.takeAlert(),null);document.hidden=false;
 assert.equal((await host.takeAlert()).jid,'test');assert.equal(await host.takeAlert(),null);
 const forged={kind:'genie-wa-open',waTicket:ticket};
 await listeners.message({data:forged,ports:[],isTrusted:true,source:{}});
 await listeners.message({data:forged,ports:[],isTrusted:false,source:controller});
 await listeners.message({data:messages[0],ports:[],isTrusted:true,source:controller});
 assert.equal(await host.takeAlert(),null);
 await listeners.message({data:forged,ports:[],isTrusted:true,source:background});
 assert.equal((await host.takeAlert()).jid,'test');
 phase='online';await send('state');await send('state');
 assert.deepEqual(records,['synthetic']);
 assert.equal((await linked({op:'send'})).error,'invalid');
 assert.equal((await linked({op:'browserPushKey',Op:'send'})).error,'invalid');
 assert.equal((await linked({op:'browserPushKey',account:'other'})).ok,true);
 assert.deepEqual(operations.at(-1),{op:'browserPushKey',account:'synthetic'});
 clients.matchAll=async()=>[view];await click(ticket);assert.equal(opened.length,2);
 assert.equal((await host.takeAlert()).jid,'test');
 let task;
 const tag='genie-local-'+ticket;
 swListeners.notificationclick({waitUntil(promise){task=promise},notification:{tag,close(){}}});
 await task;
 assert.deepEqual({...messages.at(-1)},{kind:'genie-local-open',tag});
 phase='offline';await send('state');assert.equal(offline,1);
 assert.equal((await linked({op:'browserPushRegister'})).error,'unavailable');
 const previous=linked;
 phase='online';await send('state');
 assert.equal((await previous({op:'browserPushKey'})).error,'unavailable');
 assert.equal((await linked({op:'browserPushKey'})).ok,true);
 await send('logout');
 assert.equal(local,null);assert.equal(linked,null);
 await reader.preview(ticket,version);assert.equal(operations.at(-1).op,'logout');
 console.log('Cold and warm notification clicks, source checks, private worker scope and unlink passed')
}
async function test(browser,lang){
 const p=await browser.newPage({viewport:{width:lang==='he'?320:390,height:640},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 try{
  await p.route('**/*',r=>r.request().url()==='https://genie.invalid/'?
   r.fulfill({contentType:'text/html',body:'<html lang="'+lang+'"><meta name="viewport" content="width=device-width,initial-scale=1"><body></body></html>'}):
   r.abort());
  async function boot(permission='default'){
   await p.goto('https://genie.invalid/');
   await p.evaluate(grant=>{
    window.shown=[];window.ops=[];window.prompts=[];window.active=[];window.hiddenPage=false;
    Object.defineProperty(window,'Notification',{value:{permission:grant,requestPermission:async()=>{
     prompts.push(navigator.userActivation?.isActive??true);
     return Notification.permission='granted'
    }}});
    Object.defineProperty(window,'PushManager',{value:undefined});
    Object.defineProperty(document,'hidden',{get:()=>hiddenPage});
    Object.defineProperty(navigator,'serviceWorker',{value:{ready:Promise.resolve({
     showNotification:async(title,options)=>{
      if(window.failNext){window.failNext=false;throw Error('transient')}
      shown.push({title,options});
      const item={title,...options,close(){active=active.filter(n=>n!==item)}};
      active=active.filter(n=>n.tag!==item.tag);active.push(item)
     },
     getNotifications:async()=>active.slice(),
     get pushManager(){throw Error('No subscription for local delivery')}
    })}});
    window.source=async op=>{
     ops.push(op);
     if(op==='disable')return {};
     if(op==='start')return {alerts:[entry('0')]};
     return new Promise(resolve=>{window.answer=resolve})
    };
    window.source.isOpen=jid=>jid===window.openThread;
    window.entry=id=>({ticket:'a'.repeat(32),event:id.repeat(32),version:'v',count:1,jid:'private-test',name:'Private Name',body:'Private Text'});
    window.deliver=data=>{const fn=window.answer;window.answer=null;fn(data)};
    window.visibility=value=>{hiddenPage=value;document.dispatchEvent(new Event('visibilitychange'))};
    window.remote='offline';window.registered=0;
    window.genieWaPush={
     status:async()=>remote,
     received:()=>genieWaReceipt('read'),
     lastAlert:()=>genieWaReceipt('lastAlert'),wake:()=>genieWaReceipt('wake'),
     enable:async()=>{if(!registered++)throw Error('registration');remote='enabled';return true},
     disable:async()=>{remote='off';return true}
    }
   },permission);
   await p.addStyleTag({path:src('permissions.css')});
   for(const file of ['push.js','wa-receipt.js','permissions.js'])await p.addScriptTag({path:src(file)});
   await p.evaluate(()=>{geniePush.whatsapp(source);geniePush.whatsapp(source);geniePermissions.open()})
  }
  const row=p.locator('[data-permission=wa]');
  const allow=row.locator('.gpAllow');
  const state=s=>p.locator('[data-permission=wa][data-state="'+s+'"]').waitFor();
  const waiting=()=>p.waitForFunction(()=>typeof window.answer==='function');
  const count=()=>p.evaluate(()=>shown.length);
  const incoming=async id=>{
   await waiting();
   await p.evaluate(id=>deliver({alerts:[entry(id)]}),id);
   await waiting()
  };
  await boot();
  await state('off');
  assert(await p.locator('#geniePermissions .gpBody').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await allow.evaluate(el=>el.click());
  assert.deepEqual(await p.evaluate(()=>[ops,prompts]),[[],[]]);
  await allow.tap();await state('enabled');await waiting();
  assert.deepEqual(await p.evaluate(()=>[ops,prompts]),[['start','watch'],[true]]);
  const closed=p.locator('[data-permission=waClosed]');
  const remoteState=s=>p.locator('[data-permission=waClosed][data-state="'+s+'"]').waitFor();
  await remoteState('offline');
  assert(await closed.locator('.gpAllow').isHidden());
  await p.evaluate(()=>{remote='off';window.dispatchEvent(new Event('geniepushchange'))});
  await remoteState('off');
  await closed.locator('.gpAllow').evaluate(el=>el.click());
  assert.equal(await p.evaluate(()=>registered),0);
  await closed.locator('.gpAllow').tap();
  await p.waitForFunction(()=>registered===1);
  assert.match(await closed.locator('.gpHint').innerText(),/confirm|אישרה/);
  assert.equal(await row.getAttribute('data-state'),'enabled');
  await closed.locator('.gpAllow').tap();await remoteState('enabled');
  assert(await closed.locator('.gpTest').isHidden());
  const hint=closed.locator('.gpHint');
  assert.match(await hint.innerText(),/Registered|נרשם/);
  assert.deepEqual(await p.evaluate(async()=>{
   await genieWaReceipt('arm');
   const before=await genieWaReceipt('read');
   await genieWaReceipt('received');await genieWaReceipt('resume');
   window.dispatchEvent(new Event('geniepushchange'));
   return [before,await genieWaReceipt('read')]
  }),[false,true]);
  await hint.filter({hasText:/has received|המכשיר קיבל/}).waitFor();
  for(const [wake,match] of [['synced',/synced the last preview|סנכרן את התצוגה/],['timeout',/took too long|ארך יותר מדי/]]){
   await p.evaluate(async wake=>{
    await genieWaReceipt('received',{wake,kind:wake==='synced'?'preview':'unavailable'});
    window.dispatchEvent(new Event('geniepushchange'))
   },wake);
   await hint.filter({hasText:match}).waitFor()
  }
  assert.deepEqual(await p.evaluate(async()=>{
   await genieWaReceipt('arm');const fresh=await genieWaReceipt('read');
   await genieWaReceipt('received');await genieWaReceipt('forget');
   await genieWaReceipt('received');
   return [fresh,await genieWaReceipt('read')]
  }),[false,false]);
  await closed.locator('.gpAllow').tap();await remoteState('off');
  assert.equal(await row.getAttribute('data-state'),'enabled');
  assert.equal(await count(),0);
  await incoming('0');assert.equal(await count(),0);
  await p.evaluate(()=>{window.openThread='private-test'});
  await incoming('1');assert.equal(await count(),0);
  await p.evaluate(()=>visibility(true));
  await incoming('2');assert.equal(await count(),1);
  const notification=await p.evaluate(()=>shown[0]);
  assert.equal(notification.title,'Genie');
  assert.equal(notification.options.lang,lang);
  assert.deepEqual(notification.options.data,{waTicket:'a'.repeat(32)});
  assert.doesNotMatch(JSON.stringify(notification),/private|@/i);
  await p.evaluate(()=>deliver({alerts:[{...entry('2'),version:'edited'}, {...entry('3'),ticket:'bad'}, {...entry('4'),count:0}]}));
  await waiting();assert.equal(await count(),1);
  await p.evaluate(()=>visibility(false));await p.waitForFunction(()=>active.length===0);
  await p.evaluate(()=>{window.openThread=null;window.failNext=true});
  await incoming('3');assert.equal(await count(),1);
  await incoming('3');assert.equal(await count(),2);
  await p.evaluate(()=>deliver({alerts:[]}));
  await waiting();await p.waitForFunction(()=>active.length===0);
  await incoming('3');assert.equal(await count(),2);
  await row.locator('.gpTest').tap();await p.waitForFunction(()=>shown.length===3);
  await allow.tap();await state('off');
  await p.evaluate(()=>deliver({alerts:[entry('4')]}));
  assert.equal(await count(),3);
  assert.equal(await p.evaluate(()=>ops.at(-1)),'disable');
  assert.deepEqual(await p.evaluate(()=>Object.values(localStorage)),['0']);
  await boot('granted');await state('off');
  assert.deepEqual(await p.evaluate(()=>ops),[]);
  await allow.tap();await state('enabled');await waiting();
  assert.deepEqual(await p.evaluate(()=>prompts),[]);
  await p.evaluate(()=>{geniePush.whatsapp(null);deliver({alerts:[entry('6')]})});
  assert.equal(await count(),0);
  await boot('granted');await state('enabled');await waiting();
  await incoming('0');assert.equal(await count(),0);
  await incoming('7');assert.equal(await count(),1);
  await p.evaluate(()=>{Notification.permission='denied';visibility(false);deliver({alerts:[entry('8')]})});
  await state('denied');
  assert.equal(await count(),1);
  // Only the trusted worker lookup can populate a preview. Ignore fields on
  // the event itself and render with the same compact parser as the inbox.
  await boot('granted');await waiting();
  await p.evaluate(()=>{
   window.inboxLabel=(he,en)=>en;
   window.node=(tag,cls,text)=>{
    const el=document.createElement(tag);if(text)el.textContent=text;return el
   };
   window.reveal=true;window.remoteScope=false;
   window.lookups=[];window.remoteShown=[];window.remoteActive=[];
   window.genieWaPreview={enabled:()=>reveal,registration:async()=>remoteScope?{
    showNotification:async(title,options)=>{
     remoteShown.push({title,options});
     const item={title,...options,close(){remoteActive=remoteActive.filter(n=>n!==item)}};
     remoteActive=remoteActive.filter(n=>n.tag!==item.tag);remoteActive.push(item)
    },
    getNotifications:async()=>remoteActive.slice()
   }:null};
   const old=window.entry;
   window.entry=id=>({...old(id),version:id.repeat(32)});
   window.detail={kind:'text',group:false,name:'Example\nContact',text:'*Morning*\n _team_ 👋',time:1000};
   window.source.preview=async(ticket,version)=>{lookups.push({ticket,version});return detail}
  });
  for(const file of ['../chat/format.js','chats.js'])await p.addScriptTag({path:src(file)});
  await incoming('1');
  const first=await p.evaluate(()=>shown[0]);
  assert.equal(first.title,'Example Contact');
  assert.equal(first.options.body,'Morning team 👋');
  assert.equal(first.options.timestamp,1000);
  assert.deepEqual(first.options.data,{waTicket:'a'.repeat(32)});
  assert.deepEqual(await p.evaluate(()=>lookups),[{ticket:'a'.repeat(32),version:'1'.repeat(32)}]);
  assert.deepEqual(await p.evaluate(()=>geniePush.wa.previewForPush()),first);
  await p.evaluate(()=>{
   window.remoteScope=true;
   window.detail={kind:'photo',name:'Test group',sender:'בדיקה',text:'*Sunrise*',group:true};
   window.pendingPreview=geniePush.wa.previewForPush()
  });
  await incoming('2');
  const group=await p.evaluate(()=>remoteShown[0]);
  assert.equal(group.title,'Test group');
  assert.equal(group.options.body,'בדיקה: 📷 Sunrise');
  assert.deepEqual(await p.evaluate(()=>pendingPreview),group);
  await p.evaluate(()=>deliver({alerts:[]}));await waiting();
  await p.waitForFunction(()=>!remoteActive.length&&!active.length);
  await p.evaluate(()=>{window.detail={kind:'audio',group:false,name:'Example',text:'🎙 Voice message'}});
  await incoming('3');
  assert.equal(await p.evaluate(()=>remoteShown[1].options.body),lang==='he'?'🎙 הודעה קולית':'🎙 Voice message');
  // An edit cannot leave obsolete preview text on the lock screen or
  // wake a second time. Deleted or otherwise ineligible messages vanish.
  await p.evaluate(()=>deliver({alerts:[{...entry('3'),version:'4'.repeat(32)}]}));await waiting();
  await p.waitForFunction(()=>!remoteActive.length);
  await p.evaluate(()=>{window.detail={}});
  await incoming('4');
  assert.deepEqual(await p.evaluate(()=>[shown.length,remoteShown.length]),[1,2]);
  // A permission change during resolution cannot leak content.
  await p.evaluate(()=>{
   window.source.preview=async()=>{window.reveal=false;return {kind:'text',group:false,name:'Secret',text:'Secret'}};
  });
  await incoming('5');
  assert.equal(await p.evaluate(()=>shown[1].title),'Genie');
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(shown[1])),/secret|private/i);
  assert.equal(await p.evaluate(()=>geniePush.wa.previewForPush()),null);
  // Do not guess a push target when distinct chats arrive in one batch.
  await p.evaluate(()=>{
   window.reveal=true;
   window.source.preview=async()=>({kind:'text',group:false,name:'Example',text:'Hi'});
   deliver({alerts:[entry('6'),{...entry('7'),jid:'second-test',ticket:'b'.repeat(32)}]})
  });
  await waiting();
  assert.equal(await p.evaluate(()=>remoteShown.length),4);
  assert.equal(await p.evaluate(()=>geniePush.wa.previewForPush()),null);
  await p.evaluate(()=>{window.reveal=false;geniePush.wa.refresh()});
  await p.waitForFunction(()=>!remoteActive.length);
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/Example|Morning|Sunrise|Secret|private/);
  assert.deepEqual(errors,[]);
  console.log(lang,'WhatsApp local notifications, permissions, session and privacy checks passed')
 }finally{await p.close()}
}
(async()=>{
 cards();
 await bridge();
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await test(browser,'en');await test(browser,'he')}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
