// No live messages, notification permission prompt or device subscriptions.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
(async()=>{
 const data=new Map(),visible=new Map(),log=[],controller={},opened=[],listeners={};
 let hold;
 const registration={
  getNotifications:async()=>Array.from(visible.values()),
  async showNotification(title,options){
   log.push({title,options});
   visible.set(options.tag,{...options,close(){visible.delete(options.tag)}})
  }
 };
 const Notification={permission:'default',requestPermission:async()=>Notification.permission='granted'};
 const context={
  window:{Notification,dispatchEvent(){},genieIphone:{openAlert(...args){opened.push(args)}}},Notification,isSecureContext:true,crypto:webcrypto,Event,setTimeout,clearTimeout,
  navigator:{serviceWorker:{controller,addEventListener(type,fn){listeners[type]=fn},get ready(){return hold||Promise.resolve(registration)}}},
  document:{documentElement:{lang:'he'},addEventListener(type,fn){listeners[type]=fn}},
  localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}
 };
 vm.runInNewContext(fs.readFileSync(__dirname+'/../src/iphone/push.js','utf8'),context);
 const inbox=context.window.geniePush.inbox;
 const push=(kind,id,valid=()=>true)=>inbox.notify(kind,'private-chat',id,valid);
 assert.equal(inbox.status(),'off');
 await push('direct','one');assert(!log.length);
 await inbox.enable();assert.equal(inbox.status(),'enabled');
 await push('telegram','two',()=>false);assert(!log.length);
 await push('telegram','three');await push('telegram','three');
 assert.equal(log.length,1);
 await push('direct','four');await push('direct','five');
 assert.equal(log.length,3);assert.equal(visible.size,2);
 assert(log[0].options.body.includes('טלגרם'));
 for(const {options} of log){
  assert.match(options.tag,/^genie-local-[a-f0-9]{32}$/);
  assert.equal(options.data,undefined)
 }
 assert(!JSON.stringify([log,[...data]]).includes('private-chat'));
 await inbox.clear('telegram');assert.equal(visible.size,1);
 await inbox.clear('direct','private-chat');assert.equal(visible.size,0);
 let unlock;
 hold=new Promise(r=>unlock=r);
 const later=push('telegram','six');
 const clearing=inbox.clear('telegram');
 unlock(registration);hold=null;
 await Promise.all([later,clearing]);assert.equal(log.length,3);
 const tap=(tag,source=controller,isTrusted=true)=>listeners.message({source,isTrusted,data:{kind:'genie-local-open',tag}});
 tap(log[0].options.tag);assert.deepEqual(opened,[],'cannot follow a stale tag');
 await push('telegram','open');
 const tag=log.at(-1).options.tag;
 tap(tag,{});tap(tag,controller,false);assert.deepEqual(opened,[]);
 context.document.hidden=true;tap(tag);assert.deepEqual(opened,[]);
 context.document.hidden=false;listeners.visibilitychange();tap(tag);
 assert.deepEqual(opened,[['telegram','private-chat']],'only a live trusted click can open the room, once');
 visible.delete(tag);
 await inbox.test();assert.equal(visible.size,1);
 await inbox.disable();assert.equal(visible.size,0);
 await push('telegram','seven');assert.equal(visible.size,0);
 Notification.permission='denied';assert.equal(inbox.status(),'denied');
 console.log('Opt-in, redaction, stale events, per-chat replacement and revocation passed')
})().catch(e=>{console.error(e);process.exitCode=1})
