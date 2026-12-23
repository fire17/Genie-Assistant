// Run the production worker against an isolated asset directory. No account or chat data.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const {createServer}=require('node:http'),fs=require('node:fs'),path=require('node:path')
const dir=path.join(__dirname,'../docs/iphone/codex'),pins=require(dir+'/pins.json')
async function test(){
 let relay, port
 const online=process.argv.includes('--network')
 const server=createServer((r,s)=>{
  const name=r.url.slice(1).replace(/^iphone\/codex\//,'')
  if(name==='favicon.ico')return s.writeHead(204).end()
  if(['app','iphone/app.css','iphone/irohman_web.js','device/irohman_web_bg.wasm'].includes(name)){
   s.setHeader('Content-Type',name==='app'?'text/html':name.endsWith('css')?'text/css':name.endsWith('wasm')?'application/wasm':'text/javascript')
   return s.end(fs.readFileSync(path.join(dir,'../..',name==='app'?'index.html':name)))
  }
  if(!name)return s.end('<title>Genie</title>')
  if(name==='proof.mjs'){
   s.setHeader('Content-Type','text/javascript')
   return s.end(`import {boot} from './runtime.mjs';import {session} from './session.mjs';
     try {
      const pins=await (await fetch('./pins.json')).json();
      const {vm,server}=await boot({kind:'${online?'wisp':'offline'}',server:'ws://127.0.0.1:${port}/',assets:location.origin+'/'},pins,x=>postMessage(x));
      const client=session(server,()=>{});
      const count=await client.start();
      if(${online}){
       const r=await vm.exec('sh',['-c','wget -S --timeout=12 --spider https://auth.openai.com/ 2>&1 | head -c 250']);
       postMessage('HTTPS '+r.stdout);
       if(!/HTTP\\/1\\.[01] [2345][0-9]{2}/.test(r.stdout))throw Error('No HTTPS response');
       const denied=await vm.exec('sh',['-c','wget --timeout=3 --spider https://example.com/ 2>/dev/null']);
       if(denied.exitCode===0)throw Error('External domain reachable');
      }
      await vm.stop();
      postMessage({count})
     }catch(e){postMessage({error:String(e),at:e.stack?.slice(0,250)})}`)
  }
  if(['worker.mjs','runtime.mjs','session.mjs','pins.json'].includes(name)){
   s.setHeader('Content-Type',name.endsWith('.mjs')?'text/javascript':'application/json')
   return s.end(fs.readFileSync(path.join(dir,name)))
  }
  if(!Object.hasOwn(pins,name)){s.writeHead(404);return s.end()}
  return fs.createReadStream(path.join(process.argv[2],name)).pipe(s)
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 let browser
 try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({serviceWorkers:'block',locale:'en-US'})
  page.on('console',m=>{if(m.type()!=='error')console.log(m.text().slice(0,100))})
  const origin='http://127.0.0.1:'+server.address().port
  if(online){
   relay=require('node:child_process').spawn('python3',['-B',path.join(__dirname,'iphone-codex-relay.py'),'--origin',origin],{stdio:['ignore','pipe','inherit']})
   port=await new Promise((resolve,reject)=>{relay.stdout.once('data',d=>resolve(Number(d)));relay.once('exit',()=>reject(Error('relay')))})
  }
  await page.goto(origin+'/')
  const result=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const w=new Worker('proof.mjs',{type:'module'})
    w.onerror=e=>reject(Error(e.message))
    w.onmessage=({data})=>typeof data==='string'?console.log(data):resolve(data)
    setTimeout(()=>reject(Error('timeout')),120000)
  }))
  console.log(result);assert(result.count>0)
  if(online){
   await page.addInitScript(()=>{localStorage.setItem('genie.iphone.welcome.v1','1')})
   await page.route('https://files.invalid/*',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    if(!Object.hasOwn(pins,name))return route.abort()
    return route.fulfill({path:path.join(process.argv[2],name),headers:{'access-control-allow-origin':origin}})
   })
   await page.goto(origin+'/app')
   await page.locator('#inboxMore').click()
   await page.locator('#menu').getByText(/Codex/).click()
   const ui=page.locator('.iosCodex')
   await ui.locator('summary').click()
   await ui.locator('input').first().fill('https://files.invalid/')
   await ui.locator('input').last().fill('ws://insecure.invalid/')
   await ui.getByText('Save connection').click()
   assert.equal(await ui.getByText(/Start via/).count(),0)
   await ui.locator('input').last().fill('wss://relay.invalid/')
   await ui.getByText('Save connection').click()
   await ui.getByText(/Start via/).click()
   await ui.getByText('Sign in with ChatGPT').waitFor({timeout:70000})
   await ui.getByText('Stop').click()
   await ui.getByText('Remove route').click()
   assert.equal(await ui.getByText(/Start via/).count(),0)
   console.log('Production inbox, isolated worker and route lifecycle passed')
  }
 }finally{relay?.kill();await browser?.close();server.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
