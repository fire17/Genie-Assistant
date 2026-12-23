// Public page and installed legacy entry. Never consult an address book or send a message.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict'),path=require('node:path');
async function check(browser,url,lang,native){
 const p=await browser.newPage({viewport:{width:340,height:640},locale:lang,userAgent:'iPhone',serviceWorkers:'block'});
 const errors=[],sent=[];
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!=='https://app.invalid'||r.request().method()!=='GET'||u.search)sent.push(u.pathname);
  if(!['/','/iphone/app.html','/iphone/app.css','/iphone/irohman_web.js','/device/irohman_web_bg.wasm'].includes(u.pathname))return r.abort();
  return r.fulfill({path:path.join(__dirname,'../docs',u.pathname==='/'?'index.html':u.pathname)})
 });
 await p.addInitScript(({lang,native})=>{
  if(native)window.webkit={messageHandlers:{genieContacts:{postMessage:async()=>[{name:'Native',tel:['+15550100004']}]}}};
  else Object.defineProperty(navigator,'standalone',{value:true});
  localStorage.setItem('genie.iphone.locale',lang);
  localStorage.setItem('genie.iphone.welcome.v1','1')
 },{lang,native});
 try{
  await p.goto('https://app.invalid'+url);
  const enter=async()=>{
   await p.locator('#inboxMore').click();
   await p.locator('#menu').getByText(lang==='he'?'אנשי קשר':'Contacts',{exact:true}).click()
  };
  await enter();
  const page=p.locator('.iosPeople');
  const select=async text=>page.locator('input[type=file]').setInputFiles({name:'sample.vcf',mimeType:'text/vcard',buffer:Buffer.from(text)});
  const v='BEGIN:VCARD\r\nFN:דנה <b>\r\nitem1.TEL;TYPE=CELL:+1 (555) 010-0001\r\nTEL;VALUE=uri:tel:+15550\r\n 100002\r\nTEL:123456?body=bad\r\nEND:VCARD';
  if(native){
   await page.locator('button').first().click();
   await page.locator('.iosReview').getByText('Native').waitFor();
   await page.locator('.pearl').click()
  }
  await select(v+'\n'+v+'\nBEGIN:VCARD\nFN:Skip\nTEL:0540000000\nEND:VCARD');
  await page.locator('.iosReview label').first().waitFor();
  assert.equal(await page.locator('.iosReview label').count(),2);
  assert.equal(await page.locator('bdi b').count(),0);
  await page.getByText('Skip').click();
  await page.locator('.pearl').click();
  await p.reload();await enter();
  await page.locator('input[type=search]').fill('0100002');
  await page.getByText('דנה <b>').click();
  const urls=await page.locator('a').evaluateAll(ns=>ns.map(n=>n.href));
  assert.deepEqual(urls,['sms:+15550100001','tel:+15550100001','sms:+15550100002','tel:+15550100002']);
  assert(await page.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  const resolve=()=>p.evaluate(()=>['15550100001@s.whatsapp.net','15550100001@lid','15550100002@s.whatsapp.net'].map(jid=>geniePeople.resolve({jid})));
  assert.deepEqual(await resolve(),['דנה <b>','','דנה <b>']);
  await page.locator('.feedItem').last().click();assert.deepEqual(await resolve(),['','','']);
  await select(v+'\nBEGIN:VCARD\nFN:Other\nTEL:+15550100001\nEND:VCARD');await page.locator('.pearl').click();
  assert.deepEqual(await resolve(),['','','דנה <b>']);
  assert.deepEqual(errors,[]);assert.deepEqual(sent,[]);
  console.log('Contacts, exact numbers, duplicate, selection, conflict and local removal passed',url,lang)
 }catch(e){console.error(errors,await p.locator('.iosPeople').allInnerTexts());throw e}
 finally{await p.close()}
}
(async()=>{const b=await chromium.launch({channel:'chrome'});try{
 await check(b,'/','en',false);await check(b,'/iphone/app.html','he',true)
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
