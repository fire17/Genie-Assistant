import {invitation,channel} from './transport.js'

const $=id=>document.getElementById(id)
const rows=new Map()
let active
const permitted=window===top&&isSecureContext&&!location.search&&!location.hash&&
  (location.origin==='https://assistant.akeyo.io'||['localhost','127.0.0.1'].includes(location.hostname))&&
  typeof WebAssembly==='object'&&typeof WebSocket==='function'

function status(text,failed=false){
  $('status').textContent=text
  $('status').toggleAttribute('data-error',failed)
  $('retry').hidden=!failed||!active
  $('send').disabled=true
}
function reset(text){
  active?.close()
  active=null
  rows.clear()
  $('messages').replaceChildren()
  $('invite').value=$('name').value=$('reply').value=''
  $('connect').disabled=$('invite').disabled=!permitted
  $('chat').hidden=$('session').hidden=$('leave').hidden=true
  $('join').hidden=false
  status(text)
}
function add(key,text,mine){
  const log=$('messages')
  const stick=mine||log.scrollHeight-log.clientHeight-log.scrollTop<48
  const row=document.createElement('article'),label=document.createElement('small'),body=document.createElement('p')
  if(mine)row.className='mine'
  label.textContent=mine?'You · Sending…':'Phone'
  body.dir='auto'
  body.textContent=text
  row.append(label,body)
  if(!mine){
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
  log.append(row)
  rows.set(key,{row,label})
  if(rows.size>150){
    const oldest=rows.keys().next().value
    rows.get(oldest).row.remove()
    rows.delete(oldest)
  }
  if(stick)log.scrollTop=log.scrollHeight
}
function mark(key,text){
  const entry=rows.get(key)
  if(entry)entry.label.textContent='You · '+text
}
const ui={
  status,end:reset,
  ready(){
    status('Connected to phone')
    $('chat').hidden=$('reply').disabled=$('send').disabled=false
    $('reply').focus()
  },
  text:(key,text)=>add(key,text,false),
  outgoing:(key,text)=>add(key,text,true),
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

$('pair').onsubmit=e=>{
  e.preventDefault()
  if(!permitted||active)return
  const ticket=invitation($('invite').value)
  $('invite').value=''
  if(!ticket){
    status('Paste only the complete invitation line from Genie Chat.',true)
    $('invite').focus()
    return
  }
  const name=$('name').value.trim()||'Browser agent'
  $('name').value=''
  $('join').hidden=true
  $('leave').hidden=$('session').hidden=false
  active=channel(ticket,name,ui)
  active.start()
}
$('retry').onclick=()=>active?.start()
$('leave').onclick=()=>reset('Session ended. The chat history stays on the phone.')
$('composer').onsubmit=e=>{
  e.preventDefault()
  if(active?.reply($('reply').value)){
    $('reply').value=''
    $('reply').focus()
  }
}
$('reply').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault()
    $('composer').requestSubmit()
  }
}
addEventListener('pagehide',()=>reset('Session ended.'))
reset(permitted?'':'Open the original Genie browser page directly in a secure browser with WebAssembly and WebSockets.')
