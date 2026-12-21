// Offline. No identity, network, guest filesystem or browser storage.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const client=require('./wa-client.cjs'),source=client();
function setup(storage=new Map(),gate=false,timers={}){
 const workers=[],events={},replies=new Map();
 const window={
  genieInstall:{shouldShow:()=>gate},
  addEventListener(type,fn){events[type]=fn},
  waReply(id,data){assert(!replies.has(id));replies.set(id,JSON.parse(data))}
 };
 const document={hidden:false,focused:true,hasFocus:()=>document.focused,
  addEventListener(type,fn){events[type]=fn}};
 class Worker{
  constructor(url,options){
   assert.equal(url,'/iphone/wa/worker.js');
   assert.equal(options.type,'module');
   workers.push(this);this.calls=[]
  }
  postMessage({id,request}){
   assert(!this.closed&&Number.isSafeInteger(id));
   const item=JSON.parse(request);
   const index=this.calls.push({id,...item})-1;
   if(this.respond)queueMicrotask(()=>this.answer(index,this.respond(item)))
  }
  answer(index,result){
   const id=this.calls[index].id;
   this.onmessage({data:{id,response:JSON.stringify(result)}})
  }
  terminate(){this.closed=true}
 }
 vm.runInNewContext(source,{window,document,Worker,setTimeout,clearTimeout,...timers,atob,Uint8Array,ReadableStream,Response,
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 const host=window.GenieWhatsApp,bind=host?.takeTapBinder();
 let serial=0;
 async function send(request){
  const id=++serial;
  await host.request(id,JSON.stringify(request));
  assert(replies.has(id));
  return replies.get(id)
 }
 function tap(request,options={}){
  let capture;
  const control={isConnected:true,closest:()=>null,addEventListener(type,fn){capture=fn}};
  bind(control,()=>request);
  capture({isTrusted:true,eventPhase:2,...options})
 }
 async function link(){
  const job=send({op:'pairQR'}),worker=workers.at(-1);
  worker.answer(0,{linked:true,phase:'online'});
  await job;return worker
 }
 return {window,document,events,storage,workers,host,send,tap,link}
}
test('the install screen, welcome, manual number and unlinked state do not boot the worker',async()=>{
 assert.equal(setup(new Map(),true).host,undefined);
 const {host,workers,send}=setup();
 assert.equal(host.desktop,true);
 assert.equal(host.takeTapBinder,undefined);
 assert.equal(host.hasSession(),false);
 assert.deepEqual(await send({op:'number'}),{phone:''});
 assert.equal((await send({op:'state'})).phase,'idle');
 assert.equal((await send({op:'dial',jid:'example'})).error,'unsupported');
 assert.equal((await send({op:'noteBytes'})).error,'unsupported');
 assert.equal(workers.length,0)
});
test('cancel races long poll safely, resolving it and discarding stale worker replies',async()=>{
 const {workers,host,send,storage}=setup();
 const first=send({op:'pair',phone:'+15555550100'}),worker=workers[0];
 worker.answer(0,{phase:'pairing'});
 assert.equal((await first).phase,'pairing');
 const watch=send({op:'watchPair',phase:'pairing'}),cancel=send({op:'cancel'});
 assert.deepEqual(worker.calls.map(x=>x.op),['pair','watchPair','cancel']);
 worker.answer(2,{phase:'idle'});
 assert.equal((await cancel).phase,'idle');
 assert.equal((await watch).error,'cancelled');
 assert(worker.closed);
 worker.answer(1,{linked:true,phase:'online'});
 assert(!host.hasSession());assert.equal(storage.size,0)
});
test('a cached page keeps the pending phone handoff and never resends a request',async()=>{
 const {workers,send,events}=setup();
 const start=send({op:'pair',phone:'+12025550123'}),worker=workers[0];
 worker.answer(0,{phase:'pairing'});
 await start;
 const watch=send({op:'watchPair',phase:'pairing'});
 events.pagehide({persisted:true});
 assert(!worker.closed);
 events.pageshow({persisted:true});
 worker.answer(1,{phase:'online',linked:true});
 assert((await watch).linked);
 assert.equal(workers.length,1);
 assert.deepEqual(worker.calls.map(x=>x.op),['pair','watchPair']);
 events.pagehide({persisted:false});
 assert(worker.closed)
});
test('store only the resume bit, restore on demand and unlink only on confirmation',async()=>{
 const {storage,link,events}=setup(),worker=await link();
 assert.deepEqual([...storage.values()],['1']);
 events.pagehide();assert(worker.closed);
 const app=setup(storage);
 assert(app.host.hasSession());assert.equal(app.workers.length,0);
 const job=app.send({op:'state'}),next=app.workers[0];
 next.answer(0,{linked:true,phase:'offline'});
 assert((await job).linked);
 assert.equal((await app.send({op:'logout'})).error,'cancelled');
 assert(app.host.hasSession());
 app.window.genieConsent=()=>true;
 next.respond=()=>({phase:'idle'});
 assert.equal((await app.send({op:'logout'})).phase,'idle');
 assert(next.closed);assert(!app.host.hasSession())
});
test('busy startup releases its lock, crash settles all callers and a retry never replays requests',async()=>{
 const {workers,host,send,link,events}=setup();
 const job=send({op:'pairQR'});
 workers[0].answer(0,{error:'busy'});
 assert.equal((await job).error,'busy');
 assert(workers[0].closed);assert(!host.hasSession());
 const worker=await link();
 const a=send({op:'list'}),b=send({op:'state'});
 worker.onerror();
 assert.equal((await a).error,'connection');assert.equal((await b).error,'connection');
 assert(host.hasSession());
 events.online();
 const retry=send({op:'state'});
 assert.deepEqual(workers[2].calls.map(x=>x.op),['state']);
 workers[2].answer(0,{linked:false,phase:'idle'});
 await retry;assert(!host.hasSession())
});
function suspendable(){
 const timers=new Set();
 const app=setup(new Map(),false,{
  setTimeout(fn,ms){const task={fn,ms};timers.add(task);return task},
  clearTimeout(task){timers.delete(task)}
 });
 let refreshed=0,woken=0;
 app.window.geniePush={wa:{refresh(){refreshed++}}};
 app.window.waChat={live:true,activity:{wake(){woken++}}};
 return {...app,
  count:()=>({refreshed,woken}),
  hide(){app.document.hidden=true;app.events.visibilitychange()},
  show(){app.document.hidden=false;app.events.visibilitychange()},
  tick(ms){
   let fired=0;
   for(const task of [...timers])if(task.ms===ms&&timers.delete(task)){task.fn();fired++}
   return fired
  }
 }
}
test('resume retires an unresponsive linked worker and publishes fresh revisions without replaying reads',async()=>{
 const app=suspendable();
 const {send,workers,host,events}=app,worker=await app.link();
 const state={phase:'online',linked:true,rev:5,avatarRev:0,privacyRev:1,contactRev:3,statusRev:0};
 const first=send({op:'state'});worker.answer(1,state);
 assert.deepEqual(await first,state);
 const suspended=send({op:'state'});
 app.hide();
 assert.equal((await suspended).error,'cancelled');
 app.show();events.pageshow({persisted:true});
 assert.equal(app.count().refreshed,1);
 const lost=send({op:'state'});
 assert.equal(app.tick(8000),1);
 assert.equal((await lost).error,'connection');
 assert(worker.closed);assert(host.hasSession());assert.equal(workers.length,1);
 worker.answer(2,{phase:'idle'});worker.answer(3,{phase:'idle'});
 const read=send({op:'state'}),restored=workers[1];
 assert.deepEqual(restored.calls.map(c=>c.op),['state']);
 restored.answer(0,state);
 const result=await read;
 for(const key of ['rev','avatarRev','privacyRev','contactRev','statusRev'])
  assert(result[key]>state[key]+1,key);
 restored.respond=r=>r.op==='statusUpdates'?{revision:0}:state;
 assert.deepEqual(await send({op:'state'}),result);
 assert.equal((await send({op:'statusUpdates'})).revision,result.statusRev);
 assert(app.count().woken>=1)
});
test('resume and updates protect pending sends and uploads, allow polling and never replay a mutation',async()=>{
 const app=suspendable(),worker=await app.link();
 const {send,host,tap,events}=app;
 const request={op:'send',jid:'synthetic',text:'single delivery'};
 tap(request);
 const delivery=send(request);
 assert.equal(host.readyToUpdate(),false);
 app.hide();app.show();events.online();
 const poll=send({op:'state'});
 assert.equal(app.tick(8000),1);assert(!worker.closed);
 worker.answer(1,{id:'sent'});assert.equal((await delivery).id,'sent');
 assert.equal(host.readyToUpdate(),true);
 worker.answer(2,{linked:true,phase:'online'});await poll;
 assert.deepEqual(worker.calls.map(c=>c.op),['pairQR','send','state']);
 const transfer='e'.repeat(36),begin={op:'beginUpload',kind:'upload',jid:'synthetic'};
 tap(begin);await send({...begin,transfer});
 assert.equal(host.readyToUpdate(),false);
 worker.respond=()=>({});
 await send({op:'uploadCancel',transfer});assert.equal(host.readyToUpdate(),true);
 const save=send({op:'saveDraft',jid:'synthetic',text:'draft'});
 assert.equal(host.readyToUpdate(),false);await save;
 assert.equal(host.readyToUpdate(),true)
});
test('unrelated replies do not strand a resumed timeline or kill a responding worker',async()=>{
 const app=suspendable(),worker=await app.link();
 const room={op:'thread',jid:'synthetic'};
 const stale=app.send(room);
 app.hide();app.show();app.events.pageshow({persisted:true});
 const avatar=app.send({op:'avatar',jid:'synthetic'});
 worker.answer(2,{});await avatar;
 assert.equal(app.tick(8000),1);
 assert.equal((await stale).error,'timeout');
 assert(!worker.closed);
 const fresh=app.send(room);
 worker.answer(1,{messages:[{id:'obsolete'}]});
 worker.answer(3,{messages:[{id:'fresh'}]});
 assert.deepEqual((await fresh).messages,[{id:'fresh'}]);
 assert.equal(app.tick(8000),0);
 assert.equal(app.tick(85000),0)
});
test('suspending again disarms wake checks and keeps pending inbox reads safe',async()=>{
 const app=suspendable(),worker=await app.link();
 app.hide();app.show();
 const list=app.send({op:'list'});
 app.hide();assert.equal(app.tick(8000),0);
 app.show();
 const poll=app.send({op:'state'});
 worker.answer(2,{linked:true,phase:'online'});
 await poll;
 assert.equal(app.tick(8000),1);
 assert.equal((await list).error,'timeout');
 assert(!worker.closed);
 assert.equal(app.tick(85000),0)
});
test('a state timeout cannot terminate an authorized upload midway or replay it',async()=>{
 const app=suspendable(),worker=await app.link();
 const begin={op:'beginUpload',kind:'upload',jid:'synthetic'},transfer='a'.repeat(36);
 app.tap(begin);
 assert.deepEqual(await app.send({...begin,transfer}),{});
 const upload=app.send({op:'upload',transfer,jid:begin.jid});
 app.hide();app.show();
 const poll=app.send({op:'state'});
 assert.equal(app.tick(8000),1);assert(!worker.closed);
 assert.equal(app.tick(85000),1);
 assert.equal(app.tick(8000),0);
 assert.equal((await poll).error,'timeout');
 assert(!worker.closed);
 assert.equal(app.host.readyToUpdate(),false);
 worker.answer(1,{id:'delivered'});
 assert.equal((await upload).id,'delivered');
 assert.equal(app.host.readyToUpdate(),true);
 assert.deepEqual(worker.calls.map(c=>c.op),['pairQR','upload','state']);
 assert.equal(app.tick(900000),0)
});
test('a manual restore after a startup failure is immediate and revocation clears the resume bit',async()=>{
 const storage=new Map(),app=setup(storage);
 const old=await app.link();app.events.pagehide();assert(old.closed);
 const {send,host,workers}=setup(storage);
 const failed=send({op:'state'});workers[0].answer(0,{error:'busy'});
 assert.equal((await failed).error,'busy');
 const retry=send({op:'state'});workers[1].answer(0,{linked:true,phase:'online'});await retry;
 assert(host.hasSession());
 const revoke=send({op:'state'});workers[1].answer(1,{linked:false,phase:'revoked'});await revoke;
 assert(!host.hasSession());assert.equal(storage.size,0)
});
test('real desktop policy binds exact send, blocks replays and suppresses private typing',async()=>{
 const {link,tap,send,window}=setup(),worker=await link();
 worker.respond=()=>({id:'ok'});
 const message={op:'send',jid:'synthetic',text:'Hello'};
 const denied=async request=>assert.equal((await send(request)).error,'cancelled');
 await denied(message);
 tap(message,{isTrusted:false});await denied(message);
 tap(message);await denied({...message,text:'changed'});
 tap(message);await denied({...message,jid:'other'});
 tap(message);assert.equal((await send(message)).id,'ok');
 await denied(message);
 assert.equal((await send({op:'state',Op:'send'})).error,'invalid');
 window.geniePrivacy={incognito:()=>true};
 await denied({op:'typing',account:'synthetic',jid:'synthetic',phase:'composing'});
 assert.deepEqual(worker.calls.map(x=>x.op),['pairQR','send'])
});
test('media checks lease and exact lengths for every chunk, including the final partial block',async()=>{
 const {link,host}=setup(),worker=await link();
 const token='A'.repeat(26),size=131075,meta={status:'ready',size,mime:'audio/ogg'};
 worker.respond=r=>r.count?{data:Buffer.alloc(r.count,3).toString('base64')}:meta;
 const blob=await host.mediaBlob(token,size,()=>true);
 assert.equal(blob.size,size);assert.equal(blob.type,meta.mime);
 assert.deepEqual(worker.calls.slice(1).map(r=>[r.offset,r.count]),[[0,0],[0,131072],[131072,3]]);
 worker.respond=r=>r.count?{data:''}:meta;
 await assert.rejects(host.mediaBlob(token,size,()=>true),/Incomplete/);
 await assert.rejects(host.mediaBlob(token,size,()=>false),/Expired/);
 await assert.rejects(host.mediaBlob(token,size-1,()=>true),/Unavailable/)
});
test('installed app media never uses the native server or a remote transport',()=>{
 const raw=['playback','updates','documents'].map(name=>fs.readFileSync(__dirname+'/../src/chat/'+name+'.js','utf8')).join('\n');
 const app=client.media(raw);
 assert.doesNotMatch(source+app,/\/genie-(audio|document)\/|X-Genie-Session|new WebSocket\(/);
 assert.match(app,/URL\.revokeObjectURL\(clip\.objectURL\)/);
 assert.match(app,/URL\.revokeObjectURL\(el\.src\)/)
});

// After building the web edition, set GENIE_TEST_WA_UI=1 to exercise a
// trusted tap in the full renderer. GENIE_TEST_WEBKIT=1 selects WebKit.
if(process.env.GENIE_TEST_WA_UI==='1')test('installed app links, returns to chats after approval, restores and sends once via the guarded worker',async()=>{
 const {webkit,chromium}=require('playwright-core');
 const read=file=>fs.readFileSync(__dirname+'/../docs/iphone/'+file,'utf8');
 const browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:845},isMobile:true,hasTouch:true});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
  await p.route('**/*',r=>{
   if(r.request().url()==='https://test.invalid/iphone/app.html')return r.fulfill({contentType:'text/html',body:read('app.html')});
   if(r.request().url()==='https://test.invalid/iphone/app.css')return r.fulfill({contentType:'text/css',body:read('app.css')});
   return r.abort()
  });
  await p.routeWebSocket('**/*',socket=>socket.close());
  await p.addInitScript(()=>{
   const at=Date.now(),posts=[{id:'m1',at,kind:'text',text:'Synthetic message',mine:false}];
   window.sends=[];
   Object.defineProperty(navigator,'standalone',{value:true});
   Object.defineProperty(navigator,'clipboard',{value:{}});
   let waiting=false;
   window.pairs=0;
   window.Worker=class{
    postMessage({id,request}){
     const r=JSON.parse(request);
     let result={};
     if(r.op==='pair'){waiting=true;window.pairs++;result={phase:'pairing'}}
     if(r.op==='watchPair'&&waiting){
      if(r.phase==='code'){
       window.approve=()=>this.onmessage({data:{id,response:JSON.stringify({phase:'online',linked:true,account:'f'.repeat(64),rev:posts.length})}});
       return
      }
      result={phase:'code',code:'TEST-TEST'}
     }
     if(r.op==='state')result={phase:'online',linked:true,account:'f'.repeat(64),rev:posts.length};
     if(r.op==='list')result={chats:[{jid:'test@example',name:'Synthetic WA',at}]};
     if(r.op==='thread')result={messages:posts};
     if(r.op==='send'){
      window.sends.push([r.jid,r.text]);
      posts.unshift({id:'m2',kind:'text',at:at+1,text:r.text,mine:true});
      result={id:'m2',at:at+1,cached:true}
     }
     queueMicrotask(()=>this.onmessage({data:{id,response:JSON.stringify(result)}}))
    }
    terminate(){}
   }
  });
  await p.goto('https://test.invalid/iphone/app.html');
  await p.locator('.webWelcome .waAction').tap();
  await p.locator('.waNumber').fill('+1 202 555 0123');
  await p.locator('#waGate .waAction').tap();
  await p.locator('#waGate .waCode').waitFor();
  assert.equal(await p.evaluate(()=>window.waChat.live),false);
  await p.waitForFunction(()=>typeof window.approve==='function');
  await p.evaluate(()=>window.approve());
  await p.locator('.waLinked').waitFor();
  await p.waitForFunction(()=>window.waChat.live&&document.querySelector('#waGate').hidden);
  await p.getByText('Synthetic WA',{exact:true}).first().waitFor();
  assert.equal(await p.evaluate(()=>window.pairs),1);
  await p.reload();
  await p.waitForFunction(()=>window.waChat.live);
  assert.equal(await p.evaluate(()=>window.pairs),0);
  await p.getByText('Synthetic WA',{exact:true}).first().click();
  const history=p.locator('#history');
  await history.getByText('Synthetic message').first().waitFor();
  await p.locator('#draft').fill('Synthetic reply');
  await p.locator('#send').click();
  await p.waitForFunction(()=>window.sends.length);
  await history.getByText('Synthetic reply').first().waitFor();
  assert.deepEqual(await p.evaluate(()=>window.sends),[['test@example','Synthetic reply']]);
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
});
