// A message field is a signed display target, never an input/output port.
// The same projection follows the original nodes across chat providers.
const messageBarRegions={
 field:{
  role:'message field',selector:':is(#sendForm>#messageField,.chatBar>.chatField)',
  privateGeometry:true,partialEffect:true,decoration:4,parameters:{radius:['border-radius',6,24]},
  states:{focus:':has(:is(#sendForm>#messageField,.chatBar>.chatField) textarea:focus)',landscape:':is(#stage.landscape *)',rtl:':is(#stage[dir="rtl"] *)'},
  events:{
   historyScroll:scrollSource('history','#glass.thread #history,#agentPanel:not([hidden]) :is(.gcStream,.prStream)'),
   fieldFocus:visualEventSource('field','focusin',':is(#sendForm>#messageField,.chatBar>.chatField) textarea')
  }
 }
}
const messageBarVoice={
 title:'message bar',
 description:'Change only the appearance of the message field on this device. Never read, write or send text. '+
 'Use present with changes:{field:{radius:6..24}} or effect:{height:1..4,color:"#RRGGBB",curve:expression} inside field. '+
 'Curve uses x in [0,1], numbers and [sin,arg], [cos,arg], [abs,arg], [mul,a,b], [add,a,b], [sub,a,b] with output -1..1. '+
 'For a straight horizontal underline use numeric 0, e.g. changes:{field:{effect:{height:3,color:"#55eedd",curve:0}}}. '+
 'To switch events and keep shape and paint, update only during. To reshape and keep the trigger and paint, send only effect:{curve:expression}. '+
 'For conditions use when:[{if:test,set:{radius:12}}]. Use during:test alongside effect to gate just the drawing. '+
 'Tests: focus, landscape, rtl, ["all",a,b], ["any",a,b], ["not",a]. Only during supports ["recent","historyScroll",100..5000] and ["recent","fieldFocus",100..5000]. '+
 'catalog lists regions. inspect needs name. prepare stages changes, apply uses candidate. adjust takes delta. '+
 'Use the latest base revision. undo, redo, stock are local previews. For anything else use no_edit.'
}

// Only the placement adapter knows which chat implementation is mounted.
// Return DOM references to the host, never to the tool or to local storage.
function messageBarPlacement(target){
 const host=target?.parentElement||by('composeArea')
 const field=target?target.querySelector('textarea'):by('draft')
 const history=target?host.querySelector('.gcStream,.prStream'):by('history')
 const anchor=target?host.querySelector('.gcRule'):null
 if(!field||!host||(target&&!anchor))return null
 // Permit scrolling, but release voice before any link or playback click.
 return {host,field,anchor,keep:e=>e.target===field||
   (e.type==='pointerdown'&&history?.contains(e.target))}
}

// A local surface owns the grant, not the conversation. The model only gets
// a scoped view service. No text, destination or element geometry is included.
function localSurface({root,regions,placement,storage,title,saveTitle,l,surface,capable,granted,available,current}){
 let state=null,release,stored=null,source=null
 const supported=typeof structuredClone==='function'&&CSS.supports('selector(:has(*))')
 function read(){
  try{
   const raw=localStorage.getItem(storage)
   return raw&&raw.length<=8192?raw:null
  }catch{return null}
 }
 function install(authorized,signal){
  const view=openVisualSession({root,regions,authorized,signal,lifetime:1200000})
  if(stored){
   let result
   try{result=view.call(JSON.stringify({op:'present',base:0,changes:JSON.parse(stored)}))}
   catch{view.close();throw Error('invalid-style')}
   if(!result.applied){view.close();throw Error('invalid-style')}
  }
  return view
 }
 function restore(){
  release?.();release=null
  if(!stored||!supported)return
  let view
  try{
   view=install(()=>true,new AbortController().signal)
   release=view.freeze()
  }catch{view?.close();stored=null}
 }
 function close(){
  if(!state)return false
  const old=state
  state=null
  clearTimeout(old.timer)
  old.controller.abort()
  old.detach?.()
  old.row.remove()
  if(old.voice&&call?.visualCall===old.voice)stop()
  restore()
  return true
 }
 function leave(){
  // Saved appearance is shared. A pulse belongs only to its original room.
  if(!close())release?.resetEvents?.()
 }
 function open(target=null){
  const identity=current(target)
  if(state||!identity||document.hidden)return
  const mount=placement(target)
  if(!mount)return
  const {host,anchor,field,keep}=mount
  const controller=new AbortController(),{signal}=controller
  const row=node('div','rtInline'),status=node('span')
  row.setAttribute('data-visual-editor','');row.setAttribute('role','group');row.setAttribute('aria-label',title())
  status.setAttribute('role','status')
  const owner=state={controller,row,timer:setTimeout(close,1200000)}
  // Revoke even if a host destroys a room without a pointer or Back event.
  const visibility=new MutationObserver(()=>{
   if(state===owner&&(!row.isConnected||current(target)!==identity))close()
  })
  for(const node of [stage,root,target,host].filter(Boolean)){
   visibility.observe(node,{childList:true,attributeFilter:['hidden','inert','data-peer','class']})
  }
  signal.addEventListener('abort',()=>visibility.disconnect(),{once:true})
  const allowed=()=>state===owner&&!document.hidden&&current(target)===identity&&row.isConnected&&(!owner.voice||granted())
  function visit(command){
   if(!allowed())return {error:'expired'}
   const result=owner.view.call(JSON.stringify(command))
   if(result.applied){
    save.disabled=false
    // Confirm the active rule from the installed view. A model may stage
    // alternatives first, or undo to a version it did not author.
    const view=owner.view.snapshot()
    result.display=Object.entries(view).map(([region,part])=>({
     region,drawing:!!part.effect,during:part.during??null,conditions:part.when?.map(r=>r.if)
    }))
   }
   return result
  }
  function saveLocal(stock){
   if(!allowed())return
   try{
    if(read()!==source)throw Error('changed')
    const view=stock?{}:owner.view.snapshot()
    const next=Object.keys(view).length?JSON.stringify(view):null
    if(next)localStorage.setItem(storage,next)
    else localStorage.removeItem(storage)
    source=stored=next
    close()
   }catch{status.textContent=l('לא נשמר','Could not save')}
  }
  const cancel=btn('×','rtClose',close)
  cancel.setAttribute('aria-label',l('ביטול','Cancel'))
  const reset=btn(l('איפוס','Reset'),'rtReset',e=>{if(e.isTrusted)saveLocal(true)})
  const save=btn(saveTitle(),'rtPrimary rtKeep',e=>{if(e.isTrusted)saveLocal(false)})
  const mic=btn(l('דיבור','Speak'),'rtPrimary rtBegin',async e=>{
   if(!e.isTrusted||owner.voice||!allowed())return
   if(!available()){status.textContent=unavailable();return}
   stopNotePlayback()
   window.peerBubble?.pause()
   for(const media of host.querySelectorAll('audio,video'))if(!media.paused)media.pause()
   const voice=owner.voice={visualCall:(send,notify)=>visualVoiceTurns({
    surface,send,notify,allowed,finish:()=>{if(state===owner)close()},present:visit,
    preflight:input=>owner.view.preflight(input),
    context:()=>{
     const info=visit({op:'catalog'})
     if(info.error)return null
     return {revision:info.revision,direction:stage.dir==='rtl'?'rtl':'ltr',last:info.last,
      customized:info.customized,regions:owner.view.brief()}
    },
    failure:()=>notice(l('לא התקבלה תשובה','No response received'))
   })}
   mic.hidden=reset.hidden=true
   save.hidden=false
   status.textContent=l('המיקרופון פעיל','Microphone on')
   row.toggleAttribute('data-listening',true)
   let started=false
   try{started=await toggle('live',195,voice)}catch{}
   if(!started&&state===owner)close()
  })
  save.hidden=save.disabled=true
  mic.hidden=!available()
  reset.hidden=!stored
  const unavailable=()=>l('העריכה הקולית אינה זמינה כרגע','Voice editing is currently unavailable')
  status.textContent=mic.hidden?(stored?title():unavailable()):l('הקול נשלח לשירות. הטיוטה נשארת כאן.','Voice goes to the service. Your draft stays here.')
  row.append(cancel,status,reset,mic,save)
  if(anchor){
   anchor.after(row)
   owner.detach=mountLineSurface(stage,row,close,keep,anchor)
  }else host.prepend(row)
  release?.();release=null
  try{owner.view=install(allowed,signal)}catch{
   close()
   notice(l('לא ניתן להציג את העיצוב','Style unavailable'))
   return
  }
  // Every exit closes the grant synchronously, including hardware Back.
  for(const type of ['pagehide','genieRecordingInterrupted'])window.addEventListener(type,close,{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)close()},{signal})
  root.addEventListener('play',()=>{if(owner.voice)close()},{capture:true,signal})
  if(!anchor)for(const type of ['pointerdown','click'])stage.addEventListener(type,e=>{
   if(!row.contains(e.target)&&!keep(e))close()
  },{capture:true,signal})
  row.addEventListener('pointerdown',e=>{
   if(document.activeElement===field)e.preventDefault()
  },{signal})
  if(document.activeElement!==field)cancel.focus({preventScroll:true})
 }
 if(supported){
  source=stored=read()
  restore()
  window.addEventListener('storage',event=>{
   if(event.key!==null&&event.key!==storage)return
   source=stored=read()
   if(!close())restore()
  })
 }
 function attach(bar){
  if(!supported||(!stored&&!capable()))return
  const {anchor,field}=placement(bar)||{}
  if(!anchor||anchor.querySelector('.rtAccess'))return
  const control=btn('','rtAccess',e=>{if(e.isTrusted)open(bar)})
  control.setAttribute('aria-label',title())
  control.addEventListener('pointerdown',e=>{
   if(document.activeElement===field)e.preventDefault()
  })
  control.title=title()
  anchor.append(control)
 }
 return {close,leave,attach,showing:()=>!!state,options:()=>supported&&(stored||available())?[['agents',title(),()=>open()]]:[]}
}
