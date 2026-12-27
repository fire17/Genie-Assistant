export function setup($,getChannel,note){
  const media=globalThis.GenieAgentFiles
  let file,voice,preview,capture,enabled=false,epoch=0
  const stop=stream=>stream?.getTracks().forEach(t=>t.stop())
  function toggle(canSend){
    enabled=canSend
    $('camera').disabled=$('attach').disabled=$('share').disabled=!enabled
    $('mic').disabled=!enabled||!navigator.mediaDevices?.getUserMedia||!globalThis.MediaRecorder
  }
  function clear(){
    ++epoch
    if(capture){
      const old=capture
      capture=null
      clearInterval(old.clock)
      if(old.rec.state!=='inactive')old.rec.stop()
      stop(old.stream)
    }
    preview?.dispose()
    preview=file=null
    $('pick').value=$('cameraFile').value=''
    $('emojis').hidden=true
    $('smile').setAttribute('aria-expanded','false')
    $('draft').replaceChildren()
    $('preview').hidden=$('capture').hidden=true
    $('composer').hidden=false
  }
  function review(next,recording=false){
    clear()
    if(!next?.size||next.size>media.limit){note('Choose a nonempty file up to 64 MB.');return}
    file=next
    voice=recording
    $('composer').hidden=true
    $('preview').hidden=false
    $('share').textContent=voice?'Send voice note':'Send file'
    preview=media.render($('draft'),file,file.name)
    note('')
  }
  $('attach').onclick=()=>$('pick').click()
  $('camera').onclick=()=>$('cameraFile').click()
  for(const id of ['pick','cameraFile'])$(id).onchange=()=>{
    if(enabled&&$(id).files.length)review($(id).files[0])
  }
  $('reply').addEventListener('paste',e=>{
    const item=e.clipboardData?.files?.[0]
    if(enabled&&item){e.preventDefault();review(item)}
  })
  $('discard').onclick=$('cancelRecord').onclick=clear
  $('share').onclick=()=>{
    if(file&&getChannel()?.attach(file,voice)){clear();note('')}
    else note('Wait for the current transfer or reconnect to send this file.')
  }
  $('finishRecord').onclick=()=>{
    if(capture?.rec.state==='recording')capture.rec.stop()
  }
  $('mic').onclick=async()=>{
    const token=++epoch
    let stream
    try{
      $('mic').disabled=true
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(epoch!==token||!enabled||document.hidden||file){stop(stream);return}
      const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t))
      const rec=new MediaRecorder(stream,mime?{mimeType:mime}:{}),chunks=[]
      const start=Date.now(),state=capture={rec,stream}
      $('composer').hidden=true
      $('capture').hidden=false
      $('elapsed').textContent='Recording…'
      state.clock=setInterval(()=>{
        const seconds=Math.floor((Date.now()-start)/1000)
        $('elapsed').textContent='● '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
        if(seconds>=600&&rec.state==='recording')rec.stop()
      },500)
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
      rec.onerror=()=>{if(capture===state){clear();note('Could not record audio on this browser.')}}
      rec.onstop=()=>{
        stop(stream)
        if(capture!==state)return
        const type=rec.mimeType||chunks[0]?.type||'audio/webm'
        const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm'
        review(new File(chunks,'Voice.'+ext,{type}),true)
      }
      rec.start(1000)
    }catch{
      stop(stream)
      if(epoch===token){clear();note('Microphone unavailable. You can attach an audio file.')}
    }finally{toggle(enabled)}
  }
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return
    ++epoch
    if(capture?.rec.state==='recording')capture.rec.stop()
  })
  return {clear,toggle}
}
