// Offline browser integration. Use the built chat shell but replace all account
// and web service access with fixtures. GENIE_TEST_WEBKIT=1 tests WebKit.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright-core');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const fixture=()=>{
 const calls=window.calls=[],links=window.links=[],auth=window.auth=[],answers=window.answers=[];
 const authorize=async scope=>{
  auth.push(scope);
  if(window.cancel)throw Error('cancelled');
  window.access=new AbortController();
  return {signal:window.access.signal,accessToken:'sample'}
 };
 authorize.disconnect=scope=>{window.disconnect=scope;window.access.abort()};
 const native=window.fetch;
 window.fetch=async (url,opts)=>{
  if(!String(url).startsWith('https://www.googleapis.com/'))return native(url,opts);
  const {signal,headers,credentials,cache,redirect,referrerPolicy}=opts;
  const call={url,headers,credentials,cache,redirect,referrerPolicy};
  calls.push(call);
  signal.onabort=()=>call.aborted=true;
  const answer=answers.shift();
  if(answer==='wait')return new Promise(resolve=>{window.finish=value=>resolve({ok:true,json:async()=>value})});
  return {ok:!!answer&&!answer.error,status:answer?.error,json:async()=>answer}
 };
 window.open=(...args)=>links.push(args);
 const view=createWebWorkspace({authorize});
 window.show=async(type,dir='ltr')=>{stage.dir=dir;await view.open(type)};
 window.quit=()=>chatInfo.back()
};
const marker=';window.genieIphone.start();';
const app=read('../../../docs/iphone/app.html');
assert(app.includes(marker),'Generate the iPhone chat page before this test');
const html=app.slice(0,app.lastIndexOf(marker)+marker.length)+'\n;(()=>{\n'+read('workspace.js')+'\n;('+fixture+')();})();\n})();</script></body></html>';
const css=read('../../../docs/iphone/app.css')+'\n'+read('workspace.css');
async function run(){
 const isWebKit=!!process.env.GENIE_TEST_WEBKIT;
 const browser=await (isWebKit?webkit.launch():chromium.launch({channel:'chrome'}));
 try{
  const context=await browser.newContext({viewport:{width:375,height:812},timezoneId:'America/Los_Angeles',serviceWorkers:'block'});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
  page.setDefaultTimeout(4000);
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin==='https://workspace.invalid'){
    if(u.pathname==='/')return route.fulfill({body:html,contentType:'text/html'});
    if(u.pathname==='/app.css')return route.fulfill({body:css,contentType:'text/css'})
   }
   return route.abort()
  });
  await page.goto('https://workspace.invalid/');
  const add=answer=>page.evaluate(value=>{answers.push(value)},answer);
  const last=()=>page.evaluate(()=>calls.at(-1));
  const readout=()=>page.locator('.gwResults').innerText();
  const row=page.locator('.gwRow'),input=page.locator('.gwControls input');
  const checkLayout=async()=>assert(await page.locator('.gwBody,.gwBar,.gwControls,.gwRow').evaluateAll(
   nodes=>nodes.length>=3&&nodes.every(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().height>0)
  ),'No overflow at mobile width');
  await page.evaluate(async()=>{window.cancel=true;await show('calendar');window.cancel=false;await show('unknown')});
  assert.equal(await page.evaluate(()=>calls.length),0);
  await add({files:[
   {id:'abc_1',name:'<b>Report</b>',mimeType:'application/pdf',modifiedTime:'2026-01-01T11:50:00Z',webViewLink:'https://example.invalid',resourceKey:'key-2'},
   {id:'javascript:invalid',name:'Invalid'}
  ],nextPageToken:'next'});
  await page.evaluate(()=>show('drive','rtl'));
  await row.first().waitFor();
  assert.equal(await page.evaluate(()=>auth.at(-1)),'https://www.googleapis.com/auth/drive.metadata.readonly');
  assert.equal(await row.count(),2);
  assert.equal(await row.locator('b').count(),0);
  assert.equal(await page.locator('button.gwRow').count(),1);
  const first=await last();
  assert.equal(new URL(first.url).pathname,'/drive/v3/files');
  assert.equal(first.headers.Authorization,'Bearer sample');
  assert.equal(first.cache,'no-store');assert.equal(first.credentials,'omit');
  assert.equal(first.redirect,'error');assert.equal(first.referrerPolicy,'no-referrer');
  assert(!first.url.includes('sample'));
  await row.first().evaluate(el=>el.click());
  assert.equal(await page.evaluate(()=>links.length),0);
  await row.first().click();
  assert.deepEqual(await page.evaluate(()=>links[0]),['https://drive.google.com/open?id=abc_1&resourcekey=key-2','_blank','noopener,noreferrer']);
  await checkLayout();
  await add({files:[{id:'abc_1',name:'Duplicate'},{id:'next',name:'Another file'}]});
  await page.locator('.gwMore').click();
  assert.equal(new URL((await last()).url).searchParams.get('pageToken'),'next');
  assert.equal(await row.count(),3);
  await input.fill("O'Brien\\notes");
  assert.equal(await page.evaluate(()=>calls.length),2);
  await add('wait');
  await input.press('Enter');
  assert.equal(new URL((await last()).url).searchParams.get('q'),"trashed = false and name contains 'O\\'Brien\\\\notes'");
  await input.fill('Fresh');
  await add({files:[{id:'fresh',name:'Fresh'}]});
  await page.locator('.gwSearch').click();
  assert(await page.evaluate(()=>calls.at(-2).aborted));
  await page.evaluate(()=>finish({files:[{id:'stale',name:'STALE'}]}));
  assert.match(await readout(),/Fresh/);assert.doesNotMatch(await readout(),/STALE/);
  await page.locator('.gwDisconnect').click();
  assert.equal(await row.count(),0);
  assert.equal(await page.evaluate(()=>window.disconnect),'https://www.googleapis.com/auth/drive.metadata.readonly');
  await page.setViewportSize({width:320,height:640});
  await add({items:[
   {id:'event',summary:'Holiday',start:{date:'2026-09-24'},end:{date:'2026-09-25'},htmlLink:'https://www.google.com/calendar/event?eid=sampleID&ignore=1'},
   {id:'bad',summary:'Other',start:{dateTime:'2026-09-24T14:30:00Z'},end:{dateTime:'2026-09-24T15:00:00Z'},htmlLink:'https://www.google.com.invalid/calendar/event?eid=bad'},
   {id:'deleted',status:'cancelled'}
  ]});
  await page.evaluate(()=>show('calendar'));
  await row.first().waitFor();
  const request=new URL((await last()).url);
  assert.equal(request.pathname,'/calendar/v3/calendars/primary/events');
  assert.equal(request.searchParams.get('singleEvents'),'true');
  assert.equal(request.searchParams.get('orderBy'),'startTime');
  assert.equal(await page.evaluate(()=>auth.at(-1)),'https://www.googleapis.com/auth/calendar.events.readonly');
  assert.match(await readout(),/All day/);assert.match(await readout(),/07:30 – 08:00/);
  assert.equal((await page.locator('.gwDate').allTextContents()).join(','),'24,24');
  assert.equal(await page.locator('button.gwRow').count(),1);
  await checkLayout();
  await row.first().click();
  assert.equal(await page.evaluate(()=>links.at(-1)[0]),'https://calendar.google.com/calendar/event?eid=sampleID');
  await add({error:429});
  await page.locator('.gwNext').click();
  assert.equal(new URL((await last()).url).searchParams.get('timeMin'),request.searchParams.get('timeMax'));
  assert.equal(await page.locator('.gwMore').innerText(),'Retry');
  await add('wait');
  await page.locator('.gwMore').click();
  await page.evaluate(()=>{access.abort();finish({items:[]})});
  assert.equal(await page.locator('.gwBody').count(),0);
  assert((await last()).aborted);
  await add('wait');
  await page.evaluate(()=>show('drive'));
  await page.evaluate(()=>{quit();finish({files:[{id:'old',name:'old'}]})});
  assert((await last()).aborted);
  assert.equal(await row.count(),0);
  assert.deepEqual(errors,[]);
  console.log((isWebKit?'WebKit':'Chromium')+' • Google Drive and Calendar offline checks passed')
 }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1});
