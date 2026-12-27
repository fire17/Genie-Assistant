// Run after node scripts/iphone.cjs. No agents, accounts or devices are contacted.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {webkit,chromium}=require('playwright-core');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=read('docs/iphone/app.html'),storage=read('src/iphone/peer-storage.js');

// Serve the app and its packaged stylesheet, blocking all external requests.
async function routeApp(p){
 await p.route(/^https?:\/\//,r=>{
  const url=new URL(r.request().url());
  if(url.origin==='https://test.invalid'){
   if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:read('docs/index.html')});
   if(url.pathname==='/iphone/app.html')return r.fulfill({contentType:'text/html',body:html});
   if(url.pathname==='/iphone/app.css')return r.fulfill({contentType:'text/css',body:read('docs/iphone/app.css')})
  }
  return r.abort()
 })
}
async function seed(p){
 await p.evaluate(async()=>{
  const now=Date.now(),post={id:'abc',text:'Offline test message',at:now,mine:false};
  async function write(name,store,batch){
   const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(store);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=reject
   });
   await new Promise((resolve,reject)=>{
    const tx=db.transaction(store,'readwrite'),o=tx.objectStore(store);
    tx.oncomplete=resolve;tx.onabort=reject;
    for(const [id,value] of batch)o.put(value,id)
   });db.close()
  }
  const key='b'.repeat(64),directKey='f'.repeat(64);
  const agent={key,scope:'agent',name:'QA agent',created:now,unread:1,posts:[post]};
  await write('genie-iphone-private-peers-v1','items',[['contacts',[key]],['p:'+key,agent]]);
  await write('genie-direct-text-v1','records',[[directKey,{id:'direct-qa',key:directKey,name:'QA person',unread:1,posts:[post]}]]);
  localStorage.setItem('genie.iphone.genie.chat.hasPeers','1')
 })
}

async function audio(p){
 assert(html.includes(storage),'Rebuild docs/iphone before testing the audio store');
 await p.addScriptTag({content:`window.audioTest=(async()=>{
  const conn=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('test-voices',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('items');
   req.onsuccess=()=>resolve(req.result);req.onerror=reject
  });
  const db=()=>conn;
  ${storage}
  const note={id:'one',audio:new File(['voice test'],'voice.m4a',{type:'audio/mp4'})};
  const clip={id:'two',attachment:new Blob(['clip bytes'],{type:'video/mp4'})};
  await item('p:one',{posts:[note,clip]});
  const entries=await new Promise(resolve=>{
   const r=conn.transaction('items').objectStore('items').getAll();
   r.onsuccess=()=>resolve(r.result)
  });
  if(entries.filter(e=>e.bytes instanceof ArrayBuffer).length!==2)throw Error('Missing binary attachment');
  const peer=await item('p:one'),file=peer.posts[0].audio;
  const video=peer.posts[1].attachment;
  video.arrayBuffer=()=>{throw Error('Unchanged attachment read twice')};
  await item('p:one',peer);
  await Promise.all([item('p:two',{posts:[note]}),item('p:two',null)]);
  await item('p:one',{posts:[]});
  const keys=await new Promise(resolve=>{
   const r=conn.transaction('items').objectStore('items').getAllKeys();
   r.onsuccess=()=>resolve(r.result)
  });
  conn.close();
  return [await file.text(),file.type,await video.text(),video.type,keys]
 })()`});
 assert.deepEqual(await p.evaluate(()=>window.audioTest),['voice test','audio/mp4','clip bytes','video/mp4',['p:one']])
}

// A photo read and an inbox transaction may both outlive the editing
// session. Check IndexedDB itself before any further UI event can save it.
async function journal(p){
 await p.waitForFunction(()=>window.genieIphone.readyToUpdate());
 const result=await p.evaluate(async()=>{
  const app=window.genieIphone;
  const db=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('genie-iphone-notes-v1',1);
   req.onsuccess=()=>resolve(req.result);req.onerror=reject
  });
  const get=key=>new Promise((resolve,reject)=>{
   const req=db.transaction('journal').objectStore('journal').get(key);
   req.onsuccess=()=>resolve(req.result);req.onerror=reject
  });
  const notes=document.querySelector('#chatRows .contact').chatPerson;
  const field=document.querySelector('#draft');
  const writes=[],put=IDBObjectStore.prototype.put;
  let fail=false,finish;
  IDBObjectStore.prototype.put=function(value,key){
   if(this.name==='journal'){
    if(fail&&key==='posts')throw new DOMException('Synthetic write failure','DataCloneError');
    writes.push(key)
   }
   return put.apply(this,arguments)
  };
  try{
   field.value='Last edit';field.dispatchEvent(new Event('input'));
   const safeBeforeFlush=app.readyToUpdate();
   window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   const hiddenDraft=(await get('state')).draft;
   const id='fixture-photo';
   const bytes=new Promise(resolve=>{finish=resolve});
   app.keepFile(id,{type:'image/png',arrayBuffer:()=>bytes});
   field.value='Still typing';field.dispatchEvent(new Event('input'));
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
   delete document.hidden;
   window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   const waitingDraft=(await get('state')).draft;
   const flushes=writes.splice(0);
   // Remove an attachment after its transaction is submitted, before
   // the completion callback runs. No unattached bytes should remain.
   notes.posts.push({upload:id,at:Date.now(),mine:true});
   finish(new Uint8Array([1]).buffer);await Promise.resolve();
   notes.posts.pop();app.saveNotes();
   const orphan=await get(id);
   // A synchronous error writing the timeline must roll back the draft
   // in that same transaction, leaving the previous complete pair intact.
   notes.draft='Failed change';fail=true;app.saveNotes();fail=false;
   notes.draft=field.value;
   const rolledBack=(await get('state')).draft;
   return {safeBeforeFlush,hiddenDraft,waitingDraft,flushes,orphan:!!orphan,rolledBack}
  }finally{IDBObjectStore.prototype.put=put;db.close()}
 });
 assert.deepEqual(result,{safeBeforeFlush:false,hiddenDraft:'Last edit',waitingDraft:'Still typing',
  flushes:['state','state'],orphan:false,rolledBack:'Still typing'})
}

async function test(b){
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US',serviceWorkers:'block'});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 await p.addInitScript(()=>{
  localStorage.setItem('genie.iphone.welcome.v1','1');
  Object.defineProperty(navigator,'standalone',{value:true});
  // Deliberately incompatible preview preferences must not leak into the app.
  localStorage.setItem('genie.inbox','"agents"');
  sessionStorage.setItem('genie.wa.preview','1')
 });
 await routeApp(p);
 const click=sel=>p.locator(sel).first().tap();
 const fit=async sel=>assert(await p.locator(sel).first().evaluate(el=>{
  const r=el.getBoundingClientRect();
  return r.width>0&&r.height>0&&r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1
 }),sel+' must fit the viewport');
 await p.goto('https://test.invalid/iphone/app.html?messages=maya&view=whatsapp');
 await p.locator('.iphoneWelcome').waitFor();
 assert.equal(await p.locator('#chatRows .contact').count(),0);
 assert.equal(await p.locator('[data-inbox-source=whatsapp]').count(),1);
 await fit('.iphonePrimary');await fit('#appDock [data-dock=chat]');
 await click('.iphonePrimary');await p.locator('#genieDirect[open]').waitFor();
 await p.locator('#genieDirect').evaluate(d=>d.close());
 await click('#inboxMore');await click('#menu :text("Permissions and notifications")');
 await click('#geniePermissions .gpDone');
 await click('[data-dock=projects]');
 await p.locator('#dockPage .empty svg.dockSymbol').waitFor({state:'attached'});
 await p.locator('#dockPage .empty :text("No projects yet")').waitFor();
 await p.fill('#dockPage .newEntry input','Offline project');
 await click('#dockPage .newEntry .pearl');
 await click('[data-dock=wishes]');await click('#dockPage .pearl');
 await p.fill('#dockPage .workForm input','Offline wish');await click('#dockPage .workForm button[type=submit]');
 await click('[data-dock=calls]');await p.locator('#dockPage :text("Voice calls are unavailable")').first().waitFor();
 await click('[data-dock=chat]');
 await click('.iphoneWelcome :text("Personal notes")');
 await p.fill('#draft','Offline note');
 await p.evaluate(()=>{
  Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>480});
  Object.defineProperty(visualViewport,'offsetTop',{configurable:true,get:()=>70});
  visualViewport.dispatchEvent(new Event('resize'))
 });
 await p.locator('#stage[data-ime]').waitFor();
 const composer=await p.locator('#sendForm').boundingBox();
 assert(composer.y+composer.height<=550,'The keyboard must not cover the composer');
 await p.evaluate(()=>{
  delete visualViewport.height;delete visualViewport.offsetTop;
  visualViewport.dispatchEvent(new Event('resize'))
 });
 await p.locator('#stage:not([data-ime])').waitFor();
 await click('#send');
 await p.locator('#history :text("Offline note")').first().waitFor();
 assert(await p.evaluate(()=>{
  const field=document.getElementById('draft'),input=getComputedStyle(field),message=getComputedStyle(document.querySelector('#history .caption'));
  return field===document.activeElement&&field.selectionStart===0&&field.selectionEnd===0&&
   input.fontFamily===message.fontFamily&&input.letterSpacing===message.letterSpacing&&input.fontSize===message.fontSize
 }),'Keep the editor active and match the message type after Send');
 await p.locator('#attach').setInputFiles(path.join(__dirname,'../docs/iphone/icon-180.png'));
 await click('#send');await p.fill('#draft','Unsent draft');await click('#leaveRoom');
 await p.locator('#chatRows :text("Unsent draft")').first().waitFor();
 const image=await p.locator('#chatRows .contact').first().evaluate(row=>{
  const posts=row.chatPerson.posts;
  posts[0].text='Changed note';
  const photo=posts.find(post=>post.upload);
  posts.push({...photo,at:photo.at+1});
  window.genieIphone.saveNotes();
  return photo.upload
 });
 await p.waitForFunction(()=>window.genieIphone.readyToUpdate());
 await p.addInitScript(id=>{
  window.imageReads=0;
  const get=IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get=function(key){
   if(this.name==='journal'&&key===id)window.imageReads++;
   return get.apply(this,arguments)
  }
 },image);
 await p.reload();await click('#chatRows .contact');
 assert.equal(await p.locator('#draft').inputValue(),'Unsent draft');
 await p.waitForFunction(()=>[...document.querySelectorAll('#history img')].filter(i=>i.naturalWidth===180).length===2);
 assert.equal(await p.evaluate(()=>window.imageReads),1,'Two references share one restored image');
 await p.locator('#history :text("Changed note")').first().waitFor();
 await journal(p);
 await click('#leaveRoom');
 await click('[data-dock=projects]');await p.locator('#dockPage :text("Offline project")').first().waitFor();
 await click('[data-dock=wishes]');await p.locator('#dockPage :text("Offline wish")').first().waitFor();
 await click('[data-dock=chat]');
 await click('#inboxMore');await click('#menu :text("עברית")');
 await p.setViewportSize({width:844,height:390});
 await p.locator('#stage.landscape[dir=rtl]').waitFor();await fit('#appDock [data-dock=calls]');
 await p.setViewportSize({width:320,height:568});await p.reload();
 await p.locator('#stage[dir=rtl] .contact').first().waitFor();
 await fit('#appDock [data-dock=projects]');
 await click('#inboxMore');await click('#menu :text("English")');
 await audio(p);
 await seed(p);await p.reload();
 await click('#chatRows :text("QA agent")');
 await p.locator('#agentPanel .gcStream :text("Offline test message")').first().waitFor();
 await fit('#agentPanel textarea');
 await click('#agentPanel .gcBack');
 await click('#chatRows :text("QA person")');
 await p.locator('#genieDirect .gdStream :text("Offline test message")').first().waitFor();
 // The bubble is visible in the sending turn, even if the subsequent
 // persistence step fails. A failed write must restore the draft.
 await p.fill('#genieDirect textarea','Uncommitted');
 assert(await p.evaluate(()=>{
  const put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(...args){
   if(this.name!=='records')return put.apply(this,args);
   IDBObjectStore.prototype.put=put;
   const request=put.apply(this,args);this.transaction.abort();return request
  };
  document.querySelector('#genieDirect .gdCompose button').click();
  return document.querySelector('.gdMine')?.textContent.includes('Uncommitted')
 }));
 await p.waitForFunction(()=>document.querySelector('#genieDirect textarea').value==='Uncommitted');
 assert.equal(await p.locator('#genieDirect .gdMine').count(),0);
 await p.locator('#genieDirect textarea').fill('*Hello*');
 await click('#genieDirect .gdCompose button');
 const short=p.locator('#genieDirect .gdMine').first();
 await short.locator('strong').waitFor();
 assert.equal(await short.locator('strong').textContent(),'Hello');
 assert(await short.locator('.gdMark').isVisible());
 assert(await short.evaluate(row=>{
  const text=row.querySelector('strong').getBoundingClientRect(),meta=row.querySelector('small').getBoundingClientRect();
  return text.bottom>meta.top&&text.top<meta.bottom
 }),'Short Direct messages show the time on the same line');
 assert.equal((await p.locator('#genieDirect').boundingBox()).width,320);
 await p.locator('#genieDirect textarea').fill('For the next connection');
 await click('#genieDirect .gdCompose button');
 await p.locator('#genieDirect .gdMine').filter({hasText:'For the next connection'}).locator('small[title="Queued"]').waitFor();
 await p.waitForFunction(()=>window.genieDirect.rows().some(c=>c.posts[0]?.text==='For the next connection'&&c.posts[0].receipt?.status===1));
 assert.equal(await p.locator('#genieDirect .gdMine').count(),2);
 await p.reload();await click('#chatRows :text("QA person")');
 await p.locator('#genieDirect .gdMine span').filter({hasText:'For the next connection'}).waitFor();
 assert.equal(await p.locator('#genieDirect .gdMine small').filter({hasText:'Delivered'}).count(),0);
 assert.deepEqual(errors,[]);
 await p.close()
}
module.exports={seed,routeApp};
if(require.main===module)(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{await test(b);console.log('Installed iPhone inbox, notes, voice storage and peer navigation passed')}
 finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
