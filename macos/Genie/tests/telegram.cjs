const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const document={hidden:true,createElement:()=>({toDataURL:()=> 'data:image/png;base64,UVJV'})};
const load=vm.runInNewContext(fs.readFileSync('macos/Genie/telegram.js','utf8')+';genieTelegram',{AbortController,document});
(async()=>{
 const sent=[];
 let imported=false,closed=0;
 const sdk={
  async create(){return {
   async importSession(s){assert.equal(s,'unit');imported=true},
   async getMe(){return {id:1,raw:{}}},
   async notifyLoggedIn(){},async exportSession(){return 'unit'},
   async signInQr(){throw {text:'SESSION_PASSWORD_NEEDED'}},
   async checkPassword({password}){if(password!=='unit')throw {text:'PASSWORD_HASH_INVALID'};return {id:1}},
   async logOut(){},async destroy(){closed++}
  }},
  feed(c,id,valid){
   return async (op,q)=>{
    assert.equal(id,'1');assert.ok(valid());
    if(op==='list')return {chats:[{jid:'tg.1.2',address:'#2',name:'בדיקה',canSend:true,at:123}]};
    if(op==='thread')return {messages:[{id:'1',at:321,text:'message'}]};
    if(op==='send'){sent.push(q);return {id:'3',sent:true}}
   }
  }
 };
 const start=load(sdk);
 const run=async(op,q)=>JSON.parse(await start(op,q));
 const config={apiId:1,apiHash:'0'.repeat(32)};
 await run('open',config);await new Promise(setImmediate);
 assert.equal((await run('status')).state,'password');
 assert.equal((await run('password',{password:'wrong'})).state,'password');
 assert.equal((await run('password',{password:'unit'})).state,'ready');
 const saved=JSON.parse((await run('status')).session);
 await run('stored');assert.equal((await run('status')).session,null);
 assert.equal((await run('list')).chats[0].name,'בדיקה');
 const q={jid:'tg.1.2',text:'synthetic'};
 assert.equal((await run('thread',q)).messages.length,1);
 assert.ok((await run('send',q)).error);
 assert.ok((await run('send',{...q,jid:'unknown',confirmed:true})).error);
 assert.equal(sent.length,0);
 assert.equal((await run('send',{...q,confirmed:true})).id,'3');
 assert.equal(sent.length,1);assert.equal(sent[0].address,'#2');
 await run('close');await run('open',saved);await new Promise(setImmediate);
 assert.ok(imported);assert.equal((await run('status')).state,'ready');
 assert.ok((await run('thread',q)).error);
 await run('logout');assert.equal(closed,2);
 await run('open',{...saved,account:2});await new Promise(setImmediate);
 assert.equal((await run('status')).state,'error');
 await run('close');
 for(const invalid of [{apiId:2147483648},{session:'unit'},{session:'',account:1},{session:'unit',account:-1}]){
  assert.ok((await run('open',{...config,...invalid})).error);
 }
 const {feed}=await import('../../../docs/iphone/telegram.js');
 globalThis.document=document;
 const peer={type:'user',id:2,inputPeer:{userId:2},displayName:'Test account'};
 const message={id:7,text:'hello',date:new Date(1)};
 const dialog={peer,lastMessage:message,unreadCount:1};
 let resolveLogin,update,scanned,drawn=0,seen=0,posted=0;
 const adapter=load({
  feed,
  draw(canvas,url){assert.ok(url.startsWith('tg://login?token='));drawn++},
  async create(){
   return {
    signInQr({onUrlUpdated,onQrScanned}){
     update=onUrlUpdated;scanned=onQrScanned;
     update('tg://login?token=synthetic',new Date(Date.now()+30000));
     return new Promise(resolve=>{resolveLogin=resolve})
    },
    async exportSession(){return 'unit'},
    async *iterDialogs(){yield dialog},
    async getPeerDialogs(){return [dialog]},
    async getHistory(input,args){assert.equal(args.offset.date,0);return [message]},
    async sendText(input,text){posted++;assert.equal(text,'synthetic');return {id:44}},
    async readHistory(){seen++},async destroy(){}
   }
  }
 });
 const call=async(op,args)=>JSON.parse(await adapter(op,args));
 const next=()=>new Promise(setImmediate);
 await call('open',config);await next();
 assert.equal((await call('status')).state,'qr');
 update('tg://login?token=expired_1',new Date(Date.now()-5));
 assert.equal((await call('status')).qr,null);
 update('tg://login?token=renewed_1',new Date(Date.now()+30000));
 assert.equal((await call('status')).qr,'UVJV');
 assert.equal(drawn,3);
 scanned();assert.equal((await call('status')).qr,null);
 resolveLogin({id:1});await next();
 const ok=await call('status');
 assert.equal(ok.state,'ready');
 assert.deepEqual(Object.keys(JSON.parse(ok.session)).sort(),['account','apiHash','apiId','session']);
 await call('stored');
 assert.equal((await call('list')).chats[0].jid,q.jid);
 assert.equal((await call('thread',q)).messages[0].text,'hello');
 assert.equal(seen,0);
 assert.ok((await call('send',{...q,confirmed:true})).error);
 document.hidden=false;
 assert.ok((await call('send',q)).error);
 assert.equal(posted,0);
 assert.equal((await call('send',{...q,confirmed:true})).id,'44');
 assert.equal(posted,1);
 await call('close');
 await call('open',config);await next();
 const old=resolveLogin;
 await call('close');
 await call('open',config);await next();
 old({id:3});await next();
 assert.equal((await call('status')).state,'qr');
 await call('close');
 delete globalThis.document;
 console.log('Telegram QR renewal, two-step, restore, live feed visibility, direct reads and explicit send passed');
})().catch(e=>{console.error(e);process.exitCode=1});
