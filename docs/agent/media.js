// Shared by the browser peer and the phone. One bounded stream in each direction.
;(()=>{
 const limit=64*1024*1024,chunk=49152
 const types=new Map(Object.entries({
  heif:'image/heif',heic:'image/heic',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',avif:'image/avif',
  mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',m4v:'video/mp4',
  mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',weba:'audio/webm',aac:'audio/aac'
 }))
 const allowed=new Set(types.values())
 function describe(name,mime,voice){
  const title=String(name||'Attachment').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069/\\]/g,' ').trim().slice(0,180)||'Attachment'
  const ext=title.split('.').pop().toLowerCase()
  const hinted=String(mime||'').split(';')[0].toLowerCase()
  let type=allowed.has(hinted)?hinted:types.get(ext)||'application/octet-stream'
  if(voice&&ext==='webm')type='audio/webm'
  if(voice&&ext==='mp4')type='audio/mp4'
  return {title,type,voice:voice===true&&type.startsWith('audio/')}
 }
 function begin(m){
  if(!Number.isSafeInteger(m.size)||m.size<1||m.size>limit)return null
  return {...describe(m.name,m.mime,m.voice),id:m.id,size:m.size,parts:[],bytes:0}
 }
 // Only after both endpoints advertise stream:1. The zero prefix cannot
 // be JSON. Bind each raw part to the existing 32-byte ASCII event ID.
 function pack(id,bytes){
  if(!/^[a-f0-9]{32}$/.test(id)||!bytes.length||bytes.length>chunk)throw Error('bad part')
  const payload=new Uint8Array(33+bytes.length)
  payload.set(new TextEncoder().encode(id),1)
  payload.set(bytes,33)
  return payload
 }
 function unpack(payload){
  if(payload.length<=33||payload.length>chunk+33||payload[0]!==0)throw Error('bad part')
  const id=String.fromCharCode(...payload.subarray(1,33))
  if(!/^[a-f0-9]{32}$/.test(id))throw Error('bad event')
  return {kind:'part',id,bytes:payload.subarray(33)}
 }
 function append(file,m){
  if(!file||m.id!==file.id)throw Error('unexpected part')
  let part=m.bytes
  if(!(part instanceof Uint8Array)){
   if(typeof m.data!=='string'||m.data.length>65536)throw Error('unexpected part')
   const s=atob(m.data)
   part=new Uint8Array(s.length)
   for(let i=0;i<s.length;i++)part[i]=s.charCodeAt(i)
  }
  if(!part.length||part.length!==Math.min(chunk,file.size-file.bytes))throw Error('bad part')
  file.bytes+=part.length
  file.parts.push(part)
  if(file.parts.length===64)file.parts=[new Blob(file.parts)]
 }
 function finish(file,m){
  if(!file||file.id!==m.id||file.bytes!==file.size)throw Error('incomplete')
  return new Blob(file.parts,{type:file.type})
 }
 function encode(bytes){
  let s=''
  for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(s)
 }
 // An ephemeral 48px square. Only fixed-size pixels go to the recipient,
 // never a remote URL, metadata or a separately decodable attachment.
 async function thumbnail(file){
  if(file.size<131072||!/^image\/(jpeg|png|webp|avif|heic|heif)$/.test(file.type)||
   typeof createImageBitmap!=='function')return
  let timer,expired=false
  try{
   const bitmap=await Promise.race([
    createImageBitmap(file).then(b=>{if(expired){b.close();return}return b}),
    new Promise(resolve=>{timer=setTimeout(resolve,700)})
   ])
   if(!bitmap)return
   try{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=48
    const context=canvas.getContext('2d'),side=Math.min(bitmap.width,bitmap.height)
    context.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,48,48)
    return encode(context.getImageData(0,0,48,48).data)
   }finally{bitmap.close()}
  }catch{}finally{expired=true;clearTimeout(timer)}
 }
 function receiving(before,file,t=(he,en)=>en){
  const root=before.parentElement
  if(!root)return
  let box=root.querySelector(':scope > .gcIncomingFile')
  if(!file){box?.remove();return}
  if(!box||box.eventID!==file.id){
   box?.remove()
   box=document.createElement('div')
   box.className='gcIncomingFile'
   box.eventID=file.id
   if(file.type.startsWith('image/')&&typeof file.preview==='string'&&file.preview.length===12288){
    try{
     const pixels=atob(file.preview)
     if(pixels.length===9216){
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=48
      const ctx=canvas.getContext('2d'),data=ctx.createImageData(48,48)
      for(let i=0;i<pixels.length;i++)data.data[i]=pixels.charCodeAt(i)
      ctx.putImageData(data,0,0);box.append(canvas)
     }
    }catch{}
   }
   const caption=document.createElement('bdi')
   caption.dir='auto';caption.textContent=file.title
   box.append(caption,document.createElement('span'))
   before.before(box)
  }
  const value=Math.floor(file.bytes*100/file.size)
  if(box.percent===value)return
  box.percent=value
  box.lastChild.textContent=value===100?t('בשמירה…','Saving…'):t('בקבלה','Receiving')+' '+value+'%'
 }
 function render(parent,blob,name,t=(he,en)=>en){
  const {title,type}=describe(name,blob.type,false)
  const url=URL.createObjectURL(blob.slice(0,blob.size,type))
  const kind=type.split('/')[0],box=document.createElement('div')
  box.className='genieMedia'
  let player,viewer
  function open(){
   if(viewer||!box.isConnected)return
   const panel=viewer=document.createElement('dialog')
   panel.className='geniePicture'
   panel.setAttribute('aria-label',title)
   const close=document.createElement('button'),image=document.createElement('img')
   close.type='button'
   close.textContent='×'
   close.setAttribute('aria-label',t('סגירה','Close'))
   image.alt=title
   image.src=url
   panel.append(image,link.cloneNode(true),close)
   panel.querySelector('a').hidden=false
   panel.onclick=e=>{if(e.target===close||e.target===panel)panel.close()}
   panel.onclose=()=>{panel.remove();viewer=null;if(box.isConnected)box.querySelector('button')?.focus({preventScroll:true})}
   parent.closest('#agentPanel,main').append(panel)
   panel.showModal()
  }
  if(allowed.has(type)){
   player=document.createElement(kind==='image'?'img':kind)
   if(kind==='image'){
    const button=document.createElement('button')
    button.type='button'
    button.className='waPreview waReady'
    button.setAttribute('aria-label',t('פתיחת תמונה','Open photo'))
    button.onclick=open
    player.className='waThumb'
    player.alt=title
    player.decoding='async'
    player.onload=()=>{
     const w=player.naturalWidth,h=player.naturalHeight
     if(w&&h)button.style.aspectRatio=w+'/'+h
    }
    button.append(player)
    box.append(button)
   }else{
    player.controls=true;player.preload='metadata';player.playsInline=true
    box.append(player)
   }
   player.addEventListener('error',()=>{
    const target=player.closest('button')||player
    target.hidden=true;link.hidden=false
    box.dataset.unavailable=''
    link.textContent=t('התצוגה המקדימה לא זמינה · ','Preview unavailable · ')+title
   },{once:true})
   player.src=url
  }
  const link=document.createElement('a')
  link.href=url
  link.download=types.has(title.split('.').pop().toLowerCase())||/\.(pdf|txt|csv|zip)$/i.test(title)?title:title+'.bin'
  link.textContent='↓ '+title+' · '+(blob.size<1048576?Math.ceil(blob.size/1024)+' KB':(blob.size/1048576).toFixed(1)+' MB')
  link.dir='auto'
  link.hidden=kind==='image'&&(parent.classList.contains('gcBubble')||!!parent.closest('#agentPanel'))
  box.append(link)
  parent.append(box)
  return {dispose(){
   if(viewer){viewer.onclose=null;viewer.close();viewer.remove();viewer=null}
   if(player){player.pause?.();player.removeAttribute('src');player.load?.()}
   URL.revokeObjectURL(url)
  }}
 }
 globalThis.GenieAgentFiles=Object.freeze({begin,append,finish,encode,render,chunk,limit,describe,pack,unpack,thumbnail,receiving})
})();
