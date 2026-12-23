// A message field is a signed display target, never an input/output port.
// The same projection follows the original nodes across chat providers.
const messageBarRegions={
 field:{
  role:'message field',textTarget:':is(#sendForm>#messageField,.chatBar>.chatField) > textarea:is(#draft,.chatDraft)',selector:':is(#sendForm>#messageField,.chatBar>.chatField)',
  privateGeometry:true,observeStyle:true,partialEffect:true,decoration:4,parameters:{radius:['border-radius',6,24]},
  states:{focus:':has(:is(#sendForm>#messageField,.chatBar>.chatField) textarea:focus)',landscape:':is(#stage.landscape *)',rtl:':is(#stage[dir="rtl"] *)'},
  events:{
   historyScroll:scrollSource('history','#glass.thread #history,#agentPanel:not([hidden]) :is(.gcStream,.prStream)'),
   fieldBlur:visualEventSource('blur','focusout',':is(#sendForm>#messageField,.chatBar>.chatField) textarea'),
   fieldFocus:visualEventSource('field','focusin',':is(#sendForm>#messageField,.chatBar>.chatField) textarea')
  }
 }
}
const messageBarVoice={
 title:'message bar',
 description:'Message field only. Never read, write or send text. field.radius=6..24. field.effect={height:1..4,color:"#RRGGBB",curve:expression}, x in [0,1]. Straight underline: curve 0. '+
 'Gate effect with during, use when for radius. Tests: focus, landscape, rtl. historyScroll=browse earlier messages, fieldFocus=enter field, fieldBlur=leave.'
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
 return {host,field,anchor,keep:e=>e.target===field||e.target.closest?.('.rtShortcut')?.previousElementSibling===field||
   (e.type==='pointerdown'&&history?.contains(e.target))}
}

// Session-local switch in the existing Magic Line. The untrusted peer and
// saved designs never receive this object. The model cannot turn it on.
function appUseControls({root,host,field,owner,view,allowed,l,notice,personalLocks}){
 const lifetime=new AbortController()
 const {signal}=lifetime,doc=root.ownerDocument
 let lease,enabled=false
 const toggle=doc.createElement('button')
 toggle.type='button'
 toggle.className='rtUse'
 toggle.setAttribute('aria-pressed','false')
 toggle.setAttribute('data-visual-editor','')
 toggle.textContent=l('פעולות','Actions')
 // The pressed state is the visible and accessible acknowledgement.
 // Keep the list clear when the owner is following a live indication.
 const description=field?l('פעולות מקומיות לשיחה זו. הזזת הסמן דורשת נגיעה.','Local controls for this session. Cursor moves require a tap.'):
  l('פעולות מקומיות לשיחה זו','Local controls for this session')
 toggle.title=description
 toggle.setAttribute('aria-description',description)
 const takeover=()=>owner.driver?.supersede()
 function review(edge,confirm){
  const button=doc.createElement('button')
  button.className='rtConfirmLocal'
  button.type='button'
  button.setAttribute('data-visual-editor','')
  button.textContent=edge==='start'?l('אישור הזזת הסמן להתחלה','Move cursor to start'):l('אישור הזזת הסמן לסוף','Move cursor to end')
  let press
  const hit=e=>e.isTrusted&&button.isConnected&&e.target===button&&doc.elementFromPoint(e.clientX,e.clientY)===button
  button.onpointerdown=e=>{
   press=null
   if(!hit(e)||!e.isPrimary||e.button!==0)return
   e.preventDefault()
   press={id:e.pointerId,until:performance.now()+1800}
  }
  button.onpointercancel=()=>{press=null}
  button.onpointerup=e=>{
   if(press&&press.id===e.pointerId&&hit(e))press.released=true
   else press=null
  }
  button.onclick=e=>{
   const p=press
   press=null
   if(!p?.released||performance.now()>p.until||!hit(e)||!enabled||signal.aborted)return
   const ok=confirm()
   takeover()
   notice(ok?l('הסמן הוזז','Cursor moved'):l('הפעולה פגה','Action expired'))
  }
  toggle.after(button)
  return ()=>{button.remove();press=null}
 }
 toggle.onpointerdown=e=>{if(field===doc.activeElement)e.preventDefault()}
 toggle.onclick=e=>{
  if(!e.isTrusted||!allowed()||!toggle.isConnected||signal.aborted)return
  if(!enabled&&owner.driver?.beginActions)owner.driver.beginActions()
  else takeover()
  lease?.close()
  enabled=!enabled
  toggle.setAttribute('aria-pressed',String(enabled))
  lease=enabled?localAppActions.open({root,field,authorized:()=>enabled&&allowed()&&
    toggle.isConnected&&!root.hasAttribute('data-visual-picking'),expose:node=>view()?.expose(node),
    syncLocks:personalLocks.flush,
    revision:()=>view()?.call('{"op":"catalog"}')?.revision,review,takeover,signal}):null
 }
 host.append(toggle)
 return {
  offer:base=>lease?.offer(base)||[],
  resume:base=>lease?.resume(base)||[],
  run:packet=>lease?.run(packet),
  current:()=>lease?.current(),
  cancel:()=>lease?.cancel(),
  close(){enabled=false;lifetime.abort();toggle.remove();lease=null}
 }
}

// A host may advertise one versioned control on a trusted semantic region.
// The pure packet describes when to offer it, never how to invoke it.
// Resolve handlers only during a local gesture, outside the voice session.
function visualControlPort(l) {
 const edges={
  caretStart:{label:l('לתחילת הטקסט','Start of text'),path:'M5 5v14M18 6l-6 6 6 6',
   run:field=>field.setSelectionRange(0,0)},
  // The browser clamps to the final offset. Do not read the value or its length.
  caretEnd:{label:l('לסוף הטקסט','End of text'),path:'M19 5v14M6 6l6 6-6 6',
   run:field=>field.setSelectionRange(2147483647,2147483647)}
 }
 return {
  describe:region=>region.textTarget?{version:1,actions:Object.keys(edges),activation:'local-gesture'}:null,
  attach:(root,guard)=>mountVisualControl(root,guard,edges)
 }
}

// No content or invocation result is returned. The host alone supplies every
// target, icon, localized accessible name and command. One listener group per
// active surface, none for staged alternatives, inactive views or empty roots.
function mountVisualControl(root,guard,registry) {
 const lifetime=new AbortController(),signal=lifetime.signal,doc=root.ownerDocument
 let current,button,field,down,composing
 const listen=(type,fn)=>root.addEventListener(type,fn,{capture:true,signal})
 function detach(){
  button?.remove()
  button=field=down=undefined
 }
 function accepts(node){
  return current&&root.isConnected&&node?.isConnected&&root.contains(node)&&
    node.matches(current.target)&&!node.closest('[hidden],[inert],[data-visual-private],[data-auth],[data-app-protected],[data-private]')&&!node.matches(':disabled,:read-only')
 }
 function bind(node){
  if(!accepts(node)){detach();return}
  if(node===field&&button?.isConnected)return
  detach()
  const command=registry[current.action]
  const el=doc.createElement('button')
  el.type='button'
  el.className='rtShortcut'
  el.setAttribute('data-visual-editor','')
  el.setAttribute('aria-label',command.label)
  el.title=command.label
  el.disabled=composing===node
  const ns='http://www.w3.org/2000/svg'
  const icon=doc.createElementNS(ns,'svg'),path=doc.createElementNS(ns,'path')
  icon.setAttribute('viewBox','0 0 24 24')
  icon.setAttribute('aria-hidden','true')
  path.setAttribute('d',command.path)
  icon.append(path)
  el.append(icon)
  el.addEventListener('pointerdown',e=>{
   if(e.isTrusted&&e.isPrimary&&e.button===0&&button===el)down={el,current}
   e.preventDefault()
   e.stopPropagation()
  })
  el.addEventListener('pointercancel',()=>{down=undefined})
  el.addEventListener('click',e=>{
   e.preventDefault()
   e.stopPropagation()
   const token=down
   down=undefined
   if(!e.isTrusted||e.detail&&(!token||token.el!==el||token.current!==current))return
   const valid=()=>!signal.aborted&&button===el&&field===node&&accepts(node)&&
    !doc.hidden&&composing!==node&&el.isConnected&&!el.disabled&&el.previousElementSibling===node&&
    root.matches(current.condition)&&el.getClientRects().length>0&&node.getClientRects().length>0
   if(!valid()||doc.activeElement!==node&&doc.activeElement!==el)return
   try{
    guard?.()
    if(doc.activeElement===el)node.focus({preventScroll:true})
    if(doc.activeElement===node&&valid())command.run(node)
   }catch{detach()}
  })
  node.after(el)
  field=node
  button=el
 }
 listen('focusin',e=>{if(e.target!==button)bind(e.target)})
 listen('focusout',e=>{
  if((e.target===button||e.target===field)&&e.relatedTarget!==field&&e.relatedTarget!==button)detach()
 })
 listen('compositionstart',e=>{
  if(e.target===field){composing=field;down=undefined;button.disabled=true}
 })
 listen('compositionend',e=>{
  if(e.target===composing){composing=undefined;if(field===e.target)button.disabled=false}
 })
 doc.addEventListener('visibilitychange',()=>{
  if(doc.hidden)detach()
  else bind(doc.activeElement)
 },{signal})
 return {
  swap(next){
   down=undefined
   if(next.action!==current?.action||next.target!==current?.target)detach()
   current=next
   bind(doc.activeElement)
  },
  freeze(){guard=null;down=undefined},
  reset(){detach();composing=undefined},
  close(){lifetime.abort();detach();current=guard=composing=undefined}
 }
}

// A surface can opt in to local comparison. The host owns the labels, the
// physical gesture and its short-lived revision. Only a model-authored
// presentation recipe can change. These controls never dispatch app actions.
function visualChoices(parent,l,select){
 let strip,revision,pressed
 function clear(){
  strip?.remove()
  strip=pressed=revision=undefined
 }
 function update(result){
  if(!result.comparison){clear();return}
  const {count,selected}=result.comparison
  if(!strip||strip.childElementCount!==count+1){
   clear()
   strip=document.createElement('div')
   strip.className='rtVariants'
   strip.setAttribute('role','group')
   strip.setAttribute('aria-label',l('השוואה חיה','Live comparison'))
   for(let i=0;i<=count;i++){
    const button=document.createElement('button')
    button.type='button'
    button.textContent=i?String(i):l('מקור','Original')
    button.setAttribute('aria-label',i?l('חלופה ','Option ')+i:button.textContent)
    button.addEventListener('pointerdown',event=>{
     if(!event.isTrusted||!event.isPrimary)return
     pressed={button,revision}
     event.preventDefault()
    })
    button.addEventListener('pointercancel',()=>{pressed=undefined})
    button.addEventListener('click',event=>{
     if(!event.isTrusted||button.parentElement!==strip||!button.isConnected)return
     const down=pressed
     pressed=undefined
     if(event.detail&&(!down||down.button!==button||down.revision!==revision))return
     if(button.getAttribute('aria-pressed')!=='true')select({op:'choose',choice:i,base:revision})
    })
    strip.append(button)
   }
   parent.append(strip)
  }
  revision=result.revision
  Array.from(strip.children).forEach((button,i)=>button.setAttribute('aria-pressed',String(i===selected)))
 }
 return {update,clear}
}

// Claim a route, not an element. A redraw on the same route keeps the
// renderer and event graph. Leaving it revokes both before a new grant.
function visualPages({route,allowed,keep,host,l,granted,available,capable,bindLineHold}){
 let current,access
 const speech={
  semantic:true,title:'current screen',
  description:'Current screen only. No content, identities or record values. Screen event browse means scrolling the visible list. An overview never changes the host filter.'
 }
 function dispose(){
  const old=current
  current=null
  access?.remove();access=null
  old?.grant.destroy()
 }
 function sync(){
  const active=route()
  if(!active){dispose();return}
  const {key,root,collection}=active
  if(current?.key===key&&current.root===root)return
  dispose()
  const identity={root,key}
  const valid=()=>{
   const now=route()
   return current===identity&&now?.root===root&&now.key===key&&allowed()?identity:null
  }
  const title=()=>l('התאמה בקול','Adapt with voice')
  const grant=localSurface({
   root,collection,storage:'genie.ui.page.v1.'+key,placement:()=>({host,keep,line:true,field:root.querySelector(':scope > form.newEntry input')}),l,
   title,saveTitle:()=>l('שמירה','Save'),surface:speech,capable,granted,available,current:valid,
   indicatorInputs:{events:{browse:scrollSource('browse','.pageList')}}
  })
  current=Object.assign(identity,{grant,valid})
  access=btn('✧','rtPageAccess',e=>{
   if(e.isTrusted&&valid()&&!stage.hasAttribute('data-line-surface'))grant.open()
  })
  access.addEventListener('pointerdown',event=>{
   if(document.activeElement===root.querySelector(':scope > form.newEntry input'))event.preventDefault()
  })
  access.setAttribute('aria-label',title())
  access.setAttribute('data-visual-editor','')
  access.title=title()
  access.hidden=!capable()&&!grant.hasStyle()
  bindLineHold(access)
  stage.append(access)
 }
 return {sync,lineTarget:()=>current?.valid()||null,speak:(target,e)=>{
  if(target&&current?.valid()===target)current.grant.open(null,e)
 },close:()=>current?.grant.close()||false,showing:()=>!!current?.grant.showing()}
}

// A local surface owns the grant, not the conversation. The model only gets
// a scoped view service. No text, destination or element geometry is included.
function localSurface({root,regions,placement,storage,title,saveTitle,l,surface,capable,granted,available,current,indicatorInputs=null,collection=null}){
 const personalLocks=visualLocks(root,storage)
 let state=null,release,stored=null,source=null
 const lifetime=new AbortController()
 const supported=typeof structuredClone==='function'&&CSS.supports('selector(:has(*))')
 function read(){
  try{
   const raw=localStorage.getItem(storage)
   return raw&&raw.length<=8192?raw:null
  }catch{return null}
 }
 function install(authorized,signal,allowCompare=false,nodeRoot=root,selectLocal=null){
  const saved=stored?JSON.parse(stored):{}
  const strips=indicatorInputs&&visualStrips.session(saved)
  const view=openVisualSession({root,regions,authorized,signal,allowCompare,indicatorInputs:strips?{...indicatorInputs,strips}:indicatorInputs,collection,
   nodeRoot,selectLocal,restoreKeys:Object.keys(strips?strips.initial:saved),
   port:indicatorInputs?null:visualControlPort(l),lifetime:1200000})
  if(stored){
   let result
   try{result=view.call(JSON.stringify({op:'present',base:0,changes:strips?strips.initial:saved}))}
   catch{view.close();throw Error('invalid-style')}
   if(!result.applied){view.close();throw Error('invalid-style')}
  }
  if(strips)view.localDesign=()=>strips.save(view.snapshot())
  return view
 }
 function restore(){
  release?.();release=null
  if(!stored||!supported||lifetime.signal.aborted)return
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
  old.use?.close()
  old.controller.abort()
  old.detach?.()
  const restoreFocus=old.row.contains(document.activeElement)&&old.focus?.isConnected&&
   !document.hidden&&!lifetime.signal.aborted&&current(null)
  old.row.remove()
  if(restoreFocus)old.focus.focus({preventScroll:true})
  if(old.voice&&call?.visualCall===old.voice)stop()
  if(!old.kept)restore()
  return true
 }
 function leave(){
  // Saved appearance is shared. A pulse belongs only to its original room.
  if(!close())release?.resetEvents?.()
 }
 function open(target=null,gesture=null){
  const identity=current(target)
  if(state||!identity||document.hidden||lifetime.signal.aborted)return
  const mount=placement(target)
  if(!mount)return
  const {host,anchor,field,keep,line}=mount
  // Page forms are focus anchors. Only a message-bar grant is field-scoped.
  const nodeRoot=line?root:field?.parentElement||root
  const controller=new AbortController(),{signal}=controller
  const row=node('div','rtInline'),status=node('span')
  row.setAttribute('data-visual-editor','');row.setAttribute('role','group');row.setAttribute('aria-label',title())
  status.setAttribute('role','status')
  const owner=state={controller,row,focus:line?document.activeElement:null,timer:setTimeout(close,1200000)}
  // Revoke even if a host destroys a room without a pointer or Back event.
  const visibility=new MutationObserver(()=>{
   if(state===owner&&(!row.isConnected||current(target)!==identity))close()
  })
  for(const node of [stage,root,target,host].filter(Boolean)){
   visibility.observe(node,{childList:true,attributeFilter:['hidden','inert','data-peer','data-page','data-ringing','class']})
  }
  signal.addEventListener('abort',()=>visibility.disconnect(),{once:true})
  const allowed=()=>state===owner&&!document.hidden&&current(target)===identity&&row.isConnected&&(!owner.voice||granted())
  const choices=visualChoices(row,l,command=>{
   if(!owner.voice||!allowed())return
   if(visit(command).applied)owner.driver?.supersede()
   else if(allowed())status.textContent=l('לא ניתן לעבור לחלופה','Could not switch view')
  })
  function visit(command){
   if(!allowed())return {error:'expired'}
   const result=owner.view.call(JSON.stringify(command),!!owner.voice)
   if(result.applied){
    save.disabled=!!result.previewOnly
    // Confirm the active rule from the installed view. A model may stage
    // alternatives first, or undo to a version it did not author.
    result.display=owner.view.display()
    choices.update(result)
   }
   return result
  }
  function saveLocal(stock){
   if(!allowed())return
   try{
    if(read()!==source)throw Error('changed')
    const view=stock?{}:owner.view.localDesign?.()??owner.view.snapshot()
    const next=Object.keys(view).length?JSON.stringify(view):null
    if(next?.length>8192)throw Error('too-large')
    if(next)localStorage.setItem(storage,next)
    else localStorage.removeItem(storage)
    source=stored=next
    // Keep the actual live projection and ordered event progress, but
    // detach the voice grant. Restoration revalidates on a later cold start.
    if(next)try{release=owner.view.freeze();owner.kept=true}catch{}
    close()
   }catch{status.textContent=l('לא נשמר','Could not save')}
  }
  const cancel=btn('×','rtClose',close)
  cancel.setAttribute('aria-label',l('ביטול','Cancel'))
  const reset=btn(l('איפוס','Reset'),'rtReset',e=>{if(e.isTrusted)saveLocal(true)})
  const save=btn(saveTitle(),'rtPrimary rtKeep',e=>{if(e.isTrusted)saveLocal(false)})
  const mic=btn(l('דיבור','Speak'),'rtPrimary rtBegin',speak)
  async function speak(e){
   if(!e.isTrusted||owner.voice||!allowed())return
   if(!available()){status.textContent=unavailable();return}
   stopNotePlayback()
   window.peerBubble?.pause()
   for(const media of host.querySelectorAll('audio,video'))if(!media.paused)media.pause()
   owner.use=appUseControls({root:nodeRoot,field,host:row,owner,view:()=>owner.view,allowed,l,notice,personalLocks})
   const voice=owner.voice={visualCall:port=>owner.driver=visualVoiceTurns({
    ...port,surface,allowed,appUse:owner.use,finish:()=>{if(state===owner)close()},present:visit,
    choices:()=>{personalLocks.flush();return owner.view.choiceDirectory()},
    overview:limit=>owner.view.overview(limit),
    capture:()=>owner.view.capture(),
    readChange:(cursor,base)=>owner.view.readChange(cursor,base),
    hint:text=>owner.view.hint(text),
    preflight:input=>owner.view.preflight(input),
    context:()=>{
     const info=visit({op:'catalog'})
     if(info.error)return null
     return {revision:info.revision,comparison:info.comparison,history:info.history,direction:stage.dir==='rtl'?'rtl':'ltr',last:info.last,
      customized:info.customized,display:owner.view.display(),regions:owner.view.brief()}
    },
    failure:()=>notice(l('לא התקבלה תשובה','No response received'))
   })}
   mic.hidden=reset.hidden=true
   save.hidden=false
   status.textContent=l('המיקרופון פעיל','Microphone on')
   row.toggleAttribute('data-listening',true)
   signal.addEventListener('abort',visualLockPicker(nodeRoot,row,l,notice,()=>owner.driver?.supersede(),personalLocks),{once:true})
   let started=false
   try{started=await toggle('live',195,voice)}catch{}
   if(!started&&state===owner)close()
  }
  save.hidden=save.disabled=true
  mic.hidden=!available()
  reset.hidden=!stored
  const unavailable=()=>l('העריכה הקולית אינה זמינה כרגע','Voice editing is currently unavailable')
  status.textContent=mic.hidden?(stored?title():unavailable()):line?
  l('השירות מקבל קול וסוגי פקדים, בלי תוכן הרשימה.','Voice and control types go to the service. List content stays here.'):l('הקול נשלח לשירות. הטיוטה נשארת כאן.','Voice goes to the service. Your draft stays here.')
  row.append(cancel,status,reset,mic,save)
  if(line){
   row.classList.add('rtPageRow')
   host.append(row)
   owner.detach=mountLineSurface(stage,row,close,keep)
  }else if(anchor){
   anchor.after(row)
   owner.detach=mountLineSurface(stage,row,close,keep,anchor)
  }else host.prepend(row)
  release?.();release=null
  try{owner.view=install(allowed,signal,true,nodeRoot,visit)}catch{
   close()
   notice(l('לא ניתן להציג את העיצוב','Style unavailable'))
   return
  }
  // Every exit closes the grant synchronously, including hardware Back.
  for(const type of ['pagehide','genieRecordingInterrupted'])window.addEventListener(type,close,{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)close()},{signal})
  root.addEventListener('play',()=>{if(owner.voice)close()},{capture:true,signal})
  if(!anchor&&!line)for(const type of ['pointerdown','click'])stage.addEventListener(type,e=>{
   if(!row.contains(e.target)&&!keep(e))close()
  },{capture:true,signal})
  row.addEventListener('pointerdown',e=>{
   if(document.activeElement===field)e.preventDefault()
  },{signal})
  if(document.activeElement!==field)cancel.focus({preventScroll:true})
  if(gesture?.isTrusted)speak(gesture)
 }
 if(supported){
  source=stored=read()
  restore()
  window.addEventListener('storage',event=>{
   if(event.key!==null&&event.key!==storage)return
   source=stored=read()
   if(!close())restore()
  },{signal:lifetime.signal})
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
 function destroy(){
  lifetime.abort()
  personalLocks.destroy()
  close()
  release?.();release=null
 }
 return {close,leave,attach,open,destroy,hasStyle:()=>!!stored,showing:()=>!!state,options:()=>supported&&(stored||available())?[['agents',title(),()=>open()]]:[]}
}
