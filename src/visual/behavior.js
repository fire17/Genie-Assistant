// A rule names host-owned UI states. It cannot query values, run handlers,
// create selectors or subscribe to message data. The browser re-evaluates
// selectors locally and removing the parent sheet removes every rule.
function visualPredicate(states, recent) {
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
    if (op === 'recent' && recent && terms.length === 2) return recent(...terms)
    if (op === 'not' && terms.length === 1) return ':not('+predicate(terms[0],depth+1)+')'
    if ((op !== 'all' && op !== 'any') || terms.length < 2 || terms.length > 6)
      invalid('behavior-test')
    const tests = terms.map(term=>predicate(term,depth+1))
    return op === 'all' ? tests.join('') : ':is('+tests.join(',')+')'
  }
  return predicate
}

function compileVisualBehavior({scope, states, rules, render}) {
  const invalid = reason => { throw new Error(reason) }
  if (!states || !Array.isArray(rules) || rules.length > 4) invalid('behavior-rules')
  const predicate = visualPredicate(states)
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

// Temporal inputs can gate an existing drawing. They cannot resize a
// scroller, feed their own source, switch controls or expose event data.
function visualWindow({events,states},test,plan) {
  function recent(key,ms) {
    if (!events || typeof key !== 'string' || !Object.hasOwn(events,key) ||
        !Number.isInteger(ms) || ms < 100 || ms > 5000) throw new Error('event')
    const source = events[key]
    const attr = 'data-vpulse-'+source.id+'-'+ms
    if (!plan.has(attr) && plan.size >= 8) throw new Error('event-budget')
    if (plan.has(attr) && plan.get(attr).source !== source) throw new Error('event-conflict')
    plan.set(attr,{source,ms})
    return '['+attr+']'
  }
  return ':where('+visualPredicate(states,recent)(test)+')'
}

// Only the signed host supplies event adapters. Adapters emit a pulse without
// a payload. One source may drive several independently replaceable views.
function visualSubscriptions(root, guard) {
  let active = new Map()
  function connect(attr,{source,ms}) {
    const controller = new AbortController()
    const {signal} = controller
    let until = 0, timer
    function reset() {
      clearTimeout(timer)
      timer=undefined
      until=0
      root.removeAttribute(attr)
    }
    function release() {
      controller.abort()
      reset()
    }
    function expire() {
      if (signal.aborted) return
      const left = until - performance.now()
      if (left > 0) { timer = setTimeout(expire,Math.ceil(left)); return }
      timer = undefined
      root.removeAttribute(attr)
    }
    function pulse() {
      if (signal.aborted) return
      // A delayed expiry timer must not extend a live editing grant.
      try { guard?.() } catch { return }
      if (!root.isConnected || root.ownerDocument.hidden) return
      until = performance.now() + ms
      if (timer !== undefined) return
      root.setAttribute(attr,'')
      timer = setTimeout(expire,ms)
    }
    try { source.listen(root,pulse,signal) }
    catch { release(); throw new Error('event-unavailable') }
    return {release,source,reset}
  }
  return {
    // The locally saved display keeps no reference to the voice grant.
    freeze() { guard = null },
    reset() { for (const subscription of active.values()) subscription.reset() },
    swap(plan) {
      const next = new Map()
      try {
        for (const [attr,config] of plan || []) {
          const current = active.get(attr)
          if (current && current.source !== config.source) throw new Error('event-conflict')
          next.set(attr,current || connect(attr,config))
        }
      } catch (err) {
        for (const [attr,subscription] of next) if (!active.has(attr)) subscription.release()
        throw err
      }
      for (const [attr,subscription] of active) if (!next.has(attr)) subscription.release()
      active = next
    },
    close() {
      for (const subscription of active.values()) subscription.release()
      active.clear()
    }
  }
}
