// The signed app owns these bindings. Model packets can neither register a
// function nor invoke DOM events. No strings read from records, labels or
// markup are used as verbs. The same factory covers future static choices.
const localAppActions=(()=>{
 const filters=new WeakMap()
 const marker='data-visual-option',candidate='button['+marker+']'
 const maxCandidates=128
 // A committed host operation can change the data scope while reusing every
 // visible node. This counter is local, content-free and weakly held.
 const generations=new WeakMap()
 const generation=root=>generations.get(root)||0
 const privateBoundary='[data-visual-private],[data-private],[data-auth],[data-visual-editor],[data-app-protected],'+
   '[data-visual-lock],[hidden],[inert],[aria-hidden=true],[contenteditable],[aria-disabled=true],:disabled,'+
   'iframe,object,embed,dialog,[role=dialog],[role=log],[role=feed],[role=listbox],[type=password],[autocomplete~=one-time-code]'
 function filter(button,family,choice,select,valid,kind='filter',titles=[],suffix=null){
  if(suffix&&(suffix.nodeType!==3||suffix.parentElement!==button||!titles.length))throw Error('invalid badge')
  const prepare=typeof select==='object'&&select?.prepare
  if(![family,choice].every(v=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(v))||
    (typeof select!=='function'&&typeof prepare!=='function')||typeof valid!=='function')throw Error('filter contract')
  // Only public vocabulary passed by a trusted renderer is a speech hint.
  // Never recover labels from arbitrary DOM text, records or markup.
  const labels=titles.length?Object.freeze([...titles,choice.replace(/([a-z])([A-Z])/g,'$1 $2')]
    .filter(v=>typeof v==='string'&&v.length>0&&v.length<=60)):null
  filters.set(button,Object.freeze({family,choice,select,valid,kind,prepare,labels,suffix,
   titles:labels&&Object.freeze([...titles]),role:button.getAttribute('role'),type:button.type}))
  button.setAttribute(marker,'')
 }
 // A signed renderer describes axes and choices once. Local taps and a
 // ticket from any approved runtime share the same typed setter. No callback,
 // DOM path or free-form label can arrive in the recipe.
 const rows=new WeakSet()
 // Trusted view factories pass a fixed public vocabulary once. A new option
 // receives the same tap, accessible state and scoped operation automatically.
 // The model cannot call this factory or supply labels, callbacks or selectors.
 function picker({host,family,options,label,css,read,change,allowed,kind='filter'}){
  if(!host||!options||typeof read!=='function'||typeof change!=='function'||
     typeof allowed!=='function'||!['view','filter'].includes(kind))throw Error('picker contract')
  const doc=host.ownerDocument,group=doc.createElement('div')
  const initial=read(),codes=Object.keys(options)
  if(!codes.includes(initial)||!codes.length||codes.length>16)throw Error('picker choices')
  // A stable design key survives redraw. Action tickets still retain the
  // exact original element and binding, never just this public name.
  group.setAttribute('data-visual-key','picker-'+family)
  group.className=css
  group.setAttribute('aria-label',label)
  group.setAttribute('role','group')
  const attached=()=>group.parentElement===host&&host.isConnected
  const buttons=new Map()
  function sync(){
   const current=read()
   for(const [code,node] of buttons){
    const pressed=String(code===current)
    if(node.getAttribute('aria-pressed')!==pressed)node.setAttribute('aria-pressed',pressed)
   }
  }
  function select(code,manual){
   if(!attached())return false
   if((manual||read()!==code)&&change(code,manual)===false)return false
   if(read()!==code)return false
   // A setter may update this row in place or remount it synchronously.
   if(attached())sync()
   let match=null
   for(const row of host.children){
    if(!rows.has(row))continue
    for(const b of row.children){
     const item=filters.get(b)
     if(item?.family!==family||item.choice!==code||b.getAttribute('aria-pressed')!=='true')continue
     if(match)return false
     match=b
    }
   }
   if(manual)match?.focus({preventScroll:true})
   return !!match&&host.isConnected
  }
  for(const code of codes){
   const b=doc.createElement('button')
   b.type='button'
   b.dataset.choice=code
   b.setAttribute('data-visual-key','picker-'+family+'-'+code)
   b.textContent=options[code]
   const valid=()=>attached()&&b.parentElement===group&&b.dataset.choice===code&&
    !doc.hidden&&!b.disabled&&allowed()===true
   filter(b,family,code,()=>select(code,false),valid,kind,[options[code]])
   b.onclick=e=>{if(e.isTrusted)select(code,true)}
   buttons.set(code,b)
   group.append(b)
  }
  rows.add(group)
  sync()
  if(typeof visualStrips!=='undefined')visualStrips.declare(group,codes)
  return group
 }
 const familyFor=(owner,key)=>owner+key[0].toUpperCase()+key.slice(1)
 function choices({root,owner,change,allowed}){
  const doc=root.ownerDocument
  let entries=[],shape='',current=null
  function remove(row){
   rows.delete(row.el)
   for(const b of row.el.children){filters.delete(b);b.onclick=null}
   row.el.remove()
  }
  function clear(){
   entries.forEach(remove)
   entries=[];current=null;shape=''
  }
  function permits(axes,state){
   const locked='[data-visual-lock],[data-visual-lock-style],[data-app-protected],[data-auth],[data-private],[data-visual-private]'
   return entries.every(({el,key,signature},i)=>{
    if(!el.closest(locked)&&!el.querySelector(locked))return true
    return signature===JSON.stringify(axes[i])&&state?.[key]===current[key]
   })
  }
  function show(before,axes,state){
   const next=JSON.stringify(axes)
   if(shape!==next){
    const made=[]
    for(const axis of axes){
     const signature=JSON.stringify(axis)
     const same=entries.find(r=>r.signature===signature&&r.el.parentElement===root)
     if(same){made.push(same);continue}
     const {key,title,items}=axis
     const group=doc.createElement('div')
     const family=familyFor(owner,key)
     group.className='rtLocalChoices'
     group.setAttribute('role','group')
     group.setAttribute('aria-label',title)
     group.setAttribute('data-visual-key',family)
     const codes=Object.keys(items)
     if(typeof visualStrips!=='undefined')visualStrips.declare(group,codes)
     for(const code of codes){
      const b=doc.createElement('button')
      b.type='button'
      b.textContent=items[code]
      b.setAttribute('data-visual-key',family+'-'+code)
      const valid=()=>group.parentElement===root&&b.parentElement===group&&
       !doc.hidden&&!b.disabled&&rows.has(group)&&allowed()
      const select=(manual=false)=>{
       if(!valid())return false
       if(current?.[key]!==code&&change(key,code,manual)!==true)return false
       return valid()&&current?.[key]===code&&b.getAttribute('aria-pressed')==='true'
      }
      filter(b,family,code,select,valid,'view',[items[code]])
      b.onclick=e=>{if(e.isTrusted)select(true)}
      group.append(b)
     }
     made.push({el:group,key,codes,signature})
    }
    for(const old of entries)if(!made.includes(old))remove(old)
    shape=next;entries=made
    let anchor=before
    for(let i=entries.length-1;i>=0;i--){
     const el=entries[i].el
     rows.add(el)
     if(el.nextElementSibling!==anchor){
      if(el.parentElement===root&&root.moveBefore)root.moveBefore(el,anchor)
      else{
       const focus=el.contains(doc.activeElement)?doc.activeElement:null
       root.insertBefore(el,anchor)
       focus?.focus({preventScroll:true})
      }
     }
     anchor=el
    }
   }
   current=state
   for(const {el,key,codes} of entries)codes.forEach((code,i)=>{
    const b=el.children[i],pressed=String(current[key]===code)
    if(b.getAttribute('aria-pressed')!==pressed)b.setAttribute('aria-pressed',pressed)
   })
  }
  return {show,clear,permits,connected:()=>entries.every(row=>row.el.parentElement===root)}
 }
 // The presentation side knows only the finite vocabulary from the host.
 // It has no tickets, setters, listeners on controls or record access. The
 // attribute is a search hint. Authority always comes from the weak binding.
 function signals(root){
  const state='data-vchoice'
  const blocked=privateBoundary+',[data-visual-lock-style]'
  let observer,active
  function scan(){
   const groups=new Map()
   if(!root.isConnected||root.closest(blocked))return groups
   const options=root.querySelectorAll(candidate)
   if(options.length>maxCandidates)return groups
   for(const node of options){
    const action=filters.get(node)
    if(!action||node.closest(blocked)||node.querySelector('[data-auth],[data-app-protected],[data-private],[data-visual-private]'))continue
    if(!matches(node,action))continue
    const {family,choice}=action
    let row=groups.get(family)
    if(!row){
     if(groups.size>=16)continue
     groups.set(family,row={parent:node.parentElement,codes:new Map()})
    }
    if(row.parent!==node.parentElement||row.codes.has(choice)||row.codes.size>=16)row.invalid=true
    row.codes.set(choice,node)
    const selected=node.getAttribute('aria-pressed')
    if(selected==='true'){
     if(row.value)row.invalid=true
     row.value=choice
    }else if(selected!=='false')row.invalid=true
   }
   for(const [id,row] of groups)if(row.invalid)groups.delete(id)
   return groups
  }
  // Names and allowed alternatives are independent of the active value.
  function catalog(groups=scan()){
   const result=Object.fromEntries(Array.from(groups,([name,row])=>[name,[...row.codes.keys()]]))
   return Object.keys(result).length?result:undefined
  }
  // Visual names are meaningful to small models without becoming handles to
  // executable code. Keep weak references from the exact published snapshot.
  function directory(expose,pin){
   const groups=scan(),options=catalog(groups)
   if(!options)return
   const refs=new Map()
   for(const [family,{codes,parent}] of groups)for(const [choice,node] of codes)
    refs.set(family+'/'+choice,{family,choice,node:new WeakRef(node),parent:new WeakRef(parent),
      valid:pin(node)})
   return {options,resolve(key){
    const ref=refs.get(key)
    const node=ref?.node.deref()
    if(!node||node.parentElement!==ref.parent.deref()||!ref.valid(node)||
       scan().get(ref.family)?.codes.get(ref.choice)!==node)return null
    return expose(node)
   }}
  }
  function accepts(plan,previous,restoring,projected){
   if(!plan?.size||restoring)return true
   const groups=scan()
   for(const [key,{family,choice}] of plan){
    if(!previous?.has(key)&&!groups.get(family)?.codes.has(choice)&&!projected?.get(family)?.includes(choice))return false
   }
   return true
  }
  function sync(){
   if(!active)return
   const groups=scan(),tokens=[]
   for(const {id,family,choice} of active.values()){
    const row=groups.get(family)
    if(!row?.value||!row.codes.has(choice))continue
    tokens.push(id)
    if(row.value===choice)tokens.push(id+'y')
   }
   const next=tokens.join(' ')
   if(!next)root.removeAttribute(state)
   else if(root.getAttribute(state)!==next)root.setAttribute(state,next)
  }
  function stop(){
   if(!active)return
   observer?.disconnect()
   observer=active=undefined
   root.removeAttribute(state)
  }
  function swap(plan){
   if(!plan?.size){if(active)stop();return}
   if(!observer){
    observer=new MutationObserver(records=>{
     for(const r of records){
      if(r.type==='attributes'&&r.attributeName==='aria-pressed'){
       if(!filters.has(r.target))continue
      }else if(r.type==='childList'){
       if(r.target.closest('[data-private],[data-visual-private],[data-visual-editor],[role=log],[role=feed]'))continue
       // Skip list, transcript and progress updates outside any choice row.
       if(!r.target.closest(candidate)&&![r.addedNodes,r.removedNodes].some(list=>
         Array.prototype.some.call(list,n=>n.nodeType===1&&(n.matches(candidate)||n.querySelector(candidate)))))continue
      }else if(r.attributeName!==marker&&!r.target.closest(candidate)&&!r.target.querySelector(candidate))continue
      sync()
      break
     }
    })
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:[
      marker,'aria-pressed','aria-disabled','disabled','hidden','inert','aria-hidden','role','contenteditable',
      'data-app-protected','data-auth','data-private','data-visual-private','data-visual-editor','data-visual-lock','data-visual-lock-style'
    ]})
   }
   active=plan
   sync()
  }
  return {catalog,directory,accepts,swap,stop}
 }
 // This is a host port, scoped to one authenticated foreground principal.
 // Only the serialized entries and receipts cross the adapter boundary.
 function open({root,field,authorized,expose,revision,review,takeover,signal,syncLocks}){
  const doc=root.ownerDocument
  const life=new AbortController()
  const tickets=new Map(),bindings=witnesses()
  let pending=null,opening=false,deadline=0,watching=null,timer
  const denied=()=>({executed:false,error:'unavailable'})
  function alive(){
   try{return !life.signal.aborted&&!doc.hidden&&root.isConnected&&authorized()===true}
   catch{return false}
  }
  function cancel(){
   tickets.clear()
   bindings.close()
   watching=null
   clearTimeout(timer)
   const previous=pending
   pending=null
   if(previous){clearTimeout(previous.timer);previous.dismiss?.()}
  }
  function close(){
   cancel()
   life.abort()
   signal.removeEventListener('abort',close)
  }
  if(signal.aborted)close()
  else signal.addEventListener('abort',close,{once:true})
  function local(e){
   if(!e.isTrusted||!tickets.size&&!pending&&!watching)return
   cancel()
   takeover()
  }
  for(const type of ['pointerdown','keydown','input','wheel'])root.addEventListener(type,local,
    {capture:true,passive:true,signal:life.signal})
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)close()},{signal:life.signal})
  function visible(node){
   if(!node||!root.contains(node)||node.closest(privateBoundary)||node.querySelector('[data-app-protected],[data-auth],[data-private],[data-visual-private]')||!node.isConnected||
      node.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)return false
   const r=node.getBoundingClientRect()
   if(r.width<1||r.height<1)return false
   const hit=doc.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
   return !!hit&&node.contains(hit)
  }
  function fresh(entry){
   try{return alive()&&revision()===entry.base&&valid(entry)&&(!entry.binding||unique(entry))&&
     (!entry.previous||watching===entry.previous&&current()===entry.previous.target)}
   catch{return false}
  }
  function valid(entry){
   if(!alive()||performance.now()>=deadline||!visible(entry.node)||entry.node.parentElement!==entry.parent)return false
   if(entry.binding){
    // Changing one selection also clears the current one. A locked sibling
    // cannot be sidestepped by addressing a different member of its row.
    if(entry.parent?.querySelector(':scope > [aria-pressed="true"]:is([data-visual-lock],[data-app-protected],[data-private],[data-auth],[data-visual-private])'))return false
    return entry.identity(entry.node)&&entry.binding.valid()===true
   }
   return field===entry.node&&field.matches('textarea,input[type=search],input[type=text],input:not([type])')&&
     field===doc.activeElement&&!field.readOnly&&!field.matches('[autocomplete~=current-password],[autocomplete~=new-password]')
  }
  // A redraw may replace a chooser row synchronously. A single postcondition
  // check can bind a replacement from the same signed family. Once pinned,
  // every later step must still refer to that exact instance.
  function walkFilters(visit){
   // The setter can replace an entire group synchronously. Apply any pending
   // saved locks before issuing a ticket, even inside the same event turn.
   syncLocks?.()
   if(root.closest(privateBoundary))return false
   // Budget the signed local choices, not unrelated elements before them.
   // Cloned attributes cannot invent a binding. Do not silently truncate a
   // snapshot or accept the first match when an address is ambiguous.
   const nodes=root.querySelectorAll(candidate)
   if(nodes.length>maxCandidates)return false
   const index=new Map()
   for(const node of nodes){
    const binding=filters.get(node)
    if(!binding||node.closest(privateBoundary)||node.querySelector('[data-private],[data-auth],[data-app-protected],[data-visual-private]'))continue
    if(!matches(node,binding))continue
    const key=binding.family+'/'+binding.choice
    index.set(key,index.has(key)?null:{node,binding})
   }
   for(const record of index.values()){
    if(record&&visit(record.node,record.binding)===false)return false
   }
   return true
  }
  function unique(entry){
   let match=false
   return walkFilters((node,binding)=>{
    if(entry.node===node&&entry.binding===binding)match=true
   })&&match
  }
  function follow(previous,next){
   let found=null
   const complete=walkFilters((node,binding)=>{
    if(binding.family!==previous.binding.family||binding.choice!==previous.binding.choice)return
    const entry={node,binding,parent:node.parentElement,identity:bindings.pin(node)}
    if(!valid(entry)||node.getAttribute('aria-pressed')!=='true')return
    if(found)return false
    found=entry
   })
   if(!complete||!found||previous.node.isConnected&&found.node!==previous.node)return null
   const target=expose(found.node)
   if(!target)return null
   // Only a committed selection can continue. Keep a small set of visited
   // families, never the chain of detached views. The original expiry stands.
   const visited=new Set(previous.previous?.visited)
   visited.add(found.binding.family)
   watching={...found,target,visited,more:next==='select'}
   return {target}
  }
  function current(){
   const entry=watching
   try{
    if(entry&&valid(entry)&&unique(entry)&&entry.node.getAttribute('aria-pressed')==='true'&&
       expose(entry.node)===entry.target)return entry.target
   }catch{}
   return null
  }
  function offer(base,continuation=false){
   const previous=continuation?watching:null
   if(continuation){
    if(!previous?.more||!current()||opening||pending||tickets.size)return []
    previous.more=false
   }else{
    cancel()
    deadline=performance.now()+15000
   }
   if(!alive()||!Number.isSafeInteger(base)||opening)return []
   const options=[]
   function add(node,record,details){
    const entry={node,parent:node.parentElement,base,previous,...record}
    if(entry.binding)entry.identity=bindings.pin(node)
    if(!valid(entry))return
    const target=expose(node)
    if(!target)return
    const ticket=Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(16).padStart(8,'0')).join('')
    tickets.set(ticket,entry)
    options.push({target,ticket,...details})
   }
   try{
    walkFilters((node,binding)=>{
     if(previous?.visited.has(binding.family))return
     add(node,{binding},{operation:'select',family:binding.family,choice:binding.choice,requires:'grant',...(binding.kind==='view'?{kind:'view'}:{})})
    })
    if(!continuation&&field&&review)for(const edge of ['start','end'])add(field,{edge},{operation:'caret',edge,requires:'tap'})
    if(!options.length&&!continuation)bindings.close()
    if(options.length&&!continuation)timer=setTimeout(cancel,Math.max(0,deadline-performance.now()))
    return options
   }catch{cancel();return []}
  }
  // Prepare from a signed local data source, never a model-supplied callback.
  // No authority or records enter the command. The closing edge is synchronous
  // even when the read ignores abort, never settles, or returns after a redraw.
  function selected(entry,next){
   if(entry.binding.kind!=='view')generations.set(root,generation(root)+1)
   const result={executed:true,operation:'select',...(entry.binding.kind==='view'?{kind:'view'}:{})}
   watching=null
   if(next)try{result.after=follow(entry,next)}catch{result.after=null}
   return result
  }
  function prepare(entry,next){
   const ctrl=new AbortController()
   return new Promise(resolve=>{
    const expires=Math.min(deadline,performance.now()+4500)
    const grant=pending={entry}
    const finish=commit=>{
     if(pending!==grant)return
     pending=null
     clearTimeout(grant.timer)
     let result=denied()
     opening=true
     try{
      if(typeof commit==='function'&&fresh(entry)&&performance.now()<expires&&commit()===true&&alive())result=selected(entry,next)
     }catch{}finally{
      ctrl.abort()
      opening=false
      resolve(result)
     }
    }
    grant.dismiss=()=>{ctrl.abort();resolve(denied())}
    grant.timer=setTimeout(cancel,Math.max(0,expires-performance.now()))
    try{Promise.resolve(entry.binding.prepare(ctrl.signal)).then(finish,()=>finish(null))}
    catch{finish(null)}
   })
  }
  function run(packet){
   if(!packet||typeof packet!=='object'||Array.isArray(packet)){cancel();return denied()}
   const entry=tickets.get(packet?.ticket)
   tickets.clear() // Consume before resolving or invoking, including on failure.
   const extra=Object.hasOwn(packet,'next'),next=extra?packet.next:null
   if(!entry||pending||opening||packet.base!==entry.base||packet.op!=='activate'||
      extra&&(!entry.binding||!['view','select'].includes(next))||Object.keys(packet).length!==(extra?4:3))return denied()
   opening=true
   try{
    if(!fresh(entry))return denied()
    if(entry.binding){
     if(entry.binding.prepare)return prepare(entry,next)
     return entry.binding.select()===true&&alive()?selected(entry,next):denied()
    }
    const grant=pending={entry}
    grant.timer=setTimeout(cancel,Math.max(0,deadline-performance.now()))
    grant.dismiss=review(entry.edge,()=>{
     if(grant!==pending)return false
     cancel()
     if(!fresh(entry))return false
     // Clamped by the browser. No text, selection range or length is read.
     const pos=entry.edge==='end'?2147483647:0
     field.setSelectionRange(pos,pos)
     return true
    })
    if(typeof grant.dismiss!=='function'){grant.dismiss=null;cancel();return denied()}
    return {executed:false,requires:'tap'}
   }catch{cancel();return denied()}
   finally{opening=false}
  }
  return Object.freeze({offer:base=>offer(base),resume:base=>offer(base,true),run,current,cancel,close})
 }
 // One observer per active host, limited to signed choice elements. A fresh
 // marker detects even a rename followed by a restore in the same JS turn.
 // No text, records, old values or lists of detached elements are retained.
 function witnesses(){
  let observer,stamps=new WeakMap()
  function invalidate(records){
   for(const event of records){
    const node=event.type==='characterData'?event.target.parentElement:event.target
    if(stamps.has(node)&&filters.get(node)?.suffix!==event.target)stamps.delete(node)
   }
  }
  function pin(node){
   const before=filters.get(node)
   if(!before)return current=>!filters.has(current)
   if(!observer)observer=new MutationObserver(invalidate)
   else invalidate(observer.takeRecords())
   if(!stamps.has(node)){
    observer.observe(node,{childList:true,subtree:true,characterData:true,attributes:true,
     attributeFilter:[marker,'role','type','aria-label','aria-labelledby','data-visual-key','disabled',
      'data-visual-lock','data-app-protected','data-private','data-visual-private','data-auth','inert','hidden']})
    stamps.set(node,{})
   }
   const stamp=stamps.get(node),ref=new WeakRef(before),parent=node.parentElement&&new WeakRef(node.parentElement)
   return current=>{
    if(!observer)return false
    invalidate(observer.takeRecords())
    const live=ref.deref()
    return !!live&&stamps.get(current)===stamp&&filters.get(current)===live&&
      parent?.deref()===current.parentElement&&!current.closest(privateBoundary)&&
      !current.querySelector('[data-auth],[data-app-protected],[data-private],[data-visual-private]')&&matches(current,live)
   }
  }
  function close(){
   observer?.disconnect()
   observer=undefined
   stamps=new WeakMap()
  }
  return {pin,close}
 }
 function matches(node,binding){
  if(!node.hasAttribute(marker)||node.getAttribute('role')!==binding.role||node.type!==binding.type)return false
  if(!binding.labels)return true
  // Only the static first text node is a title. A renderer may attach its
  // own counter as a separate, identity-checked text node. Never read it.
  if(binding.suffix?node.childNodes.length!==2||node.lastChild!==binding.suffix:node.childNodes.length!==1)return false
  return node.firstChild.nodeType===3&&binding.titles.includes(node.firstChild.nodeValue)
 }
 // On-device hints do not require an operation grant. A detached label,
 // private descendant or copied marker cannot introduce a spoken alias.
 function spokenLabels(node){
  const binding=filters.get(node)
  if(!binding?.labels||!node.isConnected||node.closest(privateBoundary)||!matches(node,binding))return null
  return binding.labels
 }
 return Object.freeze({filter,open,choices,picker,generation,signals,familyFor,witnesses,spokenLabels,owns:el=>rows.has(el)})
})()
