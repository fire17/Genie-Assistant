const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const load=vm.runInNewContext(fs.readFileSync('macos/Genie/telegram.js','utf8')+';genieTelegram',{AbortController});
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
 console.log('Telegram adapter passed');
})().catch(e=>{console.error(e);process.exitCode=1});
