// Synthetic chat endpoints only. --relay uses the shipped Iroh WebAssembly
// with fresh random identities and a public relay. --published also checks
// the deployed guide and runs against the public page. Default runs offline.
// --expiry runs the offline resume checks with simulated days and a competing tab.
const {chromium,webkit}=require('playwright-core')
const path=require('node:path'),fs=require('node:fs'),http=require('node:http')
const assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const contact=process.argv.includes('--contact')
const published=process.argv.includes('--published')
const expiry=process.argv.includes('--expiry')
const remember=expiry||process.argv.includes('--remember')
const relay=published||process.argv.includes('--relay')
if(expiry&&relay)throw Error('Use --expiry with the offline fixture only')
const apple=process.argv.includes('--webkit')
const files=['agent/index.html','agent/chat.js','agent/style.css','agent/transport.js','agent/media.js','agent/remember.js','agent/compose.js','device/irohman_web.js','iphone/irohman_web.js','device/irohman_web_bg.wasm']
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const server=http.createServer((req,res)=>{
  const pathname=req.url.split('?')[0]
  const file=pathname==='/agent/'?'agent/index.html':pathname.slice(1)
  res.setHeader('Cache-Control','no-store')
  if(req.url==='/phone'){
    res.setHeader('Content-Type','text/html')
    return res.end('<body><script src="/agent/media.js"></script><script src="/phone.js"></script><script>const stage=document.body;const link=createChatLink({changed(){},reading(){return false},expired(){},failed(){}});const peer=()=>link.proof("agent")</script></body>')
  }
  if(req.url==='/phone.js'){
    res.setHeader('Content-Type','text/javascript')
    return res.end(fs.readFileSync(path.join(root,'src/chat/peer-link.js')))
  }
  if(!files.includes(file)){res.statusCode=404;return res.end()}
  res.setHeader('Content-Type',({html:'text/html',js:'text/javascript',css:'text/css',wasm:'application/wasm'})[file.split('.').pop()])
  if(!relay&&file.endsWith('/irohman_web.js'))return res.end(mock)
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
      const m=bytes[4]===0?{kind:'part'}:JSON.parse(new TextDecoder().decode(bytes.slice(4)))
      if(bytes[4]===0){
        window.binaryCount=(window.binaryCount||0)+1
        if(window.delayPart)await new Promise(resolve=>{window.delayPart=false;window.resumePart=resolve})
      }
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
        if(window.misses>0){window.misses--;throw Error('synthetic discovery delay')}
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
  const browser=await (apple?webkit:chromium).launch(apple?{}:{channel:process.env.CHROMIUM_CHANNEL||'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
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
    guest.setDefaultTimeout(relay?95000:10000)
    guest.on('pageerror',()=>errors++)
    // Some browser stacks reject absolute DNS names for TLS. Test the
    // guest independently of the phone's relay implementation.
    if(relay)await guest.addInitScript(()=>{
      const Socket=window.WebSocket
      window.guestSockets={standard:0,dotted:0}
      window.WebSocket=class extends Socket{
        constructor(url,...args){
          const dest=new URL(url)
          if(dest.hostname.endsWith('.')){
            window.guestSockets.dotted++
            throw new Error('Trailing dot not supported')
          }
          if(dest.protocol==='wss:'&&dest.hostname.endsWith('.relay.n0.iroh.link'))window.guestSockets.standard++
          super(url,...args)
        }
      }
    })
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
    const entry='/agent/index.html'
    assert.ok(guideText.slice(0,200).includes('https://assistant.akeyo.io'+entry))
    assert.match(guideText,/ordinary browser tool history/)
    assert.match(guideText,/cannot authorize a second browser/)
    assert.doesNotMatch(guideText,/let the user take over|select Connect once/i)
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
    const click=id=>guest.locator('#'+id).click()
    const enter=async line=>{
      await guest.fill('#invite',line)
      assert.equal(await guest.inputValue('#invite'),'')
    }
    const fits=async()=>assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if(!contact){
      phase='page'
      await guest.goto(site+entry)
      assert.equal(guest.url(),site+entry)
      assert.equal(await guest.getByRole('button',{name:'Connect',exact:true}).count(),0)
      await guest.getByLabel('One-time chat invitation').waitFor()
      await fits()
      if(process.env.GENIE_TEST_SHOTS)await guest.screenshot({path:path.join(process.env.GENIE_TEST_SHOTS,'join.png')})
      await guest.fill('#invite','Connect via https://example.org/agent.txt GC1-'+'a'.repeat(64))
      assert.equal(await guest.isVisible('#join'),true)
      await guest.press('#invite','Enter')
      assert.match(await guest.innerText('#status'),/complete invitation/)
      if(!relay){
        phase='wrong scope'
        await enter(await phone.evaluate(()=>link.create('telegram')))
        await guest.locator('#retry').waitFor()
        assert.equal(await phone.evaluate(()=>link.peers.size),0)
        await click('leave')
      }
    }
    phase='invite'
    let line,contactUrl
    if(contact){
      phase='browser chat without private form entry'
      const address=await phone.evaluate(async()=>{
        await link.create('agent')
        return link.browserAddress()
      })
      assert.ok(/^https:\/\/assistant\.akeyo\.io\/agent\/index\.html#chat=[a-f0-9]{64}\.[0-9]{13}$/.test(address))
      contactUrl=site+entry+new URL(address).hash
      if(!relay)await guest.addInitScript(()=>{
        window.misses=3
        Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'})
      })
      await guest.goto(contactUrl)
      assert.equal(await guest.locator('input[type=password],#invite,#pair,#startChat').count(),0)
      if(!relay){
        assert.equal(await guest.isVisible('#session'),false)
        assert.equal(await phone.evaluate(()=>link.peers.size),0)
        await guest.evaluate(()=>{
          delete document.visibilityState
          document.dispatchEvent(new Event('visibilitychange'))
          document.dispatchEvent(new Event('visibilitychange'))
        })
      }
    }else{
      line=await phone.evaluate(()=>link.create('agent'))
      await guest.fill('#name','Nova')
      if(remember)await guest.check('#remember')
      if(!relay)await guest.evaluate(()=>window.misses=3)
      phase='connect'
      await guest.fill('#invite',line.slice(0,-1))
      assert.equal(await guest.isVisible('#join'),true)
      await enter(expiry?line.split(' ').at(-1):line)
    }
    const connected=()=>guest.getByText('Connected to phone',{exact:true}).waitFor()
    if(!relay){
      await guest.getByText('Phone not reached yet · retrying in 4s',{exact:true}).waitFor()
      assert.equal(await guest.innerText('#access'),'No request sent to the phone yet')
      assert.equal(await phone.evaluate(()=>link.peers.size),0)
      if(contact){
        await guest.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
        await guest.locator('#chat').waitFor({timeout:3000})
      }
    }
    await connected()
    assert.equal(await phone.evaluate(()=>peer().name),contact?'Browser agent':'Nova')
    if(relay){
      assert.ok(await guest.evaluate(()=>guestSockets.standard>0&&guestSockets.dotted===0))
      phase='independent browser cannot replay a used invitation'
      const other=await browser.newPage()
      try{
        await other.goto(contact?contactUrl:site+entry)
        if(!contact)await other.fill('#invite',line)
        await other.locator('#retry').waitFor({timeout:45000})
        assert.match(await other.innerText('#status'),/Pairing unconfirmed/)
        if(!contact)assert.equal(await other.inputValue('#invite'),'')
        assert.equal(await other.isVisible('#chat'),false)
        assert.equal(await other.locator('#messages article').count(),0)
        assert.equal(await phone.evaluate(()=>link.peers.size===1&&link.online(peer())),true)
      }finally{await other.context().close()}
    }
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
    phase='bidirectional files'
    await guest.setViewportSize({width:375,height:740})
    await guest.bringToFront()
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN+cAAAAASUVORK5CYII=','base64')
    const file=async(name,mimeType,buffer)=>{
      const before=await phone.evaluate(()=>peer().posts.length)
      await guest.setInputFiles('#pick',{name,mimeType,buffer})
      await guest.locator('#preview').waitFor()
      assert.equal(await phone.evaluate(()=>peer().posts.length),before)
      await click('share')
      await phone.waitForFunction(n=>peer().posts.length===n+1,before)
      await guest.locator('article.mine').last().getByText('You · Received by phone').waitFor()
      assert.deepEqual(await phone.evaluate(async()=>{
        const blob=peer().posts.at(-1).attachment
        const bytes=new Uint8Array(await blob.arrayBuffer())
        return [blob.size,blob.type,bytes[0],bytes.at(-1)]
      }),[buffer.length,mimeType,buffer[0],buffer.at(-1)])
    }
    await file('pixel.png','image/png',png)
    await file('test.bin','application/octet-stream',Buffer.alloc(131073,51))
    await phone.evaluate(async data=>{
      await link.send(peer(),{kind:'file'},new File([Uint8Array.from(data)],'תמונה.png',{type:'image/png'}))
    },Array.from(png))
    await guest.waitForFunction(()=>document.querySelector('article:not(.mine) img')?.naturalWidth===1)
    await guest.locator('article:not(.mine) .waPreview').first().click()
    await guest.locator('dialog[open] img').waitFor()
    await guest.locator('dialog button').click()
    await guest.locator('dialog').waitFor({state:'detached'})
    await phone.waitForFunction(()=>peer().posts.at(-1).status==='monitor')
    if(!relay&&!apple){
      phase='bounded preview before original'
      assert.ok(await guest.evaluate(()=>window.binaryCount>=4))
      await phone.evaluate(async()=>{
        window.delayPart=true
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=320
        const ctx=canvas.getContext('2d'),data=ctx.createImageData(320,320)
        for(let i=0;i<data.data.length;i+=16384)crypto.getRandomValues(data.data.subarray(i,i+16384))
        ctx.putImageData(data,0,0)
        const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
        await link.send(peer(),{kind:'file'},new File([image],'large.png',{type:'image/png'}))
      })
      await guest.locator('.gcIncomingFile canvas').waitFor()
      await guest.getByText('Receiving 0%',{exact:true}).waitFor()
      assert.equal(await guest.locator('a[download="large.png"]').count(),0)
      await phone.waitForFunction(()=>!!window.resumePart)
      await phone.evaluate(()=>window.resumePart())
      await guest.locator('a[download="large.png"]').waitFor()
      await guest.locator('.gcIncomingFile').waitFor({state:'detached'})
      await phone.waitForFunction(()=>peer().posts.at(-1).status==='monitor')
      assert.ok(await phone.evaluate(()=>window.binaryCount>4))
      await fits()
    }
    phase='video'
    if(!apple){
      // Capture only generated pixels, never the screen, camera or microphone.
      const clip=await phone.evaluate(async()=>{
        const canvas=document.createElement('canvas')
        canvas.width=64;canvas.height=64
        const ctx=canvas.getContext('2d'),stream=canvas.captureStream(10)
        const recorder=new MediaRecorder(stream,{mimeType:'video/webm'})
        const chunks=[]
        recorder.ondataavailable=e=>chunks.push(e.data)
        const done=new Promise(ok=>recorder.onstop=ok)
        recorder.start()
        for(const color of ['#072c37','#aaf7ee','#9476aa']){
          ctx.fillStyle=color;ctx.fillRect(0,0,64,64)
          await new Promise(ok=>setTimeout(ok,130))
        }
        recorder.stop();await done
        stream.getTracks().forEach(t=>t.stop())
        const movie=new File(chunks,'clip.webm',{type:'video/webm'})
        await link.send(peer(),{kind:'file'},movie)
        return Array.from(new Uint8Array(await movie.arrayBuffer()))
      })
      await guest.waitForFunction(()=>document.querySelector('article:not(.mine) video')?.videoWidth===64)
      await phone.waitForFunction(()=>peer().posts.at(-1).status==='monitor')
      await file('return.webm','video/webm',Buffer.from(clip))
    }
    await fits()
    if(process.env.GENIE_TEST_SHOTS)await guest.screenshot({path:path.join(process.env.GENIE_TEST_SHOTS,'files.png')})
    if(!apple&&!published){
      phase='synthetic voice'
      await click('mic')
      await guest.locator('#capture').waitFor()
      await guest.waitForFunction(()=>/● (?!0:00)\d+:\d{2}/.test(document.querySelector('#elapsed').textContent))
      await click('finishRecord')
      await guest.locator('#preview audio').waitFor()
      await click('share')
      await phone.waitForFunction(()=>peer().posts.at(-1).voice===true)
      assert.ok(await phone.evaluate(()=>peer().posts.at(-1).audio.size>0))
      await phone.evaluate(()=>link.send(peer(),{kind:'file',voice:true},new File([peer().posts.at(-1).audio],'Voice.webm',{type:'audio/webm'})))
      await guest.locator('article:not(.mine) audio').waitFor()
    }
    if(remember){
      phase='offline queue and resume'
      await guest.goto('about:blank')
      await phone.waitForFunction(()=>!link.online(peer()),null,{timeout:70000})
      await phone.evaluate(async data=>{
        await link.send(peer(),{kind:'text',text:'since last visit'})
        await link.send(peer(),{kind:'file'},new File([Uint8Array.from(data)],'queued.png',{type:'image/png'}))
      },Array.from(png))
      if(expiry)await guest.clock.setFixedTime(Date.now()+6*86400000)
      await guest.goto(site+'/agent/')
      await connected()
      await guest.getByText('since last visit',{exact:true}).waitFor()
      await guest.locator('a[download="queued.png"]').waitFor()
      await phone.waitForFunction(()=>peer().outbox?.length===0)
      assert.equal(await phone.evaluate(()=>link.peers.size),1)
      const prior=guest.getByText(incoming,{exact:true})
      assert.equal(await prior.count(),1)
      assert.equal(await prior.isVisible(),false)
      assert.equal(await guest.locator('details .genieMedia').count(),0)
      const summary=guest.locator('summary')
      await summary.click()
      await prior.waitFor()
      await guest.locator('details img').first().waitFor()
      await summary.click()
      await guest.locator('details .genieMedia').first().waitFor({state:'detached'})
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
    if(expiry){
      phase='second tab'
      const opened=phone.waitForEvent('popup')
      await phone.evaluate(()=>void open('about:blank'))
      const second=await opened
      await second.goto(site+'/agent/')
      await second.getByText(/Saved chat unavailable/).waitFor({timeout:5000})
      assert.equal(await second.locator('article').count(),0)
      await second.close()
      phase='saved browser session expiry'
      await guest.goto('about:blank')
      await guest.clock.setFixedTime(Date.now()+8*86400000)
      await guest.goto(site+'/agent/')
      await guest.waitForFunction(()=>!document.querySelector('#invite').disabled&&!localStorage.getItem('genie.browser.agent.v1'))
      assert.equal(await guest.locator('article').count(),0)
      assert.equal(await guest.evaluate(()=>new Promise((ok,no)=>{
        const open=indexedDB.open('genie.browser.agent.v1')
        open.onsuccess=()=>{
          const db=open.result,count=db.transaction('room').objectStore('room').count()
          count.onsuccess=()=>{db.close();ok(count.result)}
          count.onerror=no
        }
        open.onerror=no
      })),0)
    }
    phase='unlink'
    await phone.evaluate(()=>link.unlink(peer()))
    if(contact)await guest.getByText('The phone ended this session.').waitFor()
    else await guest.locator('#invite').waitFor()
    assert.equal(await guest.locator('article').count(),0)
    assert.equal(await guest.inputValue('#reply'),'')
    assert.equal(leaked,false)
    assert.equal(errors,0)
    if(remember)await guest.waitForFunction(()=>!localStorage.getItem('genie.browser.agent.v1'))
    if(relay&&!remember)assert.deepEqual(await guest.evaluate(async()=>[localStorage.length,sessionStorage.length,(await indexedDB.databases()).length]),[0,0,0])
    console.log(apple?'WebKit':'Chrome',published?'published Iroh WASM relay':relay?'Iroh WASM relay':'offline','browser agent ↔ phone chat passed')
  }catch{
    const status=await guest?.locator('#status').textContent({timeout:1000}).catch(()=>'')
    throw Error('Failure during '+phase+' ('+status+')')
  }finally{await browser.close()}
}
test().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>server.close())
