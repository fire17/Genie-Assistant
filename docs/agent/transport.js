// Dial-only, per-tab client for the same agent channel as the installed helper.
const protocol='genie/chat/1', encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true})
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const id=()=>hex(crypto.getRandomValues(new Uint8Array(16)))
const valid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)

export function invitation(line){
  const match=/^Connect via https:\/\/assistant\.akeyo\.io\/agent\.txt GC1-([A-Za-z0-9_-]{64})$/.exec(line.trim())
  if(!match)return null
  const token=hex(Uint8Array.from(atob(match[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)))
  return {node:token.slice(0,64),claim:token.slice(64)}
}

function bounded(promise,ms,resource=false){
  let timer
  const limit=new Promise((_,reject)=>{timer=setTimeout(reject,ms)})
  return Promise.race([promise,limit]).catch(()=>{
    if(resource)promise.then(late=>late.close()).catch(()=>{})
    throw Error('connection')
  }).finally(()=>clearTimeout(timer))
}

async function read(io){
  const header=await io.readExact(4)
  const size=new DataView(header.buffer,header.byteOffset,4).getUint32(0)
  if(!size||size>2*1024*1024)throw Error('size')
  return JSON.parse(decoder.decode(await io.readExact(size)))
}

async function write(io,message){
  const data=encoder.encode(JSON.stringify(message))
  const bytes=new Uint8Array(4+data.length)
  new DataView(bytes.buffer).setUint32(0,data.length)
  bytes.set(data,4)
  await bounded(io.write(bytes),12000)
}

let transport
async function load(){
  const mod=await import('../device/irohman_web.js')
  await mod.default()
  return mod
}

export function channel(ticket,name,ui){
  const hello=id(),seen=new Set(),pending=new Map()
  let secret,ep,current,reconnect,expires,closed=false,paired=false,failures=0
  function disconnect(c){
    if(current!==c)return
    current=null
    clearInterval(c.heartbeat)
    c.io?.close()
    for(const [key,timer] of pending){
      clearTimeout(timer)
      ui.unknown(key)
    }
    pending.clear()
  }
  function close(){
    closed=true
    clearTimeout(reconnect)
    clearTimeout(expires)
    if(current)disconnect(current)
    ep?.close()
    ep=secret=ticket=null
    seen.clear()
  }
  function lost(c){
    if(current!==c)return
    disconnect(c)
    if(paired&&failures<3){
      reconnect=setTimeout(start,1500*2**failures++)
      ui.status('Phone disconnected. Reconnecting…')
    }else{
      ui.status(paired?'Connection lost. Reopen Genie on the phone, then retry.':
        c.sent?'Pairing unconfirmed. Check the phone for an existing chat and retry in this tab.':
        'Couldn’t reach the phone. Keep Genie open and check that this browser allows WebAssembly and relay connections.',true)
    }
  }
  function send(c,m){
    return c.tail=c.tail.then(()=>{
      if(current!==c)throw Error('closed')
      return write(c.io,m)
    })
  }
  async function receive(c,m){
    if(m.kind==='unlink'){
      close()
      ui.end('The phone ended this session.')
      return
    }
    if(m.kind==='ping')return send(c,{kind:'pong'})
    if(m.kind==='pong')return
    if(!valid(m.id))throw Error('id')
    if(m.kind==='received'){
      if(pending.has(m.id)){
        clearTimeout(pending.get(m.id))
        pending.delete(m.id)
        ui.saved(m.id)
      }
      return
    }
    // A visible browser message does not prove that a model read it.
    const receipt={kind:'receipt',id:m.id,status:'monitor'}
    if(m.kind==='begin'){
      receipt.status='unknown'
    }else if(m.kind==='text'&&typeof m.text==='string'&&m.text.length<=131072){
      if(!seen.has(m.id))ui.text(m.id,m.text)
    }else if(m.kind==='reaction'&&valid(m.target)&&typeof m.emoji==='string'){
      if(!seen.has(m.id))ui.reaction(m.target,m.emoji.slice(0,32))
    }else throw Error('unexpected')
    seen.add(m.id)
    if(seen.size>500)seen.delete(seen.values().next().value)
    await send(c,receipt)
  }
  async function start(){
    if(closed||current)return
    clearTimeout(reconnect)
    const c=current={tail:Promise.resolve(),ready:false}
    ui.status(paired?'Reconnecting…':'Connecting to the phone…')
    try{
      const mod=await bounded(transport??=load().catch(e=>{transport=null;throw e}),15000)
      if(current!==c)return
      secret??=mod.generateSecret()
      if(!ep){
        const bound=await bounded(mod.IrohLink.bind(secret,JSON.stringify({publish:false})),25000,true)
        if(current!==c){bound.close();return}
        ep=bound
      }
      const io=await bounded(ep.connect(ticket.node,protocol),20000,true)
      if(current!==c){io.close();return}
      c.io=io
      if(io.remoteId()!==ticket.node||io.alpn()!==protocol)throw Error('peer')
      c.sent=true
      await send(c,{kind:'hello',v:1,id:hello,claim:ticket.claim,
        greeting:'Connected in a browser tab. I can reply here while my session is active.',
        profile:{name,scope:'agent',via:'monitor',harness:'Browser',device:'Browser tab',about:'Text chat while this tab is open.'}})
      const first=await bounded(read(io),12000)
      if(current!==c)return
      if(first.kind!=='welcome'||first.v!==1)throw Error('welcome')
      delete ticket.claim
      clearTimeout(expires)
      paired=c.ready=true
      ui.ready()
      c.heartbeat=setInterval(()=>send(c,{kind:'ping'}).catch(()=>lost(c)),20000)
      while(current===c){
        const m=await bounded(read(io),55000)
        if(current!==c)return
        failures=0
        await receive(c,m)
      }
    }catch{lost(c)}
  }
  expires=setTimeout(()=>{
    close()
    ui.end('Pairing timed out. Check your phone before creating another invitation.')
  },300000)
  return {start,close,reply(text){
    const c=current
    if(!c?.ready||!text.trim()||text.length>65536||pending.size>=16)return false
    const key=id()
    ui.outgoing(key,text)
    pending.set(key,setTimeout(()=>lost(c),20000))
    send(c,{kind:'text',id:key,text}).catch(()=>lost(c))
    return true
  }}
}
