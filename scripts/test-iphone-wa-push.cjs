// Synthetic browser subscription. No requests to a push service or WhatsApp.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const load=file=>fs.readFileSync(__dirname+'/../src/iphone/'+file,'utf8');
const {webcrypto}=require('node:crypto');
(async()=>{
 const origin='https://genie.invalid';
 const prefs=new Map(),ops=[],submits=[],calls=[];
 let sub=null,confirmed=true,agentReads=0;
 const pair=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveKey']);
 const bytes=new Uint8Array(await webcrypto.subtle.exportKey('raw',pair.publicKey));
 const key=Buffer.from(bytes).toString('base64url');
 const wa={active:{scriptURL:origin+'/iphone/wa-push-sw.js',state:'activated'},scope:origin+'/iphone/wa-alerts/',
  async unregister(){calls.push('unregister');return true},
  pushManager:{
   async getSubscription(){return sub},
   async subscribe(opts){
    assert(opts.userVisibleOnly);
    assert.deepEqual([...opts.applicationServerKey],[...bytes]);
    calls.push('subscribe');
    return sub={options:opts,toJSON:()=>({endpoint:'synthetic-only'}),async unsubscribe(){sub=null;calls.push('unsubscribe');return true}}
   }
  }
 };
 let registered=false;
 const worker={
  async getRegistration(){return registered?wa:{scope:origin+'/',get pushManager(){agentReads++;return null}}},
  async register(path,options){
   assert.equal(path,'/iphone/wa-push-sw.js');assert.equal(options.scope,'/iphone/wa-alerts/');assert.equal(options.type,'module');
   registered=true;return wa
  }
 };
 const env={navigator:{serviceWorker:worker},location:{origin},isSecureContext:true,
  document:{querySelector:()=>null,getElementById:()=>null},Event,atob,Uint8Array,setTimeout,clearTimeout,
  localStorage:{getItem:k=>prefs.get(k),setItem:(k,v)=>prefs.set(k,v),removeItem:k=>prefs.delete(k)},
  window:{dispatchEvent(){},PushManager:class{}},
  Notification:{permission:'default',requestPermission:async()=>{calls.push('permission');return env.Notification.permission='granted'}}};
 env.window.Notification=env.Notification;
 vm.runInNewContext(load('wa-receipt.js')+'\n'+load('wa-push.js'),env);
 const service=env.window.genieWaPush;
 const post=async data=>{
  ops.push(data.op);
  if(data.op==='browserPushKey')return {key};
  assert.equal(data.key,key);assert.equal(data.value.endpoint,'synthetic-only');
  submits.push(data);return {ok:confirmed}
 };
 assert.equal(await service.status(),'offline');
 service.linked('fixture',post);
 assert.equal(await service.status(),'off');assert.deepEqual(ops,[]);
 await service.enable();
 assert.deepEqual(calls,['permission','subscribe']);
 assert.deepEqual(ops,['browserPushKey','browserPushRegister']);
 assert.equal(await service.status(),'enabled');
 const choice='genie.iphone.wa.background.v1',remote='genie.iphone.wa.remote.v1';
 assert.equal(prefs.get(choice),'1');assert.equal(prefs.get(remote),'fixture');assert.equal(prefs.size,2);
 service.offline();assert.equal(await service.status(),'enabled');
 // A rejected renewal cannot silently look registered. Keep the old
 // subscription available for explicit revocation, even after permission loss.
 confirmed=false;service.linked('fixture',post);
 await new Promise(r=>setImmediate(r));
 assert.equal(await service.status(),'unconfirmed');assert(sub);
 confirmed=true;await service.enable();
 assert.equal(await service.status(),'enabled');
 assert.equal(calls.filter(x=>x==='subscribe').length,1);
 env.Notification.permission='denied';assert.equal(await service.status(),'paused');
 env.Notification.permission='granted';
 service.offline();sub=null;assert.equal(await service.status(),'paused');
 service.linked('fixture',post);await new Promise(r=>setImmediate(r));
 assert.equal(await service.status(),'enabled');assert(sub);
 service.offline();
 await service.disable();
 assert.equal(await service.status(),'offline');assert.equal(sub,null);
 const before=ops.length;
 confirmed=false;service.linked('fixture',post);service.repair();
 await new Promise(r=>setImmediate(r));
 assert.equal(ops.length,before,'An explicit background opt-out survives reconnect');
 assert.equal(prefs.get(choice),'0');
 await assert.rejects(service.enable(),/unconfirmed/);assert.equal(sub,null);
 assert.equal(await service.status(),'unconfirmed');assert.equal(prefs.has(remote),false);
 confirmed=true;await service.enable();service.linked(null);await new Promise(r=>setImmediate(r));
 assert.equal(sub,null);assert.equal(prefs.has(remote),false);assert.equal(agentReads,0);
 assert.equal(calls.filter(x=>x==='permission').length,1);
 // With permission already granted, link and foreground events do not
 // need another tap. Verify coalescing, retry bounds and cancellation.
 const settle=()=>new Promise(r=>setImmediate(r));
 const timers=new Map();
 env.setTimeout=(fn,delay)=>{const id=Symbol();timers.set(id,{fn,delay});return id};
 env.clearTimeout=id=>timers.delete(id);
 prefs.clear();ops.length=0;
 prefs.set('genie.iphone.wa.alerts.v1','0');
 service.linked('fixture',post);await settle();
 assert.equal(ops.length,0,'Respect disabled local alerts when no remote choice exists');
 service.offline();prefs.clear();
 env.Notification.permission='denied';
 service.linked('fixture',post);await settle();
 assert.equal(ops.length,0);assert.equal(await service.status(),'denied');
 env.Notification.permission='granted';
 confirmed=false;
 service.repair();service.repair();service.repair();await settle();
 assert.equal(ops.length,2);assert.equal(sub,null);
 for(const delay of [5000,30000,120000]){
  assert.equal(timers.size,1);
  const [{fn,delay:actual}]=timers.values();assert.equal(actual,delay);
  timers.clear();fn();await settle()
 }
 assert.equal(timers.size,0);assert.equal(ops.length,8);
 confirmed=true;
 service.repair();await settle();assert.equal(await service.status(),'enabled');
 service.repair();await settle();assert.equal(ops.length,10,'Skip repeated registration while healthy');
 service.offline();confirmed=false;service.linked('fixture',post);await settle();
 assert.equal(timers.size,1);service.offline();assert.equal(timers.size,0);
 await service.disable();confirmed=true;
 service.linked('fixture',post);await settle();assert.equal(sub,null);
 const start=ops.length;
 const pendingClick=service.enable();
 await service.disable();
 await assert.rejects(pendingClick,/changed/);
 assert.equal(ops.length,start);assert.equal(prefs.get(choice),'0');
 assert.equal(calls.filter(x=>x==='permission').length,1);
 const events={},shown=[],open=[];
 const self={addEventListener:(name,fn)=>events[name]=fn,location:{origin},navigator:{language:'he'},
   registration:{showNotification:async(title,opts)=>shown.push([title,opts])},
   clients:{matchAll:async()=>[],openWindow:async url=>open.push(url)}};
 const receipts=[];
 vm.runInNewContext(load('wa-push-sw.js'),{self,setTimeout,clearTimeout,genieWaReceipt:async op=>receipts.push(op)});
 let pending;
 const event={waitUntil:task=>pending=task,notification:{close(){}},data:{json:()=>({text:'PRIVATE',url:'https://attacker.invalid'})}};
 events.push(event);await pending;
 assert.equal(shown.length,1);assert(!JSON.stringify(shown).includes('PRIVATE'));
 events.notificationclick(event);await pending;
 assert.deepEqual(open,['/']);assert.deepEqual(receipts,[]);
 event.isTrusted=true;
 self.clients.matchAll=async()=>[{url:origin+'/',visibilityState:'visible'}];
 events.push(event);await pending;assert.deepEqual(receipts,[]);
 self.clients.matchAll=async()=>[{url:origin+'/',visibilityState:'hidden'}];
 events.push(event);await pending;assert.deepEqual(receipts,['received']);
 self.registration.showNotification=async()=>{throw Error('no display')};
 events.push(event);await assert.rejects(pending,/no display/);assert.equal(receipts.length,1);
 console.log('Direct WA subscription approval, isolation, cancellation, refusal and private push passed')
})().catch(e=>{console.error(e);process.exitCode=1});
