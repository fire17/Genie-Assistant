// The transport is shared by the chat list, direct messaging and Dev Mode.
// Start all three against the shipped module, without contacting any peers.
const {chromium,webkit}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const b=process.env.GENIE_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
 try{
  const p=await b.newPage({serviceWorkers:'block'});
  let fetched=0,errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!=='https://test.invalid')return r.abort();
   if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local viewer</title>'});
   const file=path.join(__dirname,'../docs',url.pathname);
   if(url.pathname==='/iphone/irohman_web.js')return r.fulfill({contentType:'text/javascript',path:file});
   if(url.pathname==='/device/irohman_web_bg.wasm'){
    // A failed request must not poison the next tap.
    if(++fetched===1)return r.abort();
    return r.fulfill({contentType:'application/wasm',path:file})
   }
   return r.abort()
  });
  await p.goto('https://test.invalid/');
  const result=await p.evaluate(async()=>{
   const mod=await import('/iphone/irohman_web.js');
   const failed=await mod.default().then(()=>false,()=>true);
   const results=await Promise.all([mod.default(),mod.default(),mod.default()]);
   return [failed,new Set(results).size,results[0]===await mod.default(),!!mod.IrohLink]
  });
  assert.deepEqual({result,fetched,errors},{result:[true,1,true,true],fetched:2,errors:[]});
  console.log(b.browserType().name(),'shipped transport recovered and initialized only once')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
