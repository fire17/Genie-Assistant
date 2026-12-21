// Test a private copy of the app. Both GitHub and the two user accounts are fixtures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import https from 'node:https';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import {fixture,route} from './test.mjs';
const {chromium,webkit}=createRequire(import.meta.url)('playwright-core');
const site=path.resolve(process.argv[2]);
// Exercise the real first-party Secure cookies and HTTP redirects in both engines.
function temporaryCertificate(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-loopback-'));
  try{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
      '-keyout','test.key','-out','test.crt'],{cwd:dir,stdio:'ignore'});
    return {key:fs.readFileSync(path.join(dir,'test.key')),cert:fs.readFileSync(path.join(dir,'test.crt'))};
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
const siteServer=https.createServer(temporaryCertificate(),(req,res)=>{
  const pathname=new URL(req.url,origin).pathname;
  if(pathname.startsWith(route))return f.forward(req,res);
  if(!['/','/iphone/app.css','/iphone/app.html'].includes(pathname)){res.writeHead(404);res.end();return}
  res.setHeader('Content-Type',pathname.endsWith('css')?'text/css':'text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(site,pathname==='/'?'index.html':pathname)));
});
siteServer.listen(0,'127.0.0.1');await once(siteServer,'listening');
const origin='https://127.0.0.1:'+siteServer.address().port;
const f=await fixture(origin),errors=[];
let browser;
async function device(user,entry,rtl=false) {
  const p=await browser.newPage({viewport:{width:360,height:780},locale:rtl?'he-IL':'en-US',isMobile:true,
    hasTouch:true,ignoreHTTPSErrors:true,serviceWorkers:'block',reducedMotion:'reduce'});
  p.setDefaultTimeout(8000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(rtl=>{
    if(location.hostname!=='127.0.0.1')return;
    Object.defineProperty(navigator,'standalone',{value:true});
    localStorage.setItem('genie.iphone.welcome.v1','1');
    localStorage.setItem('genie.iphone.locale',rtl?'he':'en');
  },rtl);
  await p.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin==='https://github.com'&&u.pathname==='/login/oauth/authorize'){
      const url=f.consent(u.href,user);
      return r.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width, initial-scale=1"><a id="approve" style="display:block;padding:24px;margin:50px" href="'+url+'">Approve</a>'});
    }
    return u.origin===origin?r.continue():r.abort();
  });
  await p.goto(origin+entry);
  return p;
}
async function settings(p){
  await p.locator('#inboxMore').tap();
  await p.locator('#menu').getByText(/^(Channels and connections|ערוצים וחיבורים)$/).tap();
  await p.locator('[data-source-list] .feedItem[data-provider=github]').tap();
  await p.locator('[data-github-pm]').waitFor();
}
async function login(p){
  await settings(p);
  assert.equal(await p.locator('[data-gh-copy]').count(),0);
  await p.locator('[data-gh-signin]').tap();
  await p.locator('#approve').tap();
  await p.locator('#inboxMore').waitFor();
}
try{
  browser=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
  const a=await device('north','/');
  await login(a);
  await a.locator('[data-github-pm] input').fill('@south');
  await a.locator('[data-gh-lookup]').tap();
  await a.locator('#draft').waitFor();
  for(const text of ['First message','הודעה שנייה']){
    await a.locator('#draft').fill(text);await a.locator('#send').tap();
    await a.locator('#history').getByText(text,{exact:true}).first().waitFor();
    await a.waitForFunction(async text=>{
      const result=await fetch('/genie-inbox/list',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({account:'111'})}).then(r=>r.json());
      return result.chats?.[0].text===text;
    },text);
  }
  await a.close();await f.restart();
  const b=await device('south','/iphone/app.html',true);
  await login(b);
  await b.getByText('north',{exact:true}).first().waitFor();
  await b.getByText('north',{exact:true}).first().tap();
  await b.locator('#history').getByText('First message',{exact:true}).first().waitFor();
  await b.locator('#history').getByText('הודעה שנייה',{exact:true}).first().waitFor();
  await b.close();
  assert.deepEqual(errors,[]);
  console.log('Hosted Genie passed OAuth return, pre-signup send, sender close, service restart and first iPhone inbox in RTL');
}finally{
  if(errors.length)console.log(errors.slice(0,4));
  await browser?.close();siteServer.close();await f.close();
}
