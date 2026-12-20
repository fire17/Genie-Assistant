// Offline browser integration. Real packaged client, WASM and QR renderer.
// Substitute a small scripted Telegram client before any network calls.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-telegram-'));
async function run(){
 const file=path.join(tmp,'real.js');
 execFileSync('bash',['android/telegram/build.sh',file],{env:{...process.env,GENIE_TELEGRAM_API_ID:'',GENIE_TELEGRAM_API_HASH:''}});
 const html=require('../src/chat/build.cjs')().replace('})();\n</script>',()=>fs.readFileSync('android/app/telegram.js','utf8')+'\n})();\n</script>');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:393,height:823},isMobile:true,hasTouch:true});
  p.setDefaultTimeout(5500);
  const errors=[],external=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('websocket',()=>external.push('ws'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.host!=='appassets.androidplatform.net'){external.push(u.host);return r.abort()}
   if(u.pathname==='/index.html')return r.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/real.js')return r.fulfill({contentType:'application/javascript',path:file});
   if(u.pathname==='/telegram.js')return r.fulfill({contentType:'application/javascript',body:
    "export {feed,draw,app} from '/real.js'; export const create=()=>window.client()"});
   return r.abort()
  });
  await p.addInitScript(()=>{
   window.GenieWhatsApp={request(id,json){
    const op=JSON.parse(json).op;
    queueMicrotask(()=>window.waReply(id,JSON.stringify(op==='state'?{linked:true,phase:'online',rev:1}:{chats:[]})))
   }};
   window.sent=0;window.destroyedClients=0;window.approved=true;
   window.GenieTelegram={
    protect(x){window.protectedPage=x},paired(){return !!window.saved},approveSend(){return window.approved},
    save(record){window.saved=record;return true},load(){return window.saved},clear(){delete window.saved;return true}
   };
   const me={id:41,raw:{}},lastMessage={date:new Date(),isOutgoing:false,text:'Synthetic message',id:1};
   const dialog={peer:{type:'user',id:42,username:'demo',displayName:'Example',inputPeer:{userId:42}},lastMessage};
   const event={add(){}};
   window.client=()=>({
    onEditMessage:event,onDeleteMessage:event,onNewMessage:event,onError:event,
    async destroy(){window.destroyedClients++},async exportSession(){return 'offline'},async importSession(){},async logOut(){},
    async getMe(){return window.mismatch?{id:99}:me},async notifyLoggedIn(){window.restored=true},
    async sendCode(){return {phoneCodeHash:'test',type:'app'}},
    async signIn({phoneCode}){throw {text:phoneCode==='1'?'PHONE_CODE_INVALID':'SESSION_PASSWORD_NEEDED'}},
    async checkPassword({password}){if(password==='wrong')throw {text:'PASSWORD_HASH_INVALID'};return me},
    async signInQr({onUrlUpdated,abortSignal}){
     onUrlUpdated('synthetic-qr');
     return new Promise((resolve,reject)=>{
      window.finishQr=()=>reject({text:'SESSION_PASSWORD_NEEDED'});
      abortSignal.addEventListener('abort',()=>reject(Error()))
     })
    },
    async *iterDialogs(){
     for(const fields of [{id:777000},{id:42777},{isBot:true},{isSelf:true},{isDeleted:true},{type:'group'}])
      yield {...dialog,peer:{...dialog.peer,...fields}};
     yield {...dialog,isArchived:true};yield dialog
    },
    async getPeerDialogs(){return window.moved?[]:[dialog]},
    async getHistory(peer,{limit,offset}){
     // mtcute serializes both offset fields even on the first page.
     if(peer.userId!==42||limit!==41||offset.date!==0)throw Error('Invalid history offset');
     if(offset.id===0)return Array.from({length:limit},(_,i)=>({...lastMessage,id:limit-i}));
     if(offset.id===2)return [lastMessage];
     throw Error('Invalid history page')
    },
    async sendText(peer,text,options){if(peer.userId===42&&text==='approved'&&options.disableWebPreview)window.sent++;return {id:99}}
   })
  });
  await p.goto('https://appassets.androidplatform.net/index.html');
  assert(await p.evaluate(async()=>{
   const lib=await import('/real.js'),client=await lib.create({apiId:1,apiHash:'0'.repeat(32)});
   await client.destroy();
   return !lib.app&&['getHistory','signIn','sendCode','signInQr','checkPassword','destroy','logOut'].every(k=>typeof client[k]==='function')
  }));
  await p.evaluate(()=>waChat.start());
  const panel=p.locator('.tgPanel'),primary=()=>panel.locator('.friendPrimary').tap(),input=panel.locator('input');
  async function open(){
   await p.evaluate(()=>chatFeeds.sources());
   await p.locator('.feedItem[data-provider=telegram]').tap();
   await panel.waitFor()
  }
  async function setup(){
   await open();await input.first().fill('1');await input.last().fill('0'.repeat(32));await primary();
   assert(await p.evaluate(()=>protectedPage));
   assert(!/Telethon|uv run/.test(await panel.textContent()))
  }
  await setup();
  await panel.locator('.friendQuiet').first().tap();
  await panel.locator('canvas').waitFor();
  assert(await panel.locator('canvas').evaluate(c=>c.width>100));
  await panel.locator('.friendQuiet').tap();
  assert.equal(await p.evaluate(()=>destroyedClients),1);
  await input.fill('+15550100001');await primary();
  for(const value of ['1','2','wrong','correct']){
   await input.fill(value);await primary();
   if(value==='1'||value==='wrong')await panel.locator('.tgErr').waitFor()
  }
  await panel.waitFor({state:'detached'});
  await p.locator('#chatRows .contact').filter({hasText:'Synthetic message'}).waitFor();
  assert.deepEqual(await p.evaluate(()=>[protectedPage,Object.keys(JSON.parse(saved)).sort()]),[false,['account','apiHash','apiId','session']]);
  assert(!await p.evaluate(()=>/offline|correct|Synthetic message|15550100001/.test(JSON.stringify([sessionStorage,localStorage]))));
  assert.deepEqual(await p.evaluate(async()=>{
   const {request}=genieProviders.telegram;
   const {chats}=await request('list');
   const q={jid:chats[0].jid,address:chats[0].address,text:'approved',confirmed:true};
   const r=await request('thread',q);
   const older=await request('thread',{...q,before:r.before});
   for(const delta of [{jid:'other'},{confirmed:false},{address:'other'}])await request('send',{...q,...delta});
   window.moved=true;await request('send',q);window.moved=false;
   window.approved=false;await request('send',q);window.approved=true;
   const before=sent;
   await request('send',q);
   return [chats.length,r.messages[0].text,r.messages.length,r.before,r.messages.at(-1).id,older.messages.map(m=>m.id),before,sent]
  }),[1,'Synthetic message',40,'2','41',['1'],0,1]);
  await p.locator('#chatRows .contact').filter({hasText:'Synthetic message'}).tap();
  await p.locator('#history [data-feed=telegram] .caption').first().waitFor();
  const posts=p.locator('#history [data-feed=telegram]');
  assert.equal(await posts.count(),40);
  await p.locator('#history .feedEarlier').tap();
  await p.waitForFunction(()=>document.querySelectorAll('#history [data-feed=telegram]').length===41);
  await p.locator('#leaveRoom').tap();
  await open();await panel.locator('.friendQuiet').tap();await primary();
  assert(!await p.evaluate(()=>GenieTelegram.paired()));
  await setup();await panel.locator('.friendQuiet').first().tap();
  await panel.locator('canvas').waitFor();await p.evaluate(()=>finishQr());
  await input.fill('correct');await primary();
  await panel.waitFor({state:'detached'});
  assert(await p.evaluate(()=>GenieTelegram.paired()));
  // Simulate the native vault surviving a process restart. A different
  // server-side account must never adopt the previous user's saved route.
  const saved=await p.evaluate(()=>window.saved);
  await p.reload();
  assert.deepEqual(await p.evaluate(async record=>{
   window.saved=record;
   const {request}=genieProviders.telegram;
   const state=await request('state');
   return [state.enabled,state.account,window.restored,(await request('list')).chats.length]
  },saved),[true,'41',true,1]);
  await p.reload();
  assert(await p.evaluate(async record=>{
   window.saved=record;window.mismatch=true;
   const state=await genieProviders.telegram.request('state');
   return !state.enabled&&!GenieTelegram.paired()&&!window.restored
  },saved));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('Telegram offline bundle, auth, QR, 2FA, private dialogs, destination checks, logout, restore and account mismatch passed')
 }finally{await browser.close()}
}
run().finally(()=>fs.rmSync(tmp,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1});
