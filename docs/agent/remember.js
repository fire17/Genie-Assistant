// Private browser opt-in. Store the browser endpoint after welcome only.
// A saved identity belongs to this origin and a single phone chat.
const marker='genie.browser.agent.v1'
const week=7*86400000
let db,record,release,expiry,expired
async function item(value){
  if(!db)db=await new Promise((ok,no)=>{
    const req=indexedDB.open(marker,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('room')
    req.onsuccess=()=>ok(req.result)
    req.onerror=()=>no(req.error)
  })
  return new Promise((ok,no)=>{
    const tx=db.transaction('room',value===undefined?'readonly':'readwrite'),table=tx.objectStore('room')
    const req=value===undefined?table.get('active'):value===null?table.clear():table.put(value,'active')
    tx.oncomplete=()=>ok(req.result)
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
    record=saved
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
  record.rows=rows
  await item(record)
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
