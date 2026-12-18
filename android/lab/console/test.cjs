// All requests are fulfilled by this isolated fixture, including invitation checks.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict');
const d=__dirname;
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const p=await browser.newPage({viewport:{width:1100,height:886}});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const now=Date.now(),base=now-49000;
 const rows=[
   [0,'event','app_start','upgrade'],[200,'enter','welcome'],[210,'event','welcome','foreground'],[3270,'event','welcome','role_open'],[3450,'exit','welcome','',3250],
   [3500,'enter','link'],[3800,'event','link','role_ok'],[7800,'exit','link','',4300],[7800,'enter','wa_welcome'],
   [10200,'event','wa_welcome','wa_start'],[10200,'exit','wa_welcome','',2400],[10200,'enter','wa_request'],
   [12000,'event','wa_request','wa_timeout'],[14000,'event','wa_request','wa_retry'],[17000,'event','wa_request','wa_ready'],
   [17500,'exit','wa_request','',7300],[17500,'enter','wa_qr'],[17700,'event','wa_qr','wa_copy'],[17900,'event','wa_qr','wa_open'],
   [19500,'exit','wa_qr','',2000],[39500,'enter','wa_qr'],[40700,'event','wa_qr','wa_linked'],[41000,'exit','wa_qr','',1500],[41000,'enter','inbox']
 ].map(([ms,k,s,n='',t=0],i)=>[i+1,base+ms,k,s,n,t]);
 const old={session:'123abc0000000001',rows:[
   [1,base-100000,'enter','welcome','',0],[2,base-95000,'exit','welcome','',5000],
   [3,base-94000,'event','wa_qr','wa_hold_failed',0],[4,base-93000,'event','wa_qr','wa_finish',0]
 ],build:43};
 const state={phase:'online',at:Math.floor(now/1000),story:'on',build:44,chatUi:45,installed:now-70830,lastSeen:now,versions:[{build:43,installed:now-2200000,seen:now-2131232},{build:44,installed:now-70830,seen:now-65000}], timeline:{session:'123afc0000000002',rows,current:'inbox',elapsed:8000}, sessions:[old]};
 let fake=state;
 const requests=[];
 await p.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.pathname==='/phone-link')return route.fulfill({path:d+'/phone.html',headers:{'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"},contentType:'text/html; charset=utf-8'});
  if(u.pathname==='/phone-link/app.js')return route.fulfill({path:d+'/phone.js',contentType:'text/javascript; charset=utf-8'});
  requests.push([u.pathname,route.request().method()]);
  return route.fulfill({json:fake})
 });
 await p.goto('http://fixture.test/phone-link');
 await p.locator('#story').waitFor({state:'visible'});
 assert.equal(await p.locator('#running').textContent(),'#44 · UI #45');
 assert.equal(await p.locator('#total').textContent(),'28.7s active');
 assert.equal(await p.locator('#issues').textContent(),' · 1 issue');
 assert.equal(await p.locator('#summary').textContent(),'6 screens · 1 retry');
 assert.equal(await p.locator('#events li').count(),24);
 assert.match(await p.locator('#visit-wa_qr').textContent(),/2 visits · 3.5s/);

 const mobile=async(width)=>{await p.setViewportSize({width,height:820});assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))};
 await mobile(390);await p.waitForTimeout(220);await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));await p.waitForTimeout(220);await p.evaluate(()=>window.scrollTo(0,0));
 await mobile(320);
 await p.selectOption('#filter','issue');assert.equal(await p.locator('#events li').count(),1);
 await p.selectOption('#session',old.session);assert.equal(await p.locator('#total').textContent(),'5s active');
 assert.equal(await p.locator('#issues').textContent(),' · 2 issues');
 assert.deepEqual(await p.locator('#events li').evaluateAll(items=>items.map(item=>[item.id,item.className])),[['event-3','issue'],['event-4','issue']]);
 await p.locator('#builds summary').click();await p.locator('#manage').click();
 await p.evaluate(()=>request('state'));
 assert.equal(await p.locator('#session').inputValue(),old.session);assert(await p.locator('#versions').isVisible());assert(await p.locator('#action').isVisible());
 await p.selectOption('#session',state.timeline.session);await p.selectOption('#filter','all');
 await p.evaluate(()=>{document.getElementById('events').scrollTop=80});
 fake={...state,timeline:{...state.timeline,rows:[...rows,[25,now,'event','inbox','background']],elapsed:12700}};
 await p.evaluate(()=>request('state'));
 assert.equal(await p.locator('#events li').count(),25);
 assert.equal(await p.locator('#events').evaluate(e=>e.scrollTop),80);
 assert.equal(await p.locator('#total').textContent(),'33.4s active');
 fake={...state,phase:'reconnecting'};
 await p.evaluate(()=>request('state'));assert.equal(await p.locator('#status').textContent(),'Reconnecting');
 assert.equal(await p.locator('#running').textContent(),'#44');
 fake={...state,story:'off'}; await p.evaluate(()=>request('state'));assert.equal(await p.locator('#events li').count(),0);assert(!await p.locator('#story').isVisible());
 fake={phase:'online',at:Math.floor(now/1000)};await p.evaluate(()=>request('state'));assert(await p.locator('#pending').isVisible());
 fake={phase:'online',state:'listening',assistant:true,at:Math.floor(now/1000)};await p.evaluate(()=>request('state'));assert.equal(await p.locator('#health').textContent(),'Listening');
 await p.locator('#action').click();assert(await p.locator('#pairInvite').isVisible());
 fake={phase:'starting'};await p.locator('#pairInvite').fill('synthetic');await p.locator('#action').click();await p.locator('#cancel').waitFor();
 fake={phase:'verify',check:'ABCDEFGH',pinned:true};await p.evaluate(()=>request('state'));assert.equal(await p.locator('#code').textContent(),'ABCD EFGH');
 fake={phase:'idle'};await p.locator('#cancel').click();await p.locator('#pairInvite').waitFor();assert.equal(await p.locator('#code').textContent(),'');
 assert.deepEqual(errors,[]);assert(requests.every(([path])=>path.startsWith('/phone-link/')));
 console.log('PASS synthetic companion dashboard, timing, retry, filter, history, selection and scroll preservation, paused, reconnection, off, legacy, health, isolated pairing and cancellation at 1100/390/320px');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
