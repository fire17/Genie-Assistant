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
 Notification.permission='granted';
 assert.equal(inbox.status(),'enabled','an existing OS grant needs no extra tap for a missing choice');
 await inbox.disable();
 assert.equal(inbox.status(),'off','an explicit off survives the OS grant');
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
 let shown=true,reads=0;
 context.window.genieMessagePreviews={allowed:async()=>shown,enabled:()=>shown};
 const detail=()=>{reads++;return {group:true,name:'Test group',sender:'נועה',kind:'photo',text:'*טיול*\n🙂'}};
 const preview=(id,fn=detail)=>inbox.notify('telegram','private-chat',id,()=>true,fn);
 await preview('rich');
 assert.equal(log.at(-1).title,'Test group');
 assert.equal(log.at(-1).options.body,'נועה: 📷 טיול 🙂');
 assert.equal(log.at(-1).options.dir,'auto');
 assert.equal(log.at(-1).options.data,undefined);
 await inbox.notify('direct','private-chat','direct-rich',()=>true,
  ()=>({group:false,name:'Direct friend',kind:'audio'}));
 assert.equal(log.at(-1).title,'Direct friend');
 assert.equal(log.at(-1).options.body,'🎙 הודעה קולית');
 await preview('invite',()=>({group:false,name:'Test',kind:'text',text:'GD1-'+'A'.repeat(64)}));
 assert(!log.at(-1).options.body.includes('GD1-'));
 hold=new Promise(r=>unlock=r);
 const pending=preview('about-to-hide');
 shown=false;unlock(registration);hold=null;
 await pending;await preview('hidden');
 assert.equal(reads,1,'do not read content after hiding or while hidden');
 assert(log.slice(-2).every(n=>n.title==='Genie'&&n.options.body.includes('טלגרם')));
 assert(!JSON.stringify([...data]).includes('Test group'));
 await inbox.disable();assert.equal(visible.size,0);
 await push('telegram','seven');assert.equal(visible.size,0);
 Notification.permission='denied';assert.equal(inbox.status(),'denied');
 console.log('Rich defaults, explicit opt-outs, redaction, stale events, per-chat replacement and revocation passed')
})().catch(e=>{console.error(e);process.exitCode=1})
