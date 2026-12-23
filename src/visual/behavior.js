// A rule names host-owned UI states. It cannot query values, run handlers,
// create selectors or subscribe to message data. The browser re-evaluates
// selectors locally and removing the parent sheet removes every rule.
function visualPredicate(states, recent, until, selected) {
  const invalid = reason => { throw new Error(reason) }
  let budget = 48
  function predicate(expr, depth = 0) {
    if (--budget < 0 || depth > 5) invalid('behavior-budget')
    if (typeof expr === 'string') {
      if (!Object.hasOwn(states,expr)) invalid('behavior-state')
      return states[expr]
    }
    if (!Array.isArray(expr)) invalid('behavior-test')
    const [op,...terms] = expr
    if (op === 'selected' && selected && terms.length === 2) return selected(...terms)
    if (op === 'recent' && recent && terms.length === 2) return recent(...terms)
    if (op === 'until' && until && terms.length === 2) return until(...terms)
    if (op === 'not' && terms.length === 1) return ':not('+predicate(terms[0],depth+1)+')'
    if ((op !== 'all' && op !== 'any') || terms.length < 2 || terms.length > 6)
      invalid('behavior-test')
    const tests = terms.map(term=>predicate(term,depth+1))
    return op === 'all' ? tests.join('') : ':is('+tests.join(',')+')'
  }
  return predicate
}

function compileVisualBehavior({scope, states, events, plan, rules, render}) {
  const invalid = reason => { throw new Error(reason) }
  if (!states || !Array.isArray(rules) || rules.length > 4) invalid('behavior-rules')
  const predicate = events||plan ? visualConditions({states,events},plan) : visualPredicate(states)
  return rules.map((rule,index)=>{
    if (!rule || Object.getPrototypeOf(rule)!==Object.prototype ||
        Object.keys(rule).length !== 2 || !Object.hasOwn(rule,'if') || !Object.hasOwn(rule,'set') ||
        !rule.set || Object.getPrototypeOf(rule.set)!==Object.prototype ||
        Object.hasOwn(rule.set,'when') || Object.hasOwn(rule.set,'order')) invalid('behavior-rule')
    // Equal specificity keeps declaration order meaningful. Never move a
    // control to another slot in response to focus or a press.
    const condition = predicate(rule.if)
    return render(scope+':where('+condition+')',rule.set,index)
  }).join('\n')
}

// Compile event expressions without opening listeners. Names resolve through
// the signed region, never through DOM queries or model-supplied identifiers.
function visualConditions({events,states={}},plan) {
  function source(name) {
    if (!events || typeof name!=='string' || !Object.hasOwn(events,name)) throw Error('event')
    const s=events[name]
    if(!s || typeof s.id!=='string' || !/^[a-z][a-z0-9-]{0,31}$/.test(s.id) ||
        typeof s.listen!=='function') throw Error('event')
    return s
  }
  function register(attr,inputs,ms) {
    if(!plan.has(attr) && plan.size>=8) throw Error('event-budget')
    const existing=plan.get(attr)
    if(existing && !sameInputs(existing.inputs,inputs)) throw Error('event-conflict')
    plan.set(attr,{inputs,ms})
    return '['+attr+']'
  }
  function recent(name,ms) {
    if(!Number.isInteger(ms)||ms<100||ms>5000) throw Error('event')
    const s=source(name)
    return register('data-vpulse-'+s.id+'-'+ms,[s],ms)
  }
  function until(start,stop) {
    const sequence=Array.isArray(start)?start:[start]
    if(!sequence.length || sequence.length>4) throw Error('event-sequence')
    const inputs=[...sequence,stop].map(source)
    if(new Set(inputs.map(s=>s.id)).size!==inputs.length) throw Error('event-sequence')
    // Ids are host-owned. Length prefixes distinguish compound ids and keep
    // the same program live while its drawing or data predicate changes.
    const key=inputs.map(s=>s.id.length+'-'+s.id).join('-')
    return register('data-vuntil-'+key,inputs,0)
  }
  // A missing, locked or ambiguous source disables the whole predicate,
  // including negated branches. Only internal indices become CSS tokens.
  const needed=new Set()
  function selected(family,choice){
    if(!plan||![family,choice].every(s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(s)))
      throw Error('behavior-state')
    const gates=plan.selections??=new Map()
    const key=family+'/'+choice
    if(!gates.has(key)){
      if(gates.size>=12)throw Error('behavior-budget')
      gates.set(key,{id:'s'+gates.size,family,choice})
    }
    const {id}=gates.get(key)
    needed.add('[data-vchoice~="'+id+'"]')
    return '[data-vchoice~="'+id+'y"]'
  }
  const test=visualPredicate(states,events&&recent,events&&until,selected)
  return expr=>{
    needed.clear()
    const match=test(expr)
    return [...needed].join('')+match
  }
}

function sameInputs(a,b) {return a.length===b.length&&a.every((s,i)=>s===b[i])}

// Each mounted input has a single listener even when multiple rules reference
// it. The listener reads the current plan. A staged candidate owns no effects.
function visualSubscriptions(root,guard) {
  let active=new Map(), sources=new Map(), visibility, closed=false
  function resetOne(slot) {
    slot.step=0
    if(slot.timer!==undefined)clearTimeout(slot.timer)
    slot.timer=undefined
    if(slot.shown){slot.shown=false;root.removeAttribute(slot.attr)}
  }
  function reset(){for(const slot of active.values())resetOne(slot)}
  function show(slot){
    if(!slot.shown){slot.shown=true;root.setAttribute(slot.attr,'')}
  }
  function expire(slot){
    const left=slot.until-performance.now()
    if(left>0){slot.timer=setTimeout(expire,Math.ceil(left),slot);return}
    resetOne(slot)
  }
  function pulse(source,owner) {
    if(closed||sources.get(source)!==owner||!root.isConnected||root.ownerDocument.hidden)return
    try{guard?.()}catch{return}
    for(const slot of active.values()){
      const {inputs,ms}=slot
      if(ms){
        if(inputs[0]!==source)continue
        slot.until=performance.now()+ms
        if(slot.timer===undefined){show(slot);slot.timer=setTimeout(expire,ms,slot)}
      }else if(source===inputs.at(-1))resetOne(slot)
      else if(!slot.shown&&source===inputs[slot.step]){
        if(++slot.step===inputs.length-1)show(slot)
      }
    }
  }
  const loading=new Map(),overrides=new Set()
  function connect(source,owner,listen) {
    const result=listen(root,()=>pulse(source,owner),owner.signal)
    // Startup must complete synchronously. All asynchronous loading belongs
    // in prepare(), before the listener becomes a candidate for activation.
    if(result&&typeof result.then==='function'){
      Promise.resolve(result).catch(()=>{})
      throw Error('asynchronous-listener')
    }
  }
  function cancelAll(){
    for(const request of [...loading.values()])request.abort()
  }
  async function replace(source,prepare,cancel) {
    const previous=sources.get(source)
    if(!previous||closed||!guard)return {error:'inactive'}
    if(cancel?.aborted)return {error:'cancelled'}
    const owner=new AbortController()
    const stop=()=>owner.abort()
    const older=loading.get(source)
    loading.set(source,owner)
    older?.abort()
    let committed=false,timer,wake
    function current(){
      return !closed&&!!guard&&!owner.signal.aborted&&
        loading.get(source)===owner&&sources.get(source)===previous
    }
    try{
      cancel?.addEventListener('abort',stop,{once:true})
      if(!current())return {error:'cancelled'}
      const cancelled=new Promise(resolve=>{
        wake=()=>resolve(null)
        owner.signal.addEventListener('abort',wake,{once:true})
      })
      timer=setTimeout(stop,5000)
      const next=await Promise.race([cancelled,prepare({signal:owner.signal})])
      if(!current())return {error:'cancelled'}
      guard()
      if(next?.version!==1||typeof next.listen!=='function')return {error:'incompatible'}
      if(!current())return {error:'cancelled'}
      connect(source,owner,next.listen.bind(next))
      if(!current())return {error:'cancelled'}
      guard()
      if(!current())return {error:'cancelled'}
      // The rule references the stable logical port. It keeps its sequence,
      // paint, timer and revision across this change of implementation.
      sources.set(source,owner)
      overrides.add(source)
      committed=true
      loading.delete(source)
      previous.abort()
      return {applied:true}
    }catch{
      return {error:current()?'event-unavailable':'cancelled'}
    }finally{
      clearTimeout(timer)
      if(wake)owner.signal.removeEventListener('abort',wake)
      cancel?.removeEventListener('abort',stop)
      if(loading.get(source)===owner)loading.delete(source)
      if(!committed)owner.abort()
    }
  }
  function swap(plan,restore=false) {
    if(closed)throw Error('expired')
    const next=new Map(),needed=new Map()
    for(const [attr,rule] of plan||[]){
      const current=active.get(attr)
      if(current&&!sameInputs(current.inputs,rule.inputs))throw Error('event-conflict')
      next.set(attr,current||{...rule,attr,step:0,shown:false})
      for(const source of rule.inputs)needed.set(source,restore&&overrides.has(source)?undefined:sources.get(source))
    }
    if(needed.size>12)throw Error('event-budget')
    // Open new inputs before retiring any previous ones. Synchronous
    // emissions during setup and late callbacks after replacement are inert.
    try{
      for(const [source,owner] of needed){
        if(owner)continue
        const controller=new AbortController()
        needed.set(source,controller)
        connect(source,controller,source.listen.bind(source))
        if(closed)throw Error('expired')
      }
    }catch{
      for(const [s,c] of needed)if(c&&sources.get(s)!==c)c.abort()
      throw Error('event-unavailable')
    }
    const old=sources, retired=active
    active=next
    sources=needed
    for(const [attr,slot] of retired)if(!active.has(attr))resetOne(slot)
    for(const [s,c] of old)if(needed.get(s)!==c){
      overrides.delete(s)
      loading.get(s)?.abort()
      c.abort()
    }
    if(!needed.size){visibility?.abort();visibility=null}
    else if(!visibility){
      visibility=new AbortController()
      root.ownerDocument.addEventListener('visibilitychange',()=>{
        if(root.ownerDocument.hidden)reset()
      },{signal:visibility.signal})
    }
  }
  return {
    reset,swap,replace,
    freeze(){
      cancelAll()
      if(overrides.size)swap(active,true)
      guard=null
    },
    close(){
      if(closed)return
      closed=true
      cancelAll()
      overrides.clear()
      visibility?.abort()
      reset()
      for(const owner of sources.values())owner.abort()
      sources.clear()
      active.clear()
    }
  }
}
