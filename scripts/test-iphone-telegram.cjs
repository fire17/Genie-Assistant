// Offline integration of the shipped browser WASM, UI, encrypted storage
// and feed. Only the Telegram network client is replaced by a fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webkit,chromium}=require('playwright-core');
const docs=path.resolve(__dirname,'../docs'),root='https://test.invalid/';
const read=name=>fs.readFileSync(path.join(docs,name),'utf8');
const app=read('index.html'),bundle=read('iphone/telegram.js');
assert(app.includes('browserTelegramVault')&&app.includes(read('../src/iphone/telegram/vault.js')),'Rebuild the web app first');
assert(app.includes(read('../src/iphone/telegram/alerts.js')),'Rebuild the Telegram alert adapter first');
assert(bundle.includes('@mtcute/web')&&bundle.includes('@mtcute/wasm'));
for(const base of ['','iphone/'])assert(read(base+'sw.js').includes('"'+(base?'':'iphone/')+'telegram.js"'));
async function test(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
  locale:'en-US',serviceWorkers:'block',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'});
 const errors=[],external=[];
 let loads=0;
 await ctx.routeWebSocket('**/*',s=>{external.push('socket');s.close()});
 await ctx.route('**/*',r=>{
  const url=r.request().url();
  if(!url.startsWith(root)){external.push('http');return r.abort()}
  if(url===root)return r.fulfill({contentType:'text/html',body:app});
  if(url===root+'iphone/app.css')return r.fulfill({contentType:'text/css',body:read('iphone/app.css')});
  if(url===root+'iphone/actual.js')return r.fulfill({contentType:'text/javascript',body:bundle});
  if(url===root+'iphone/telegram.js'){
   loads++;
   return r.fulfill({contentType:'text/javascript',body:
    "export {app,feed,draw,feedCapabilities} from './actual.js';export const create=()=>window.fixture()"})
  }
  return r.abort()
 });
 await ctx.addInitScript(()=>{
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1');
  if(sessionStorage.getItem('legacy-fixture'))window.genieProviders={telegram:{
   open(){window.legacyOpened=true},paired:()=>true,request:async()=>({enabled:false})
  }};
  window.sent=[];window.restored=false;window.reads=[];window.writes=[];
  const me={id:41,raw:{}},message={date:new Date(),id:42,isOutgoing:false,text:'Fixture message'};
  const dialog={raw:{},isMuted:false,lastReadIngoing:41,unreadCount:1,peer:{type:'user',id:43,displayName:'Example',inputPeer:{userId:43}},lastMessage:message};
  const hooks={},event=key=>({add(fn){(hooks[key]??=[]).push(fn)}});
  window.tg={
   dialog,alerts:[],clears:[],enabled:false,lookups:0,
   emit(key,value){for(const action of hooks[key]||[])action(value)},
   incoming(id,fields={}){this.emit('new',{id,date:new Date(),chat:dialog.peer,isOutgoing:false,isSilent:false,...fields})},
   settings(notifySettings){this.emit('raw',{update:{_:'updateNotifySettings',peer:{_:'notifyPeer',peer:{userId:43}},notifySettings}})},
   install(){
    window.geniePush.inbox={status:()=>this.enabled?'enabled':'off',
     notify:(...args)=>this.alerts.push(args),clear:(...args)=>this.clears.push(args)}
   }
  };
  window.fixture=()=>({
   onEditMessage:event('edit'),onDeleteMessage:event('delete'),onNewMessage:event('new'),onError:event('error'),
   onHistoryRead:event('read'),onRawUpdate:event('raw'),
   async call(q){
    tg.lookups++;
    if(q._!=='account.getNotifySettings'||q.peer?._!=='inputNotifyUsers')throw Error();
    if(tg.defer)await new Promise(resolve=>{tg.resume=resolve});
    return {_:'peerNotifySettings',muteUntil:0}
   },
   async destroy(){},async logOut(){window.loggedOut=true},
   async exportSession(){return 'fixture-session'},async importSession(x){if(x!=='fixture-session')throw Error()},
   async getMe(){return me},async notifyLoggedIn(){window.restored=true},
   async sendCode(){return {type:'app',phoneCodeHash:'fixture'}},
   async signIn(){throw {text:'SESSION_PASSWORD_NEEDED'}},async checkPassword(){return me},
   async signInQr({onUrlUpdated,abortSignal}){
    onUrlUpdated('synthetic');
    return new Promise((resolve,reject)=>abortSignal.addEventListener('abort',()=>reject(Error())))
   },
   async *iterDialogs(){yield dialog},async getPeerDialogs(){return [dialog]},
   async getHistory(peer,{offset}){
    if(offset.date!==0)throw Error();
    if(sessionStorage.getItem('holdHistory'))await new Promise(resolve=>window.releaseHistory=resolve);
    return [message]
   },
   async sendText(peer,text){window.sent.push([peer.userId,text]);return {id:44}},
   async readHistory(){window.reads.push(true)},async saveDraft(){window.writes.push(true)}
  })
 });
 const page=async()=>{
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.name));
  await p.goto(root);await p.waitForFunction(()=>window.genieProviders?.telegram?.direct);
  return p
 };
 const p=await page();
 assert.equal(loads,0,'No Telegram module until explicitly selected');
 assert(await p.evaluate(async()=>{
  const lib=await import('/iphone/actual.js');
  if(lib.app!==null)return false;
  const client=await lib.create({apiId:1,apiHash:'0'.repeat(32)});
  await client.destroy();
  return true
 }),'Real Telegram WASM must initialize offline without app secrets');
 async function open(){
  await p.evaluate(()=>chatFeeds.sources());
  await p.locator('.feedItem[data-provider=telegram]').tap()
 }
 const panel=p.locator('.tgPanel'),inputs=panel.locator('input'),primary=()=>panel.locator('.friendPrimary').tap();
 // An existing computer link remains manageable without hiding local setup.
 await p.evaluate(()=>sessionStorage.setItem('legacy-fixture','1'));
 await p.reload();await open();
 await inputs.first().waitFor();
 await panel.getByRole('button',{name:'Manage computer connection'}).tap();
 assert(await p.evaluate(()=>legacyOpened));
 await p.evaluate(()=>sessionStorage.removeItem('legacy-fixture'));
 await p.reload();await open();
 await inputs.first().fill('1');await inputs.last().fill('0'.repeat(32));await primary();
 await panel.locator('.friendQuiet').first().tap();
 await panel.locator('canvas').waitFor();
 assert(await panel.locator('canvas').evaluate(c=>c.width>100));
 await panel.locator('.friendQuiet').tap();
 await inputs.fill('+12025550123');await primary();await inputs.fill('12345');await primary();
 await inputs.fill('fixture-password');await primary();await panel.waitFor({state:'detached'});
 const row=p.locator('#chatRows .contact').filter({hasText:'Fixture message'});
 const selectTelegram=()=>p.locator('#inbox [data-inbox-source=telegram]').tap();
 await selectTelegram();await row.waitFor();
 assert(await p.evaluate(async()=>{
  const record=await new Promise((resolve,reject)=>{
   const db=indexedDB.open('genie-iphone-telegram-v1');
   db.onsuccess=()=>{
    const q=db.result.transaction('vault').objectStore('vault').get('current');
    q.onsuccess=()=>{db.result.close();resolve(q.result)};q.onerror=()=>reject(q.error)
   };db.onerror=()=>reject(db.error)
  });
  return record.key.extractable===false&&record.cipher instanceof ArrayBuffer&&
   !/fixture-session|fixture-password|12025550123|"12345"/.test(JSON.stringify([record,localStorage,sessionStorage]))
 }),'Only an encrypted session is persisted');
 const other=await page();
 assert(!(await other.evaluate(async()=>!!(await genieProviders.telegram.request('state')).enabled)),'A second tab cannot use an active session');
 await other.close();
 await p.reload();await selectTelegram();await row.waitFor();
 assert(await p.evaluate(()=>restored));
 // Restore the last normal view after restart while Telegram is still
 // answering. A cached page alone must never acknowledge a message.
 await row.tap();await p.locator('#history .caption').first().waitFor();
 const checkHistory=empty=>p.waitForFunction(async empty=>{
  const db=await new Promise(resolve=>{
   const open=indexedDB.open('genie-recent-telegram-v1');open.onsuccess=()=>resolve(open.result)
  });
  try{
   const req=db.transaction('recent').objectStore('recent').getAll();
   const saved=await new Promise(resolve=>req.onsuccess=()=>resolve(req.result[0]));
   return empty?!saved:saved?.key.extractable===false&&saved.data instanceof ArrayBuffer&&!JSON.stringify(saved).includes('Fixture message')
  }finally{db.close()}
 },empty);
 await checkHistory(false);
 await p.evaluate(()=>sessionStorage.setItem('holdHistory','1'));
 await p.reload();await selectTelegram();await row.tap();
 await p.waitForFunction(()=>!!window.releaseHistory);
 await p.locator('#history .caption').filter({hasText:'Fixture message'}).first().waitFor({timeout:1600});
 assert.equal(await p.locator('#history .tgLoading').count(),0);
 assert.deepEqual(await p.evaluate(()=>reads),[]);
 await p.evaluate(()=>{sessionStorage.removeItem('holdHistory');releaseHistory()});
 await p.locator('#leaveRoom').tap();
 await p.reload();await selectTelegram();await row.waitFor();
 // The alternate composer must retain an exact trusted action, without
 // entering the thread or triggering a read or a draft.
 await p.evaluate(()=>{inboxSources.setDefault('telegram',true);inboxSources.select('main')});
 await p.locator('#inboxMore').tap();await p.locator('#menu button').filter({hasText:'SuperLists'}).tap();
 await p.locator('.superCard[data-list=unread]').tap();
 await p.locator('.castStart').tap();
 await p.locator('.castPanel>label textarea').fill('Broadcast');
 await p.locator('.castAction').tap();
 await p.locator('.castAction').evaluate(b=>b.click());
 assert.deepEqual(await p.evaluate(()=>sent),[]);
 await p.locator('.castAction').tap();
 await p.locator('[data-result=sent]').waitFor();
 assert.deepEqual(await p.evaluate(()=>[sent,reads,writes]),[[[43,'Hi Example, Broadcast']],[],[]]);
 await p.evaluate(()=>{sent.length=0});
 await p.reload();await selectTelegram();await row.waitFor();
 // Only new inbound, non-silent events for a linked dialog can notify.
 // The driver receives IDs, a synchronous recheck and a local preview callback.
 await p.waitForFunction(()=>window.genieMessagePreviews.enabled());
 assert.deepEqual(await p.evaluate(()=>{
  tg.install();tg.incoming(43);tg.enabled=true;
  tg.emit('edit',{id:44,chat:tg.dialog.peer});tg.incoming(45,{isOutgoing:true});
  tg.incoming(46,{isSilent:true});tg.incoming(47,{date:new Date(Date.now()-120000)});
  tg.incoming(48,{chat:{id:999}});tg.incoming(49,{isService:true});
  tg.incoming(50,{editDate:new Date()});tg.incoming(41);
  tg.settings({muteUntil:2147483647});tg.incoming(51);tg.settings({muteUntil:0,showPreviews:true});
  tg.incoming(52,{text:'Fixture'});tg.incoming(52);
  const before=tg.alerts.map(([kind,key,id,check])=>[kind,key,id,check()]);
  const card=tg.alerts[0][4]();
  tg.emit('read',{chatId:43,isOutbox:true,maxReadId:52});
  const outgoingReceipt=tg.alerts[0][3]();
  tg.emit('read',{chatId:43,isOutbox:false,maxReadId:52});
  return [before,outgoingReceipt,tg.alerts[0][3](),tg.clears.at(-1),tg.lookups,card.name,card.text]
 }),[[['telegram','tg.41.43','52',true]],true,false,['telegram','tg.41.43'],0,'Example','Fixture']);
 // Re-check a remote mute that wins the race with inherited settings.
 await p.evaluate(async()=>{
  tg.defer=true;tg.settings({});tg.incoming(53);
  await Promise.resolve();tg.settings({muteUntil:2147483647});tg.resume();
 });
 assert.deepEqual(await p.evaluate(()=>tg.alerts.map(a=>a[2])),['52']);
 await p.evaluate(()=>{tg.settings({showPreviews:false});tg.incoming(54,{text:'Hidden'})});
 await p.waitForFunction(()=>tg.alerts.at(-1)?.[2]==='54');
 assert.equal(await p.evaluate(()=>tg.alerts.at(-1)[4]()),null);
 assert.deepEqual(await p.evaluate(()=>{
  tg.emit('raw',{update:{_:'updateFolderPeers',folderPeers:[{peer:{userId:43},folderId:1}]}});
  tg.incoming(55);
  return [tg.alerts.map(a=>a[2]),tg.alerts.at(-1)[3](),tg.lookups]
 }),[['52','54'],false,1]);
 await p.evaluate(async()=>{
  tg.dialog.isMuted=true;await chatFeeds.changed('telegram');tg.incoming(56);
  tg.dialog.isMuted=false;tg.dialog.isArchived=true;await chatFeeds.changed('telegram');tg.incoming(57);
  tg.dialog.isArchived=false;await chatFeeds.changed('telegram');
  tg.incoming(58,{text:'Spoiler',raw:{entities:[{_:'messageEntitySpoiler'}]}});
 });
 await row.waitFor();
 assert.equal(await p.evaluate(()=>tg.alerts.at(-1)[4]()),undefined,'No spoiler in a rich alert');
 assert.deepEqual(await p.evaluate(()=>tg.alerts.map(a=>a[2])),['52','54','58']);
 await p.evaluate(()=>{if(!geniePrivacy.incognito())geniePrivacy.controls()[0].click()});
 assert(await p.evaluate(()=>geniePrivacy.incognito()));
 assert.equal(await p.evaluate(()=>genieIphone.openAlert('telegram','tg.other.43')),false);
 assert.equal(await p.evaluate(()=>genieIphone.openAlert('telegram',tg.alerts.at(-1)[1])),true);
 await p.locator('#history [data-feed=telegram] .caption').first().waitFor();
 assert.deepEqual(await p.evaluate(()=>{
  tg.incoming(59);return [tg.alerts.at(-1)[3](),tg.alerts.length]
 }),[false,3],'An open visible room suppresses even a pending alert without a receipt');
 await p.locator('#draft').fill('Hello');
 await p.waitForTimeout(600);
 assert.deepEqual(await p.evaluate(()=>[reads,writes]),[[],[]]);
 assert.equal(await p.evaluate(async()=>(await genieProviders.telegram.request('send',{confirmed:true})).error),'scope');
 await p.locator('#send').tap();await p.waitForFunction(()=>sent.length);
 assert.deepEqual(await p.evaluate(()=>[sent,reads,writes]),[[[43,'Hello']],[],[]]);
 await p.locator('#draft').fill('Keyboard');await p.locator('#draft').press('Enter');
 await p.waitForFunction(()=>sent.length===2);
 assert.deepEqual(await p.evaluate(()=>sent),[[43,'Hello'],[43,'Keyboard']]);
 await open();await panel.getByRole('button',{name:'Disconnect Telegram'}).tap();
 await primary();await p.waitForFunction(()=>window.loggedOut&&!genieProviders.telegram.paired());
 await checkHistory(true);
 assert.deepEqual(await p.evaluate(()=>{
  tg.incoming(60);return [tg.alerts.length,tg.alerts.at(-1)[3](),tg.clears.at(-1)]
 }),[3,false,['telegram']],'Sign out dismisses every Telegram alert and invalidates callbacks');
 await p.reload();await p.waitForFunction(()=>window.genieProviders?.telegram?.direct);
 assert(!await p.evaluate(()=>genieProviders.telegram.paired()));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await ctx.close()
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await test(browser);console.log('Telegram PWA WASM, QR, two-step login, storage, exclusivity, inbox, live alerts, incognito, send and logout passed')}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
