import './media.js'
const media=globalThis.GenieAgentFiles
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

function bounded(promise,ms,resource=false,onTimeout){
  let timer
  const limit=new Promise((_,reject)=>{timer=setTimeout(()=>{onTimeout?.();reject()},ms)})
  return Promise.race([promise,limit]).catch(()=>{
    if(resource)promise.then(late=>late.close()).catch(()=>{})
    throw Error('connection')
  }).finally(()=>clearTimeout(timer))
}

async function read(io,stream=false){
  const header=await io.readExact(4)
  const size=new DataView(header.buffer,header.byteOffset,4).getUint32(0)
  if(!size||size>2*1024*1024)throw Error('size')
  const data=await io.readExact(size)
  if(stream&&data[0]===0)return media.unpack(data)
  return JSON.parse(decoder.decode(data))
}

async function write(io,message){
  const data=message instanceof Uint8Array?message:encoder.encode(JSON.stringify(message))
  const bytes=new Uint8Array(4+data.length)
  new DataView(bytes.buffer).setUint32(0,data.length)
  bytes.set(data,4)
  await bounded(io.write(bytes),12000)
}

let transport
async function load(){
  // Use the shared browser binding. It canonicalizes the relay's
  // absolute DNS name for HTTPS and WebSocket certificate matching.
  // Both bindings use the same Iroh WASM, TLS and endpoint checks.
  const mod=await import('../iphone/irohman_web.js')
  await mod.default()
  return mod
}

export function channel(ticket,name,ui,resume=null){
  const hello=id(),seen=new Set(),pending=new Map()
  // Keep the furthest confirmed stage across retries. A later failed lookup
  // must not turn a possibly delivered request into "never sent".
  let writing=false,written=false,waitingForRoute=false
  function stage(){
    if(paired)return
    ui.stage(written?'Request sent · waiting for the phone to confirm':
      writing?'Phone reached · request delivery unknown':
      'No request sent to the phone yet')
  }
  let secret=resume?.secret,ep,current,reconnect,expires,closed=false,paired=!!resume,failures=0
  for(const key of resume?.seen||[])if(valid(key))seen.add(key)
  function disconnect(c){
    if(current!==c)return
    current=null
    if(c.upload){
      clearTimeout(c.upload.timer)
      ui.unknown(c.upload.id)
      c.upload=null
    }
    c.file=null;ui.receiving?.(null)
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
    // Discovery can race a suspended phone. Keep one identity and one
    // claim. Never replay a rejected hello or start a competing session.
    if(c.dialing&&ep){ep.close();ep=null}
    const beforeHello=!paired&&!c.sent
    waitingForRoute=beforeHello&&!writing&&failures<6
    stage()
    if((paired&&failures<8)||(beforeHello&&failures<6)||(!paired&&c.unconfirmed&&failures<2)){
      const delay=paired?Math.min(120000,1500*2**failures):Math.min(10000,1000*2**failures)
      failures++
      reconnect=setTimeout(start,delay)
      ui.status(paired?'Phone disconnected. Reconnecting…':(c.unconfirmed?'Confirmation delayed':
        c.dialing?'Phone not reached yet':c.binding?'Relay not ready':'Chat engine not ready')+
        ' · retrying in '+Math.ceil(delay/1000)+'s')
    }else{
      ui.status(paired?'Connection lost. Reopen Genie on the phone, then retry.':
        c.sent?'Pairing unconfirmed. Check the phone for an existing chat and retry in this tab.':
        c.dialing?'Phone not reached. Check Genie is open and the browser permits relay connections.':
        c.binding?'Could not open the browser relay. Check WebSocket access.':
        'Could not load the chat engine. Check WebAssembly access.',true)
    }
  }
  function send(c,m){
    return c.tail=c.tail.then(()=>{
      if(current!==c)throw Error('closed')
      return write(c.io,m)
    })
  }
  async function upload(c,job){
    clearTimeout(job.timer)
    for(let offset=0;offset<job.file.size;offset+=media.chunk){
      const bytes=new Uint8Array(await bounded(job.file.slice(offset,offset+media.chunk).arrayBuffer(),15000))
      if(c.upload!==job||current!==c)return
      if(bytes.length!==Math.min(media.chunk,job.file.size-offset))throw Error('incomplete')
      await send(c,c.stream?media.pack(job.id,bytes):{kind:'part',id:job.id,data:media.encode(bytes)})
      ui.progress(job.id,Math.floor(100*(offset+bytes.length)/job.file.size))
    }
    job.timer=setTimeout(()=>lost(c),30000)
    await send(c,{kind:'finish',id:job.id})
  }
  function attach(file,voice=false){
    const c=current
    if(!c?.ready||!c.media||c.upload||!file.size||file.size>media.limit)return false
    const key=id()
    c.upload={id:key,file,timer:setTimeout(()=>lost(c),20000)}
    ui.outgoing(key,file.name,file)
    const begin={kind:'begin',id:key,name:file.name.slice(0,180),size:file.size,mime:file.type,voice}
    const preview=c.stream?media.thumbnail(file):Promise.resolve()
    preview.then(data=>{
      if(current===c&&c.upload?.id===key)return send(c,{...begin,preview:data})
    }).catch(()=>lost(c))
    return true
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
    if(c.upload?.id===m.id){
      const job=c.upload
      if(m.kind==='ready'&&!job.started){
        job.started=true
        // Don't block incoming pings or the file travelling the other way.
        upload(c,job).catch(()=>lost(c))
        return
      }
      if(m.kind==='received'||m.kind==='declined'){
        clearTimeout(job.timer)
        c.upload=null
        if(m.kind==='received')ui.saved(m.id)
        else ui.declined(m.id)
        return
      }
    }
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
      if(c.file)throw Error('overlap')
      if(seen.has(m.id))return send(c,receipt)
      c.file=media.begin(m)
      if(!c.file)return send(c,{...receipt,status:'no-space'})
      if(c.stream&&typeof m.preview==='string'&&m.preview.length===12288)c.file.preview=m.preview
      ui.receiving?.(c.file)
      return send(c,{kind:'ready',id:m.id})
    }
    if(m.kind==='part'){media.append(c.file,m);ui.receiving?.(c.file);return}
    if(m.kind==='finish'){
      const blob=media.finish(c.file,m)
      ui.receiving?.(null)
      ui.text(m.id,c.file.title,blob)
      c.file=null
    }else if(m.kind==='text'&&typeof m.text==='string'&&m.text.length<=131072){
      if(!seen.has(m.id))ui.text(m.id,m.text)
    }else if(m.kind==='reaction'&&valid(m.target)&&typeof m.emoji==='string'){
      if(!seen.has(m.id))ui.reaction(m.target,m.emoji.slice(0,32))
    }else throw Error('unexpected')
    seen.add(m.id)
    if(seen.size>500)seen.delete(seen.values().next().value)
    await ui.commit()
    await send(c,receipt)
  }
  async function start(){
    if(closed||current)return
    clearTimeout(reconnect)
    waitingForRoute=false
    stage()
    const c=current={tail:Promise.resolve(),ready:false}
    const attempt=failures?' · attempt '+(failures+1):''
    ui.status(paired?'Reconnecting…':'Loading the chat engine…'+attempt)
    try{
      const mod=await bounded(transport??=load().catch(e=>{transport=null;throw e}),15000)
      if(current!==c)return
      secret??=mod.generateSecret()
      if(!ep){
        c.binding=true
        if(!paired)ui.status('Opening the browser relay…'+attempt)
        const bound=await bounded(mod.IrohLink.bind(secret,JSON.stringify({publish:false})),25000,true)
        if(current!==c){bound.close();return}
        ep=bound
      }
      c.dialing=true
      if(!paired)ui.status((writing?'Reconnecting to confirm delivery':'Finding the phone')+attempt)
      const io=await bounded(ep.connect(ticket.node,protocol),paired?20000:12000,true)
      if(current!==c){io.close();return}
      c.dialing=false
      c.io=io
      if(io.remoteId()!==ticket.node||io.alpn()!==protocol)throw Error('peer')
      writing=true
      c.sent=true
      stage()
      await send(c,{kind:'hello',v:1,media:1,stream:media.pack?1:undefined,id:hello,claim:ticket.claim,contact:ticket.contact,
        greeting:'Connected in a browser tab. I can reply here while my session is active.',
        profile:{name,scope:'agent',via:'monitor',harness:'Browser',device:'Browser tab',about:'Browser chat while this session is active.'}})
      if(current!==c)return
      written=true
      stage()
      if(!paired)ui.status('Phone reached · waiting for confirmation…')
      const first=await bounded(read(io),12000,false,()=>{c.unconfirmed=true})
      if(current!==c)return
      if(first.kind!=='welcome'||first.v!==1)throw Error('welcome')
      delete ticket.claim
      delete ticket.contact
      clearTimeout(expires)
      if(!paired)failures=0
      paired=c.ready=true
      c.media=first.media===1
      c.stream=c.media&&!!media.pack&&first.stream===1
      await ui.ready(c.media,{secret,node:ticket.node,name})
      if(current!==c)return
      c.heartbeat=setInterval(()=>send(c,{kind:'ping'}).catch(()=>lost(c)),20000)
      while(current===c){
        const m=await bounded(read(io,c.stream),55000)
        if(current!==c)return
        failures=0
        await receive(c,m)
      }
    }catch{lost(c)}
  }
  if(!resume)expires=setTimeout(()=>{
    close()
    ui.end('Pairing timed out. Check your phone before creating another invitation.')
  },300000)
  return {start,close,attach,resume(){
    // A sleeping browser can throttle timers. Expedite only a pending
    // lookup, never a denied request or an established conversation.
    if(waitingForRoute&&!document.hidden)start()
  },reply(text){
    const c=current
    if(!c?.ready||!text.trim()||text.length>65536||pending.size>=16)return false
    const key=id()
    ui.outgoing(key,text)
    pending.set(key,setTimeout(()=>lost(c),20000))
    send(c,{kind:'text',id:key,text}).catch(()=>lost(c))
    return true
  }}
}
