// Private browser opt-in. Store the browser endpoint after welcome only.
// A saved identity belongs to this origin and a single phone chat.
const marker='genie.browser.agent.v1'
const week=7*86400000
let db,record,release,expiry,expired
// Save attachment bytes once, atomically with their messages. This also
// avoids WebKit stores that reject File/Blob values in a transaction.
const cached=new WeakMap()
let writes=Promise.resolve()
async function item(value,files){
  if(!db)db=await new Promise((ok,no)=>{
    const req=indexedDB.open(marker,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('room')
    req.onsuccess=()=>ok(req.result)
    req.onerror=()=>no(req.error)
  })
  return new Promise((ok,no)=>{
    const tx=db.transaction('room',value===undefined?'readonly':'readwrite'),table=tx.objectStore('room')
    const req=value===undefined?table.get('active'):value===null?table.clear():table.put(value,'active')
    if(value===undefined)req.onsuccess=()=>{
      if(!(req.result?.until>Date.now()))return
      for(const row of req.result.rows||[]){
        if(row.blob!==true)continue
        const media=table.get(['media',row.key])
        media.onsuccess=()=>{
          delete row.blob
          if(!(media.result?.bytes instanceof ArrayBuffer))return
          row.blob=new Blob([media.result.bytes],{type:media.result.type})
          cached.set(row.blob,row.key)
        }
      }
    }
    if(files){
      const retained=new Set(value.rows.filter(r=>r.blob).map(r=>r.key))
      const prior=table.getAllKeys()
      prior.onsuccess=()=>{
        for(const k of prior.result)if(Array.isArray(k)&&!retained.has(k[1]))table.delete(k)
      }
      for(const {key,bytes,blob} of files)table.put({type:blob.type,bytes},['media',key])
    }
    tx.oncomplete=()=>{
      for(const f of files||[])cached.set(f.blob,f.key)
      ok(req.result)
    }
    tx.onabort=()=>no(tx.error)
  })
}
async function acquire(){
  if(release)return true
  if(!navigator.locks)return false
  return new Promise((ok,no)=>navigator.locks.request(marker,{ifAvailable:true},lock=>{
    if(!lock){ok(false);return}
    return new Promise(finish=>{release=finish;ok(true)})
  }).catch(no))
}
function unlock(){release?.();release=null}
function arm(){
  clearTimeout(expiry)
  expiry=setTimeout(()=>expired(),Math.max(0,record.until-Date.now()))
}
export async function restore(onExpire){
  expired=onExpire
  if(!localStorage.getItem(marker))return
  if(!await acquire())throw Error('busy')
  const saved=await item()
  if(saved&&saved.until>Date.now()&&saved.until<=Date.now()+week&&
     /^[a-f0-9]{64}$/.test(saved.secret)&&/^[a-f0-9]{64}$/.test(saved.node)&&Array.isArray(saved.rows)){
    record={...saved,rows:[]}
    arm()
    return saved
  }
  await forget()
}
export async function remember({secret,node,name},current){
  if(record)return
  if(!await acquire())throw Error('busy')
  const owner=release
  try{
    if(!current()||localStorage.getItem(marker))throw Error('busy')
    const saved={node,secret,name,until:Date.now()+week,rows:[]}
    // Don't write a private identity if storage is disabled. A marker
    // without a matching database row is safely cleared on the next visit.
    localStorage.setItem(marker,'1')
    await item(saved)
    if(!current()||release!==owner)return
    record=saved
    arm()
  }catch(error){
    if(release===owner)unlock()
    throw error
  }
}
export async function persist(rows){
  if(!record)return
  if(record.until<=Date.now()){expired();return}
  const owner=record
  const save=writes.then(async()=>{
    if(record!==owner)return
    const files=[]
    for(const {key,blob} of rows){
      if(blob&&cached.get(blob)!==key)files.push({key,blob,bytes:await blob.arrayBuffer()})
    }
    if(record!==owner)return
    const data=rows.map(row=>row.blob?{...row,blob:true}:row)
    await item({...owner,rows:data},files)
  })
  writes=save.catch(()=>{})
  await save
}
export function suspend(){
  record=null
  clearTimeout(expiry)
  unlock()
}
export async function forget(){
  clearTimeout(expiry)
  if(!release)return
  record=null
  try{await item(null);localStorage.removeItem(marker)}
  finally{unlock()}
}
