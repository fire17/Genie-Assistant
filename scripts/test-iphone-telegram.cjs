// Offline integration of the shipped browser WASM, UI, encrypted storage
// and feed. Only the Telegram network client is replaced by a fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webkit,chromium}=require('playwright-core');
const docs=path.resolve(__dirname,'../docs'),root='https://test.invalid/';
const read=name=>fs.readFileSync(path.join(docs,name),'utf8');
const app=read('index.html'),bundle=read('iphone/telegram.js');
assert(app.includes('browserTelegramVault')&&app.includes(read('../src/iphone/telegram/vault.js')),'Rebuild the web app first');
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
  const event={add(){}},me={id:41,raw:{}},message={date:new Date(),id:42,isOutgoing:false,text:'Fixture message'};
  const dialog={raw:{},unreadCount:1,peer:{type:'user',id:43,displayName:'Example',inputPeer:{userId:43}},lastMessage:message};
  window.fixture=()=>({
   onEditMessage:event,onDeleteMessage:event,onNewMessage:event,onError:event,onHistoryRead:event,onRawUpdate:event,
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
   async getHistory(peer,{offset}){if(offset.date!==0)throw Error();return [message]},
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
 // The alternate composer must retain an exact trusted action, without
 // entering the thread or triggering a read or a draft.
 await p.evaluate(()=>{inboxSources.setDefault('telegram',true);inboxSources.select('main')});
 await p.locator('#superListKey').tap();await p.locator('.superCard[data-list=unread]').tap();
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
 await p.evaluate(()=>{if(!geniePrivacy.incognito())geniePrivacy.controls()[0].click()});
 assert(await p.evaluate(()=>geniePrivacy.incognito()));
 await row.tap();await p.locator('#history [data-feed=telegram] .caption').first().waitFor();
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
 await p.reload();await p.waitForFunction(()=>window.genieProviders?.telegram?.direct);
 assert(!await p.evaluate(()=>genieProviders.telegram.paired()));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await ctx.close()
}
(async()=>{
 const browser=process.env.GENIE_TEST_WEBKIT?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await test(browser);console.log('Telegram PWA WASM, QR, two-step login, storage, exclusivity, inbox, incognito, send and logout passed')}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
