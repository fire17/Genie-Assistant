// Only deployment-owned transports. Configuration never contains executable code or account data.
export function endpoint(raw, scheme) {
  const url = new URL(raw)
  const local = url.hostname === '127.0.0.1' && globalThis.location?.hostname === url.hostname
  if (!(url.protocol === scheme + ':' || (local && url.protocol === scheme.slice(0,-1) + ':')) ||
      url.username || url.password || url.hash || url.search || !url.pathname.endsWith('/')) throw Error('route')
  return url.href
}

const domains = new Set(['chatgpt.com', 'auth.openai.com', 'api.openai.com'])
export function allowed({transport, port, name}) {
  return transport === 'tcp' && port === 443 && domains.has(name)
}

export function network(sdk, route, providers = {}) {
  const transport = Object.hasOwn(providers, route.kind) ? providers[route.kind] :
    route.kind === 'wisp' ? server => sdk.wispBackend(server) : null
  if (!transport) throw Error('route')
  const inner = transport(endpoint(route.server,'wss'))
  return sdk.policyBackend(inner, allowed, {connectByName: true})
}

const block = 4 * 1024 * 1024, size = 236127808
export function disk(data) {
  return {size: data.length, readOnly:true, read(off, views) {
    for(const v of views) {
      if(off < 0 || off + v.length > data.length) throw Error('range')
      v.set(data.subarray(off,off+v.length))
      off += v.length
    }
  }, write(){throw Error('read-only')}}
}

export async function mount(vm, asset) {
  const chunks = new Map()
  async function read(off, length) {
    if(off < 0 || length < 0 || length > 16 * 1024 * 1024) throw Error('range')
    const out = new Uint8Array(Math.min(length, Math.max(size-off,0)))
    for(let at=0;at<out.length;){
      const i=Math.floor(off/block), pos=off%block
      if(!chunks.has(i)){
        if(chunks.size>=4)chunks.delete(chunks.keys().next().value)
        chunks.set(i,asset('codex-'+i))
      }
      const bytes=await chunks.get(i)
      const n=Math.min(bytes.length-pos,out.length-at)
      if(n<=0)throw Error('range')
      out.set(bytes.subarray(pos,pos+n),at)
      at+=n; off+=n
    }
    return out
  }
  const check = p=>{if(p!=='/codex')throw Object.assign(Error('missing'),{code:'ENOENT'})}
  await vm.mount('/opt/bin',{
    getattr(p){if(p==='/')return {type:'dir'};check(p);return {type:'file',size,mode:0o555,version:1}},
    readdir:()=>[{name:'codex',type:'file'}],
    open(p){check(p);return {read}}
  },{readOnly:true})
}

export async function assets(base,pins) {
  const url=endpoint(base,'https')
  const cache=await globalThis.caches?.open('genie-codex-assets-v1').catch(()=>null)
  async function verify(response,length,hash){
    if(!response.ok||Number(response.headers.get('Content-Length'))>length||!response.body)throw Error('asset')
    const reader=response.body.getReader(),data=new Uint8Array(length)
    let n=0
    for(;;){
      const r=await reader.read()
      if(r.done)break
      if(n+r.value.byteLength>length){await reader.cancel();throw Error('size')}
      data.set(r.value,n);n+=r.value.byteLength
    }
    if(n!==length)throw Error('size')
    const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('')
    if(hash!==actual)throw Error('integrity')
    return data
  }
  return async name=>{
    if(!Object.hasOwn(pins,name))throw Error('missing')
    const [length,hash]=pins[name]
    const slot=new URL('./cache/'+hash,import.meta.url).href
    const cached=await cache?.match(slot).catch(()=>null)
    if(cached)try{return await verify(cached,length,hash)}catch{await cache.delete(slot).catch(()=>{})}
    const res=await fetch(new URL(name,url),{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(45000)})
    const verified=await verify(res,length,hash)
    await cache?.put(slot,new Response(verified)).catch(()=>{})
    return verified
  }
}

export async function boot(route,pins,stage) {
  if(!WebAssembly.Suspending || !WebAssembly.promising)throw Error('unsupported')
  const asset=await assets(route.assets,pins)
  // Unkernel's web and core modules are integrity checked before any import.
  // Resolve their one static dependency without granting the mirror script privileges.
  const js=source=>URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  const decode=bytes=>new TextDecoder().decode(bytes)
  stage('assets')
  const [core,web,kernel,image]=await Promise.all(['core.mjs','web.mjs','unkernel.wasm','alpine.erofs'].map(asset))
  const coreURL=js(core)
  const webURL=js(decode(web).replace('"./_chunks/core.mjs"',JSON.stringify(coreURL))
    .replaceAll('import.meta.url',JSON.stringify(import.meta.url)))
  let sdk
  try { sdk=await import(webURL) }
  finally { URL.revokeObjectURL(coreURL); URL.revokeObjectURL(webURL) }
  if(!(await sdk.checkSupport()).ok)throw Error('unsupported')
  stage('boot')
  const net=route.kind==='offline'?undefined:network(sdk,route)
  const vm=await sdk.createKernel({worker:false,kernel,distro:disk(image),net,memoryMiB:160,memoryFallbackMiB:[],cpus:1})
  try {
    await mount(vm,asset)
    stage('starting')
    const server=await vm.spawn('/opt/bin/codex',[
      '--listen','stdio://','-c','forced_login_method="chatgpt"','-c','analytics.enabled=false',
      '-c','check_for_update_on_startup=false','-c','web_search="disabled"','-c','sandbox_mode="read-only"',
      '-c','approval_policy="never"','-c','otel.log_user_prompt=false','-c','otel.log_agent_responses=false'
    ],{pty:false})
    await server.stderr.cancel()
    return {vm,server}
  } catch (error) { await vm.stop();throw error }
}
