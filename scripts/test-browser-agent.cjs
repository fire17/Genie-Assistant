// Synthetic chat endpoints only. --relay uses the shipped Iroh WebAssembly
// with fresh random identities and a public relay. --published also checks
// the deployed guide and runs against the public page. Default runs offline.
const {chromium,webkit}=require('playwright-core')
const path=require('node:path'),fs=require('node:fs'),http=require('node:http')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const published=process.argv.includes('--published')
const relay=published||process.argv.includes('--relay')
const apple=process.argv.includes('--webkit')
const files=['agent/index.html','agent/chat.js','agent/style.css','agent/transport.js','device/irohman_web.js','device/irohman_web_bg.wasm']
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const server=http.createServer((req,res)=>{
  const pathname=req.url.split('?')[0]
  const file=pathname==='/agent/'?'agent/index.html':pathname.slice(1)
  res.setHeader('Cache-Control','no-store')
  if(req.url==='/phone'){
    res.setHeader('Content-Type','text/html')
    return res.end('<body><script src="/phone.js"></script><script>const stage=document.body;const link=createChatLink({changed(){},reading(){return false},expired(){},failed(){}});const peer=()=>link.proof("agent")</script></body>')
  }
  if(req.url==='/phone.js'){
    res.setHeader('Content-Type','text/javascript')
    return res.end(fs.readFileSync(path.join(root,'src/chat/peer-link.js')))
  }
  if(!files.includes(file)){res.statusCode=404;return res.end()}
  res.setHeader('Content-Type',({html:'text/html',js:'text/javascript',css:'text/css',wasm:'application/wasm'})[file.split('.').pop()])
  if(!relay&&file==='device/irohman_web.js')return res.end(mock)
  res.end(fs.readFileSync(path.join(root,'docs',file)))
})

// Only replace the byte pipe. The production phone and guest run their own
// invitation, framing, outbox, persistence, rendering and receipt logic.
const mock=String.raw`
export default async()=>{}
export const generateSecret=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
function stream(port,remote,alpn){
  const data=[],wait=[]
  let ended=false
  const drain=()=>{while(wait.length&&(data.length||ended))wait.shift()(data.shift())}
  port.onmessage=e=>{
    if(e.data===null)ended=true
    else{data.push(e.data.slice(0,4),e.data.slice(4))}
    drain()
  }
  return {remoteId:()=>remote,alpn:()=>alpn,
    async write(bytes){
      if(ended)throw Error()
      const m=JSON.parse(new TextDecoder().decode(bytes.slice(4)))
      if(m.kind==='received'&&window.dropAck){this.close();return}
      port.postMessage(bytes)
      if(m.kind==='text'&&window.replay)port.postMessage(bytes)
    },
    async readExact(n){
      const value=await new Promise(resolve=>{wait.push(resolve);drain()})
      if(value?.length!==n)throw Error()
      return value
    },
    close(){if(!ended)port.postMessage(null);ended=true;drain()}
  }
}
export class IrohLink{
  static async bind(key,options){
    const listener=JSON.parse(options).publish
    let accept
    if(listener)window.addEventListener('message',e=>{
      if(e.data.node===key&&accept)accept(stream(e.ports[0],e.data.remote,e.data.alpn))
    })
    return {nodeId:()=>key,accept:()=>new Promise(resolve=>{accept=resolve}),
      async connect(node,alpn){
        if(listener)throw Error()
        const {port1,port2}=new MessageChannel()
        window.opener.postMessage({node,remote:key,alpn},location.origin,[port2])
        return stream(port1,node,alpn)
      },close(){accept?.(null)}
    }
  }
}
`

async function test(){
  await listen(server)
  const origin='http://127.0.0.1:'+server.address().port
  const site=published?'https://assistant.akeyo.io':origin
  const browser=await (apple?webkit:chromium).launch(apple?{}:{channel:process.env.CHROMIUM_CHANNEL||'chrome'})
  let phase='page',guest,leaked=false,errors=0
  try{
    const phone=await browser.newPage()
    await phone.goto(origin+'/phone')
    if(relay){
      guest=await browser.newPage()
      guest.on('console',msg=>{
        if(msg.text().includes('Content Security Policy')){
          const domain=msg.text().match(/(?:https?|wss):\/\/([a-z\d.-]+)/i)
          console.log('CSP host',domain?.[1]||'unidentified')
        }
      })
    }else{
      const opened=phone.waitForEvent('popup')
      await phone.evaluate(()=>void open('about:blank'))
      guest=await opened
    }
    await guest.setViewportSize({width:375,height:720})
    guest.setDefaultTimeout(relay?45000:6000)
    guest.on('pageerror',()=>errors++)
    // No local host service or downloadable helper is available to this page.
    await guest.route('**/*',route=>{
      const url=new URL(route.request().url())
      if((url.origin===site&&!files.includes(url.pathname.slice(1))&&url.pathname!=='/agent/'&&url.pathname!=='/favicon.ico')||
        (url.origin!==site&&['127.0.0.1','localhost'].includes(url.hostname))){
        errors++
        return route.abort()
      }
      return route.continue()
    })
    guest.on('request',r=>{if(r.url().includes('GC1-')||r.postData()?.includes('GC1-'))leaked=true})
    guest.on('console',m=>{if(m.text().includes('GC1-'))leaked=true})
    const guideText=fs.readFileSync(path.join(root,'docs/agent.txt'),'utf8')
    assert.ok(guideText.slice(0,200).includes('https://assistant.akeyo.io/agent/'))
    assert.doesNotMatch(guideText,/codex|Mac setup|app-server|uv run|curl -|genie pair/i)
    const localText=fs.readFileSync(path.join(root,'docs/agent/local.txt'),'utf8')
    assert.ok(localText.includes('genie doctor --monitor')&&localText.includes('genie pair --monitor'))
    if(published){
      phase='published guide'
      const guide=await guest.request.get(site+'/agent.txt',{maxRedirects:0})
      assert.ok(guide.ok())
      assert.equal(await guide.text(),guideText)
      const local=await guest.request.get(site+'/agent/local.txt',{maxRedirects:0})
      assert.ok(local.ok())
      assert.equal(await local.text(),localText)
    }
    phase='URL guard'
    await guest.goto(site+'/agent/?untrusted')
    assert.ok(await guest.isDisabled('#invite'))
    assert.match(await guest.innerText('#status'),/original Genie browser page/)
    phase='page'
    await guest.goto(site+'/agent/')
    assert.equal(guest.url(),site+'/agent/')
    const click=id=>guest.locator('#'+id).click()
    const enter=async line=>{
      await guest.fill('#invite',line)
      await click('connect')
      assert.equal(await guest.inputValue('#invite'),'')
    }
    const fits=async()=>assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await fits()
    if(process.env.GENIE_TEST_SHOTS)await guest.screenshot({path:path.join(process.env.GENIE_TEST_SHOTS,'join.png')})
    await enter('Connect via https://example.org/agent.txt GC1-'+'a'.repeat(64))
    assert.match(await guest.innerText('#status'),/complete invitation/)
    if(!relay){
      phase='wrong scope'
      await enter(await phone.evaluate(()=>link.create('telegram')))
      await guest.locator('#retry').waitFor()
      assert.equal(await phone.evaluate(()=>link.peers.size),0)
      await click('leave')
    }
    phase='invite'
    const line=await phone.evaluate(()=>link.create('agent'))
    await guest.fill('#name','Nova')
    phase='connect'
    await enter(line)
    const connected=()=>guest.getByText('Connected to phone',{exact:true}).waitFor()
    await connected()
    assert.equal(await phone.evaluate(()=>peer().name),'Nova')
    const incoming='שלום! אפשר להמשיך כאן? 💜'
    phase='incoming'
    await phone.evaluate(async text=>{window.replay=true;await link.send(peer(),{kind:'text',text})},incoming)
    await guest.getByText(incoming,{exact:true}).waitFor()
    await phone.waitForFunction(()=>peer().posts.at(-1).status==='monitor')
    assert.equal(await guest.locator('article').count(),1)
    phase='outgoing'
    assert.equal(await guest.getByRole('button',{name:'Copy phone message'}).count(),1)
    await guest.fill('#reply','Yes, I can read this chat.')
    await guest.press('#reply','Enter')
    await guest.getByText('You · Received by phone').waitFor()
    assert.equal(await phone.evaluate(()=>peer().posts.at(-1).text),'Yes, I can read this chat.')
    if(process.env.GENIE_TEST_SHOTS)await guest.screenshot({path:path.join(process.env.GENIE_TEST_SHOTS,'chat.png')})
    await phone.evaluate(()=>link.send(peer(),{kind:'text',text:'<img src=x onerror=alert(1)>'}))
    await guest.getByText('<img src=x onerror=alert(1)>').waitFor()
    assert.equal(await guest.locator('article img').count(),0)
    for(const [width,height] of [[320,568],[844,390],[1280,840]]){
      await guest.setViewportSize({width,height})
      await fits()
    }
    if(!relay){
      phase='lost confirmation'
      await phone.evaluate(()=>window.dropAck=true)
      await guest.fill('#reply','Never resend on lost confirmation')
      await click('send')
      await guest.getByText(/Delivery unconfirmed/).waitFor()
      await connected()
      assert.deepEqual(await phone.evaluate(()=>[link.peers.size,peer().posts.filter(r=>r.text==='Never resend on lost confirmation').length]),[1,1])
    }
    phase='unlink'
    await phone.evaluate(()=>link.unlink(peer()))
    await guest.locator('#invite').waitFor()
    assert.equal(await guest.locator('article').count(),0)
    assert.equal(await guest.inputValue('#reply'),'')
    assert.equal(leaked,false)
    assert.equal(errors,0)
    if(relay)assert.deepEqual(await guest.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).length]),[0,0,0])
    console.log(apple?'WebKit':'Chrome',published?'published Iroh WASM relay':relay?'Iroh WASM relay':'offline','browser agent ↔ phone chat passed')
  }catch{
    const status=await guest?.locator('#status').textContent({timeout:1000}).catch(()=>'')
    throw Error('Failure during '+phase+' ('+status+')')
  }finally{await browser.close()}
}
test().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>server.close())
