import {setup} from './compose.js'
import {restore,remember,forget,persist,suspend} from './remember.js'
import {invitation,channel} from './transport.js?contact=2'

const contactAddress=()=>location.pathname==='/agent/index.html'&&/^#chat=([a-f0-9]{64})\.([0-9]{13})$/.exec(location.hash)
const address=contactAddress()
// The public address opens only a new conversation. Never show the legacy
// form or load a previously saved chat on that route.
const privateForm=document.getElementById('join')
const $=id=>document.getElementById(id)||privateForm.querySelector('#'+id)
if(address)privateForm.remove()
const rows=new Map()
const messages=$('messages')
let following=true
messages.addEventListener('scroll',()=>{
  following=messages.scrollHeight-messages.clientHeight-messages.scrollTop<48
},{passive:true})
// A photo's dimensions can arrive after the next message. Keep the bottom
// anchored only while the user is following it.
const sizes=new ResizeObserver(()=>{
  if(following)messages.scrollTop=messages.scrollHeight
})
let active,keep=false
function note(text){
  $('fileNote').textContent=text
  $('fileNote').hidden=!text
}
const composer=setup($,()=>active,note)
function editor(){
  const field=$('reply'),typing=!!field.value.trim()
  $('mic').hidden=typing
  $('send').hidden=!typing
  field.style.height='auto'
  field.style.height=Math.min(116,Math.max(40,field.scrollHeight))+'px'
}
function emojis(open){
  $('emojis').hidden=!open
  $('smile').setAttribute('aria-expanded',String(open))
}
$('reply').oninput=editor
$('reply').onfocus=()=>emojis(false)
$('smile').onclick=()=>emojis($('emojis').hidden)
for(const icon of ['👍','❤️','😂','🙏','🥰','😊','✨','🔥','💜','🤔','🎉','👋']){
  const button=document.createElement('button')
  button.type='button'
  button.textContent=icon
  button.onclick=()=>{
    const f=$('reply')
    f.setRangeText(icon,f.selectionStart,f.selectionEnd,'end')
    editor()
    f.focus()
  }
  $('emojis').append(button)
}
function commit(){
  if(!keep)return
  const data=[...rows.values()].map(r=>r.data)
  return persist(data).catch(()=>note('Could not save recent messages in this browser.'))
}
const permitted=window===top&&isSecureContext&&!location.search&&(!location.hash||!!address)&&
  (location.origin==='https://assistant.akeyo.io'||['localhost','127.0.0.1'].includes(location.hostname))&&
  typeof WebAssembly==='object'&&typeof WebSocket==='function'

function status(text,failed=false){
  $('status').textContent=text
  $('status').toggleAttribute('data-error',failed)
  $('retry').hidden=!failed||!active
  $('send').disabled=true
  composer.toggle(false)
}
function reset(text,leaving=false){
  composer.clear()
  note('')
  if(leaving&&!address)suspend()
  else if(keep)forget().catch(()=>status('Clear site data to finish removing this browser session.',true))
  keep=false
  $('remember').checked=false
  for(const entry of rows.values())entry.preview?.dispose()
  active?.close()
  active=null
  rows.clear()
  sizes.disconnect();following=true
  $('messages').replaceChildren()
  $('invite').value=$('name').value=$('reply').value=''
  editor()
  $('invite').disabled=!permitted||!!address
  $('chat').hidden=$('session').hidden=$('leave').hidden=true
  privateForm.hidden=!!address
  status(text)
}
function previous(saved){
  if(!saved.length)return
  // Keep earlier deliveries out of the live log and the agent's default
  // accessibility snapshot. Restore media players only on explicit expansion.
  const list=document.createElement('details'),label=document.createElement('summary')
  label.textContent='Earlier messages in this browser'
  list.append(label)
  $('messages').append(list)
  for(const r of saved)add(r.key,r.text,r.mine,r.blob,r.saved||'Previous delivery unconfirmed',list,r.at)
  list.ontoggle=()=>{
    following=!list.open
    for(const entry of rows.values()){
      if(!entry.data.blob||entry.row.parentNode!==list)continue
      if(list.open)entry.preview??=globalThis.GenieAgentFiles.render(entry.row,entry.data.blob,entry.data.text)
      else if(entry.preview){
        entry.preview.dispose()
        entry.preview=null
        entry.row.querySelector('.genieMedia')?.remove()
      }
    }
  }
}
function add(key,text,mine,blob,saved,earlier,savedAt){
  if(rows.has(key))return
  const log=$('messages')
  const stick=mine||log.scrollHeight-log.clientHeight-log.scrollTop<48
  const row=document.createElement('article'),label=document.createElement('small'),body=document.createElement('p')
  if(mine)row.className='mine'
  label.textContent=mine?'You · Sending…':'Phone'
  body.dir='auto'
  body.textContent=text
  const time=document.createElement('time')
  const at=savedAt||Date.now()
  time.dateTime=new Date(at).toISOString()
  time.textContent=new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',hour12:false})
  row.append(body)
  let preview
  if(saved&&mine)label.textContent='You · '+saved
  if(blob){
    body.remove()
    if(!earlier)preview=globalThis.GenieAgentFiles.render(row,blob,text)
  }
  if(!mine&&!blob){
    const copy=document.createElement('button')
    copy.type='button'
    copy.className='copy'
    copy.textContent='Copy'
    copy.setAttribute('aria-label','Copy phone message')
    copy.onclick=async()=>{
      try{
        await navigator.clipboard.writeText(text)
        copy.textContent='Copied'
      }catch{
        const selection=getSelection()
        selection.removeAllRanges()
        selection.selectAllChildren(body)
        copy.textContent='Selected'
      }
      setTimeout(()=>copy.textContent='Copy',2000)
    }
    row.prepend(copy)
  }
  row.append(time,label)
  row.classList.toggle('visual',!!row.querySelector('img,video'))
  if(mine&&saved==='Received by phone')row.dataset.received=''
  const target=earlier||log
  target.append(row)
  if(blob&&!earlier)sizes.observe(row)
  rows.set(key,{row,label,preview,data:{key,text,mine,blob,saved,at}})
  let bytes=[...rows.values()].reduce((sum,entry)=>sum+(entry.data.blob?.size||0),0)
  while(rows.size>150||bytes>128*1024*1024){
    const oldest=rows.keys().next().value
    bytes-=rows.get(oldest).data.blob?.size||0
    rows.get(oldest).preview?.dispose()
    sizes.unobserve(rows.get(oldest).row)
    const row=rows.get(oldest).row,group=row.parentNode
    row.remove()
    if(group?.tagName==='DETAILS'&&group.childElementCount===1)group.remove()
    rows.delete(oldest)
  }
  if(stick&&!earlier)log.scrollTop=log.scrollHeight
}
function mark(key,text){
  const entry=rows.get(key)
  if(!entry)return
  entry.label.textContent='You · '+text
  entry.data.saved=text
  entry.row.toggleAttribute('data-received',text==='Received by phone')
  commit()
}
const ui={
  status,end:reset,commit,
  stage(text){$('access').textContent=text},
  async ready(media,identity){
    const session=active
    if(keep){
      try{await remember(identity,()=>session===active)}
      catch{
        if(session!==active)return
        keep=false
        note('Could not remember this chat. Keep this tab open.')
      }
    }
    if(session!==active)return
    $('access').textContent=keep?'Remembered for up to 7 days on this browser. End session to remove it.':'Keep the tab open. An idle agent needs an active session to reply.'
    if(!media)note('Update Genie on the phone to send files from here. You can still receive them.')
    status('Connected to phone')
    $('leave').textContent='End session'
    composer.toggle(media)
    $('chat').hidden=$('reply').disabled=$('send').disabled=false
    editor()
    $('reply').focus({preventScroll:true})
  },
  text:(key,text,blob)=>add(key,text,false,blob),
  outgoing:(key,text,blob)=>{add(key,text,true,blob);commit()},
  receiving:file=>globalThis.GenieAgentFiles.receiving?.($('fileNote'),file),
  progress(key,value){
    const entry=rows.get(key)
    if(entry)entry.label.textContent=value===100?'Confirming…':value+'%'
  },
  declined:key=>mark(key,'File declined by phone'),
  reaction(key,emoji){
    const entry=rows.get(key)
    if(!entry)return
    entry.row.querySelector('bdi')?.remove()
    if(emoji){
      const reaction=document.createElement('bdi')
      reaction.textContent=emoji
      entry.row.append(reaction)
    }
  },
  unknown:key=>mark(key,'Delivery unconfirmed. Check the phone before resending.'),
  saved:key=>mark(key,'Received by phone')
}

// The agent already has the invitation. Start only on a complete entry
// into this form. Never inspect the clipboard, URL or another window.
function enteredTicket(){
  const line=$('invite').value.trim()
  return invitation(/^GC1-[A-Za-z0-9_-]{64}$/.test(line)?
    'Connect via https://assistant.akeyo.io/agent.txt '+line:line)
}
function joinOnEntry(event){
  if(!permitted||active||event.isComposing||$('invite').disabled)return
  if(enteredTicket())$('pair').requestSubmit()
}
for(const event of ['input','change','compositionend'])$('invite').addEventListener(event,joinOnEntry)
$('pair').onsubmit=e=>{
  e.preventDefault()
  if(!permitted||active||address)return
  const ticket=enteredTicket()
  $('invite').value=''
  if(!ticket){
    status('Enter the complete invitation from Genie Chat.',true)
    $('invite').focus()
    return
  }
  const name=$('name').value.trim()||'Browser agent'
  $('name').value=''
  keep=$('remember').checked
  launch(ticket,name)
}
function launch(ticket,name,saved){
  privateForm.hidden=true
  $('leave').hidden=$('session').hidden=false
  $('leave').textContent=saved?'End session':'Cancel request'
  $('access').textContent=address?'Opening a new chat with the phone…':saved?'Reopen Genie on the phone. Keep this tab open.':'Switch back to the invitation screen in Genie on the phone. Keep this tab open.'
  active=channel(ticket,name,ui,saved)
  active.start()
}
$('retry').onclick=()=>active?.start()
$('leave').onclick=()=>reset('Session ended. The chat history stays on the phone.')
$('composer').onsubmit=e=>{
  e.preventDefault()
  if(active?.reply($('reply').value)){
    $('reply').value=''
    editor()
    $('reply').focus()
  }
}
$('reply').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault()
    $('composer').requestSubmit()
  }
}
addEventListener('online',()=>active?.start())
document.addEventListener('visibilitychange',()=>active?.resume())
addEventListener('pagehide',()=>reset('Session ended.',true))
async function boot(){
  reset(permitted?'':'Open the original Genie browser page directly in a secure browser with WebAssembly and WebSockets.')
  if(!permitted)return
  if(address){
    // A link preview fetched by HTTP never sees the fragment. Prerendered
    // and hidden tabs wait for activation and cannot consume the offer.
    const openWhenVisible=()=>{
      if(document.prerendering||document.visibilityState!=='visible')return
      stopWaiting()
      if(!active&&contactAddress()?.[0]===address[0])launch({node:address[1],contact:address[2]},'Browser agent')
    }
    function stopWaiting(){
      document.removeEventListener('visibilitychange',openWhenVisible)
      document.removeEventListener('prerenderingchange',openWhenVisible)
      removeEventListener('pagehide',stopWaiting)
    }
    document.addEventListener('visibilitychange',openWhenVisible)
    document.addEventListener('prerenderingchange',openWhenVisible)
    addEventListener('pagehide',stopWaiting)
    openWhenVisible()
    return
  }
  $('invite').disabled=true
  try{
    const saved=await restore(()=>reset('Browser access expired. Use a fresh invitation.'))
    if(saved){
      keep=true
      launch({node:saved.node},saved.name,{secret:saved.secret,seen:saved.rows.map(r=>r.key)})
      previous(saved.rows)
      return
    }
  }catch{
    status('Saved chat unavailable. Check other open Genie tabs before pairing.',true)
  }
  $('invite').disabled=false
}
// Opening an address in an idle tab can be a fragment-only navigation.
addEventListener('hashchange',()=>{
  if(!active&&contactAddress()&&location.hash!==address?.[0])location.reload()
})
addEventListener('pageshow',event=>{if(event.persisted)boot()})
boot()
