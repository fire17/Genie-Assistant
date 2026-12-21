// Exercise Android, desktop, web and iPhone chat with simulated profiles and transport.
// No real accounts, external network, popup or system clipboard is used.
const fs=require('node:fs'),assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path');
const {chromium,webkit}=require('playwright-core'),{execFileSync}=require('node:child_process');
const desktop='https://desktop.invalid/?messages';
const android='https://appassets.androidplatform.net/index.html',web='https://test.invalid/',peers=new Map(),operations=[],errors=[],profiles=new Map();
let serial=0;
function setup({letter,native,rtl}){
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}});
 if(!native){
  Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.welcome.v1','1');
  localStorage.setItem('genie.iphone.locale',rtl?'he':'en');
  window.open=(url,target,flags)=>{window.openedGitHub=[url,target,flags]}
 }else window.GenieHost={openGitHubProfile:()=>{window.openedGitHub=true},chatReady(){},chatTask:()=>true,leaveChatTask(){},overlay:()=>false,selected:()=>false,
  paired:()=>false,overlayAllowed:()=>false,lineMode:()=>'off',homeAccess:()=>false,sharingHealth:()=>false,
  linkState:()=>'offline',linkHealth(){},shareHealth(){},send(){},listen(){},realtime(){},pinChat(){},story(){},storyEnabled:()=>false};
 // Exercise the real WebView-facing socket API over an isolated in-memory wire.
 const streams=new Map(),incoming=[];
 function channel(id,to){
  const buffer=[];let closed=false,wake;
  function push(bytes){if(bytes)buffer.push(...bytes);else closed=true;wake?.()}
  const io={push,remoteId:()=>to,
   async readExact(n){
    while(buffer.length<n){if(closed)throw Error('closed');await new Promise(resolve=>{wake=resolve})}
    return Uint8Array.from(buffer.splice(0,n))
   },
   write:bytes=>relay({to,id,bytes:[...bytes]}),
   close(){if(streams.delete(id)){push(null);relay({to,id}).catch(()=>{})}}
  };
  streams.set(id,io);return io
 }
 let answer;
 window.arrive=({from,id,start,bytes})=>{
  if(start){
   const io=channel(id,from);
   if(answer){answer(io);answer=null}else incoming.push(io)
  }else streams.get(id)?.push(bytes)
 };
 const key=letter.repeat(64);
 window.link=()=>({nodeId:()=>key,
  accept:()=>(window.accepting=true, incoming.length?Promise.resolve(incoming.shift()):new Promise(resolve=>{answer=resolve})),
  connect:async(to,protocol)=>channel(await relay({to,start:true,protocol}),to),
  close(){window.accepting=false;if(answer){answer();answer=null}}
 })
}
async function device(browser,entry,letter,dir){
 const native=entry===android,wide=entry===web,url=entry,host=entry===desktop;
 const html=fs.readFileSync(native?packed:host?'docs/demo/index.html':wide?'docs/index.html':'docs/iphone/app.html','utf8');
 const key=letter.repeat(64);
 const p=await browser.newPage({viewport:wide?{width:1366,height:768}:{width:360,height:780},locale:dir==='rtl'?'he-IL':'en-US',
  isMobile:!wide,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);peers.set(key,p);
 await p.addInitScript(setup,{letter,native,rtl:dir==='rtl'});
 if(host){
  // The desktop launcher has a different loopback port on each run.
  // Storage must go through the authenticated Go host, never IndexedDB.
  const saved=new Map();
  await p.exposeFunction('desktopItem',(key,value)=>{
   if(key.startsWith('gh:'))assert.match(key,/^gh:[a-f0-9]{64}$/);
   if(value!==undefined)saved.set(key,value);
   return saved.get(key)
  });
  await p.addInitScript(()=>{
   window.geniePeerStorage={item:(...args)=>desktopItem(...args)};
   const open=indexedDB.open.bind(indexedDB);
   indexedDB.open=(db,...rest)=>{if(db==='genie-github-pm-v1')throw Error('Desktop storage bypass');return open(db,...rest)}
  })
 }
 let throttle=wide;
 await p.exposeFunction('relay',async q=>{
  const other=peers.get(q.to);if(!other)throw Error('offline');
  if(q.start&&!await other.evaluate(()=>window.accepting))throw Error("offline");
  if(q.start){assert.equal(q.protocol,'genie/github-pm/1');q.id=++serial}
  if(q.bytes)operations.push(JSON.parse(Buffer.from(q.bytes.slice(4)).toString()));
  await other.evaluate(m=>arrive(m),{...q,from:key});
  return q.id
 });
 await p.route('**/*',r=>{
  const req=r.request(),u=req.url();
  if(u===url)return r.fulfill({contentType:'text/html',body:html});
  if(u===web+'iphone/app.css')return r.fulfill({contentType:'text/css',path:'docs/iphone/app.css'});
  if(u===(native?android.replace('index.html','irohman_web.js'):host?new URL('device/irohman_web.js',desktop).href:web+'iphone/irohman_web.js'))return r.fulfill({contentType:'text/javascript',body:
   'export default async function init(){};export const IrohLink={bind:async()=>window.link()}'});
  if(u.startsWith('https://api.github.com/')){
   assert.equal(req.method(),'GET');assert.equal(req.postData(),null);
   assert.equal(req.headers().authorization,undefined);assert.equal(req.headers().cookie,undefined);
   assert.match(u,/^https:\/\/api\.github\.com\/users\/[a-z0-9-]+$/);
   if(throttle){
    throttle=false;
    return r.fulfill({status:429,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Retry-After','Retry-After':'1'},json:{}})
   }
   const data=profiles.get(u.split('/').at(-1));
   return r.fulfill({status:data?200:404,headers:{'Access-Control-Allow-Origin':'*'},json:data||{}})
  }
  return r.abort()
 });
 await p.goto(url);
 if(native)await p.evaluate(dir=>{deviceInsets(360,780,27,21,0);document.querySelector('#stage').dir=dir},dir);
 return p
}
async function settings(p){
 if(p.url()===desktop)await p.waitForSelector('#stage.in-chat');
 if(p.url()===android||p.url()===desktop)await p.evaluate(()=>chatFeeds.sources());
 else{
  await p.locator('#inboxMore').tap();
  await p.locator('#menu').getByText(/^(Channels and connections|ערוצים וחיבורים)$/).tap()
 }
 const row=p.locator('[data-source-list] .feedItem[data-provider=github]');
 await row.waitFor();
 assert.equal(await row.count(),1);
 assert.equal(await row.isEnabled(),true);
 await row.tap();
 await p.locator('[data-github-pm]').waitFor()
}
const lookup=async(p,name)=>{
 await p.locator('[data-github-pm] input:not([readonly])').fill(name);
 await p.locator('[data-gh-lookup]').tap()
};
async function pair(p,name,id){
 await settings(p);
 const entry=p.url();
 if(entry===web)assert.equal(await p.locator('#chatInfo h2').innerText(),'Connect to GitHub');
 profiles.set(name,{login:name,type:'User',id,bio:'sample account'});
 await lookup(p,'../invalid');
 await p.locator('[data-github-pm] [role=status]').waitFor();
 await lookup(p,entry===web?'https://github.com/'+name:'@'+name);
 if(entry===web)await p.locator('.ghStatus').filter({hasText:'Genie will check again'}).waitFor();
 const marker=await p.locator('[data-github-pm] input[readonly]').inputValue();
 assert.match(marker,/^genie-pm:[1-9]\d*:[0-9a-f]{64}$/);
 await p.locator('[data-gh-copy]').tap();
 assert.equal(await p.evaluate(()=>window.copied),marker);
 assert.deepEqual(await p.evaluate(()=>window.openedGitHub),entry===android?true:['https://github.com/settings/profile','_blank','noopener,noreferrer']);
 const publish=()=>{profiles.get(name).bio='sample account\n'+marker};
 if(entry!==web)publish();
 if(entry===android)await p.locator('[data-gh-lookup]').tap();
 else await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
 if(entry===web){
  await p.locator('.ghStatus').filter({hasText:'Waiting for GitHub'}).waitFor();
  publish()
 }
 await p.locator('[data-gh-disconnect]').waitFor()
}
async function send(p,text){
 await p.locator('#draft').fill(text);await p.locator('#send').tap()
}
async function run(browser,first,second){
 peers.clear();profiles.clear();operations.length=0;
 const a=await device(browser,first,'a','ltr'),b=await device(browser,second,'b','rtl');
 await pair(a,'alpha',101);await pair(b,'beta',202);
 profiles.set('copycat',{login:'copycat',type:'User',id:303,bio:profiles.get('beta').bio});
 await lookup(a,'copycat');
 await a.locator('[data-github-pm] [role=status]').filter({hasText:'No Genie contact code'}).waitFor();
 await lookup(a,'@beta');await a.locator('#draft').waitFor();
 await send(a,'mutual approval required');
 await a.waitForFunction(()=>document.querySelector('#draft').value==='mutual approval required');
 assert(!operations.some(q=>q.text),'No text to an unapproved contact');
 await lookup(b,'@ALPHA');await b.locator('#draft').waitFor();
 await send(a,'private hello');
 await b.locator('#history').getByText('private hello',{exact:true}).first().waitFor();
 await send(b,'תשובה פרטית');
 await a.locator('#history').getByText('תשובה פרטית',{exact:true}).first().waitFor();
 assert.deepEqual(operations.filter(q=>q.text).map(q=>q.text),['private hello','תשובה פרטית']);
 const original=profiles.get('beta').bio;
 profiles.get('beta').bio='genie-pm:202:'+'c'.repeat(64);
 await send(a,'changed endpoint');
 await a.waitForFunction(()=>document.querySelector('#draft').value==='changed endpoint');
 assert.equal(operations.filter(q=>q.text).length,2);
 profiles.get('beta').bio=original;
 profiles.get('beta').id=203;
 await send(a,'reassigned handle');
 await a.waitForFunction(()=>document.querySelector('#draft').value==='reassigned handle');
 assert.equal(operations.filter(q=>q.text).length,2);
 profiles.get('beta').id=202;
 await b.reload();await settings(b);
 await b.locator('[data-gh-disconnect]').waitFor();
 await b.locator('.ghContact .feedItem').tap();
 await b.locator('#history').getByText('private hello',{exact:true}).first().waitFor();
 await b.reload();await settings(b);
 await b.locator('.ghContact .icon').tap();
 await b.locator('.ghContact').waitFor({state:'detached'});
 await send(a,'removed');
 await a.waitForFunction(()=>document.querySelector('#draft').value==='removed');
 assert.equal(operations.filter(q=>q.text).length,2);
 await b.locator('[data-gh-disconnect]').tap();
 await b.locator('[data-gh-disconnect]').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);
 await a.close();await b.close();
 console.log(first,second,'GitHub PM passed mutual approval, two-way private text, RTL, copied code, endpoint change, account reassignment, history and revocation')
}
let packed;
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'genie-gh-pm-')),file=path.join(tmp,'index.html');
 let browser;
 try{
  execFileSync(process.execPath,['android/pack.cjs',file]);
  packed=file;
  browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
  await run(browser,web,web+'iphone/app.html');
  if(process.env.GENIE_TEST_WEBKIT!=='1')await run(browser,android,desktop)
 }finally{await browser?.close();fs.rmSync(tmp,{force:true,recursive:true})}
})().catch(e=>{console.error(e,errors);process.exitCode=1});
