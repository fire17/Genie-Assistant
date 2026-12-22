// Local preview engine. Only the trusted host owns nodes, selectors, data and actions.
// Each authorized caller gets a fresh closure. Never attach this function to a remote bridge.
const openVisualSession = (() => {
  let serial = 0
  const sessions = new WeakMap()
  const attr = 'data-visual-preview'
  const fail = code => { throw new Error(code) }
  function object(value, keys) {
    if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
        Object.keys(value).some(k => !keys.includes(k))) fail('invalid-field')
  }
  function number(value, low, high) {
    if (!Number.isFinite(value) || value < low || value > high) fail('range')
    return value
  }
  // A small pure language for authoring new effects. Model input never becomes JS or CSS.
  // Compile and sample off the activation path. x and phase are normalized to [0,1].
  const ops = {add:(a,b)=>a+b, mul:(a,b)=>a*b, sub:(a,b)=>a-b,
    sin:a=>Math.sin(a), cos:a=>Math.cos(a), abs:a=>Math.abs(a)}
  function curve(expr) {
    let count = 0
    function compile(v, depth) {
      if (++count > 48 || depth > 10) fail('complexity')
      if (v === 'x') return x => x
      if (v === 'phase') return (_,t) => t
      if (typeof v === 'number') { number(v,-100,100); return () => v }
      if (!Array.isArray(v) || typeof v[0] !== 'string' || !Object.hasOwn(ops,v[0])) fail('expression')
      const op = ops[v[0]]
      if (v.length !== op.length + 1) fail('arity')
      const a = compile(v[1],depth+1)
      if (op.length === 1) return (x,t) => op(a(x,t))
      const b = compile(v[2],depth+1)
      return (x,t) => op(a(x,t),b(x,t))
    }
    const f = compile(expr,0)
    return (phase,steps,vertical=false) => {
      const line = Array.from({length:steps+1},(_,i) => {
        const y = number(f(i/steps,phase),-1e9,1e9)
        const u=(i*100/steps)+'%', v=(50-45*Math.max(-1,Math.min(1,y))).toFixed(2)+'%'
        return vertical ? v+' '+u : u+' '+v
      })
      return vertical ? 'polygon(0% 0%,'+line.join(',')+',0% 100%)' :
        'polygon(0% 100%,'+line.join(',')+',100% 100%)'
    }
  }

  // Changes to a binding preserve the validated effect object's identity.
  // Reuse its best sample set as a unit, so animation frames always agree on
  // point count. Keys expire with the bounded candidates and undo history.
  const drawings = new WeakMap()
  function sample(effect,steps,vertical) {
    const current = drawings.get(effect)
    if (current && current.steps >= steps && current.vertical === vertical) return current.paths
    const plot = curve(effect.curve)
    const paths = Array.from({length:effect.period===undefined?1:13},(_,i)=>plot(i/12,steps,vertical))
    drawings.set(effect,{steps,vertical,paths})
    return paths
  }

  function rules(scope, region, change, id, steps=48, plan) {
    if (region.states && Object.hasOwn(change,'when')) {
      const {when,...base} = change
      const css = Object.keys(base).length ? rules(scope,region,base,id,steps,plan) : ''
      const reactive = compileVisualBehavior({scope,states:region.states,rules:when,
        render:(target,set,index)=>rules(target,region,set,id+'b'+index,steps,plan)})
      return css+'\n'+reactive
    }
    const {selector, slots, axis, parameters, decoration} = region
    // Only a display-only projection may bind to item data. No user
    // expression can alter its geometry, action target, stacking or order.
    if (region.signals) {
      object(change,['from','effect'])
      if (!change.effect || change.effect.period !== undefined) fail('static-effect')
    }
    const match = region.signals ? ':where('+visualPredicate(region.signals)(change.from)+')' : ''
    const target = scope+' '+selector+match
    const pieces = []
    const slotNames = Object.keys(slots || {})
    const keys = Object.keys(parameters || {})
    object(change,[...keys,...(region.signals?['from']:[]),...(slots?['order']:[]),...(decoration?['effect']:[]),...(region.events?['during']:[])])
    if (!Object.keys(change).length) fail('empty-change')
    // A transparent wrapper cannot apply a gap by itself. When only a gap
    // is requested, materialize the host's original arrangement.
    if (Object.hasOwn(change,'order') || region.needsGrid && Object.hasOwn(change,'spacing')) {
      const order = Object.hasOwn(change,'order') ? change.order : slotNames
      if (!Array.isArray(order) || order.length !== slotNames.length ||
          !slotNames.every(name=>order.includes(name))) fail('slot-mismatch')
      const widths = order.map(key=>slots[key].track || 'auto')
      pieces.push(target+'{display:grid;grid-template-'+axis+':'+widths.join(' ')+'}')
      order.forEach((key,i) => {
        const row = axis === 'rows' ? i+1 : 1
        const col = axis === 'columns' ? i+1 : 1
        pieces.push(target+' > '+slots[key].selector+'{grid-area:'+row+'/'+col+';min-width:0}')
      })
      if (region.divider) pieces.push(target+':not(:last-child)::after{inset-inline:16px}')
    }
    for (const key of keys) {
      if (!Object.hasOwn(change,key)) continue
      const [prop,lo,hi] = parameters[key]
      const n = number(change[key],lo,hi)
      pieces.push(target+'{'+prop+':'+n+'px}')
    }
    if (Object.hasOwn(change,'during') && !change.effect) fail('missing-effect')
    if (Object.hasOwn(change,'effect')) {
      const effect = change.effect
      object(effect,['height','color','curve','period'])
      const height = number(effect.height,1,decoration)
      const color = effect.color
      if (typeof color !== 'string' || color.length!==7 || !/^#[\da-f]{6}$/i.test(color)) fail('color')
      const duration = effect.period===undefined ? null : number(effect.period,1200,12000)
      const paths = sample(effect,steps,region.edge==='start')
      // No per-record animation. The marker occupies space inside the
      // existing gutter and never participates in hit testing or layout.
      if (region.edge==='start') {
        return target+'::before{content:"";position:absolute;inset-block:17%;inset-inline-start:1px;width:'+
          height+'px;pointer-events:none;opacity:.85;background:'+color+';clip-path:'+paths[0]+'}'
      }
      const condition = change.during == null ? '' : visualWindow(region,change.during,plan)
      const layer = scope+condition+' '+selector+match+'::after'
      pieces.push(layer+'{content:"";position:absolute;inset: auto 12% 0;height:'+height+
        'px;pointer-events:none;opacity:.7;animation:none;background:'+color+';clip-path:'+paths[0]+'}')
      if (duration !== null) {
        const frames = paths.map((path,i)=> (i*100/12)+'%{clip-path:'+path+'}').join('')
        pieces.push('@keyframes '+id+'{'+frames+'}',
          '@media (prefers-reduced-motion:no-preference){'+layer+
          '{animation:'+id+' '+duration+'ms linear infinite alternate}}')
      }
    }
    return pieces.join('\n')
  }

  // The host supplies semantic parent links. Never crawl the DOM or expose
  // selectors, parameters' CSS names, event handlers or row values in a catalog.
  function visualDirectory(regions,names) {
    const links = new Map(names.map(name=>[name,[]]))
    const parents = new Map(), queue = []
    for (const name of names) {
      const parent = regions[name].parent
      if (parent === undefined) { queue.push(name); continue }
      if (!links.has(parent)) fail('unknown-parent')
      links.get(parent).push(name)
      parents.set(name,parent)
    }
    for (let i=0;i<queue.length;i++) for (const child of links.get(queue[i])) queue.push(child)
    if (queue.length!==names.length) fail('region-cycle')
    // A grant owns its index. Structural descriptions are computed on demand.
    // Geometry and the current edit are always read afresh on targeted inspect.
    const descriptions = new Map()
    function describe(name) {
      if (!descriptions.has(name)) {
        const r=regions[name]
        descriptions.set(name,{
          ...(parents.has(name)?{parent:parents.get(name)}:{}),
          slots:Object.keys(r.slots||{}),
          ranges:Object.fromEntries(Object.entries(r.parameters||{}).map(([key,p])=>[key,p.slice(1)])),
          ...(r.events?{events:Object.keys(r.events)}:{}),
          ...(r.signals?{signals:Object.keys(r.signals)}:{}),
          ...(r.states?{states:Object.keys(r.states)}:{}),
          decorationHeight:r.decoration
        })
      }
      return descriptions.get(name)
    }
    return {
      parents:()=>Object.fromEntries(parents),
      children:name=>links.get(name).slice(),
      describe:name=>structuredClone(describe(name)),
      brief:()=>structuredClone(Object.fromEntries(names.map(name=>[name,describe(name)])))
    }
  }

  return function open({root, regions, authorized, signal, shift, lifetime=120000,
                        discover=regions===undefined, restoreKeys=[]}) {
    if (!root?.isConnected || sessions.has(root) || root.hasAttribute(attr) ||
        !signal || signal.aborted || authorized() !== true) fail('unavailable')
    number(lifetime,1,1200000)
    const expires = performance.now()+lifetime
    // The signed host grants a root. Semantic families are the default for
    // new screens. A narrower contract (e.g. only a field) stays narrow.
    const fixed=regions||{}
    const discoverNow=()=>discover ? discoverVisualRegions(root,restoreKeys) : {}
    let inferred=discoverNow()
    regions={...inferred,...fixed}
    let names=Object.keys(regions)
    let directory=visualDirectory(regions,names)
    let fingerprint=Object.keys(inferred).join(',')
    function refresh(){
      if(!discover)return
      const next=discoverNow()
      const key=Object.keys(next).join(',')
      if(key===fingerprint)return
      // A different contract invalidates queued edits. Retain dormant rules
      // for undo and local save, without exposing absent targets for editing.
      const active={...next,...fixed}
      const keys=Object.keys(active)
      const index=visualDirectory(active,keys)
      regions={...regions,...active}
      names=keys
      directory=index
      fingerprint=key
      revision++
      warm=null
      pending.clear()
      prune()
    }
    // Exact same program and animation identity. Refine curves only after
    // the complete first view has painted. Never retain a second live tree.
    let idle, frame
    function stopRefining() {
      if(idle!==undefined)window.cancelIdleCallback(idle)
      if(frame!==undefined)cancelAnimationFrame(frame)
      frame=idle=undefined
    }
    let bindings
    function render(id,spec,steps,plan=new Map()) {
      return Object.entries(spec).map(([name,edit],i)=>
        rules('['+attr+'="'+id+'"]',regions[name],edit,id+'x'+i,steps,plan)).join('\n')
    }
    const hasDrawing = spec => Object.values(spec).some(part=>part.effect||part.when?.some(rule=>rule.set.effect))
    function refine(next) {
      if (!window.requestIdleCallback || !window.cancelIdleCallback || next.refined ||
          !hasDrawing(next.spec)) return
      const expected=revision
      frame=requestAnimationFrame(()=>{
        frame=undefined
        idle=window.requestIdleCallback(deadline=>{
          idle=undefined
          if (document.hidden || closed || revision!==expected || deadline.timeRemaining()<5) return
          const sheet=sheets.get(next.id)
          if (!sheet?.isConnected || root.getAttribute(attr)!==next.id) return
          try {
            guard()
            const detail=render(next.id,next.spec,96)
            if (revision!==expected || closed || deadline.timeRemaining()<1) return
            sheet.textContent=detail
            next.refined=true
          } catch { /* The approved first version stays visible. */ }
        })
      })
    }
    const sheets = new Map(), pending = new Map()
    const stock = {id:null, spec:{}, last:null, offset:0}
    const history = [{...stock, offset:shift?.read() || 0}]
    let index = 0, revision = 0, closed = false, warm = null
    function close() {
      if (closed) return
      closed = true
      warm = null
      bindings?.close()
      stopRefining()
      clearTimeout(timer)
      signal.removeEventListener('abort',close)
      root.removeAttribute(attr)
      sessions.delete(root)
      for (const sheet of sheets.values()) sheet.remove()
      sheets.clear()
      pending.clear()
      history.length = 0
    }
    const timer = setTimeout(close,lifetime)
    signal.addEventListener('abort',close,{once:true})
    sessions.set(root,true)
    function guard() {
      if (!closed && root.isConnected && performance.now()<expires) {
        try { if (authorized() === true && !closed) return } catch {}
      }
      close()
      fail('expired')
    }
    function prune() {
      const keep = new Set([...history,...pending.values()].map(v=>v.id))
      for (const [id,style] of sheets) {
        if (!keep.has(id)) {style.remove(); sheets.delete(id)}
      }
    }
    function compile(changes) {
      object(changes,names)
      const targets = Object.keys(changes)
      if (!targets.length) fail('empty-change')
      const current = history[index]
      const spec = {...current.spec}
      let last = null
      for (const name of targets) {
        const change = changes[name]
        if (change === null) {delete spec[name]; continue}
        if (!change || Object.getPrototypeOf(change)!==Object.prototype ||
            !Object.keys(change).length) fail('empty-change')
        const before = spec[name]
        spec[name] = {...before,...change}
        // Row marks and opted-in fields may change just the curve. Revalidate the
        // complete merged effect below, without modifying the undo snapshot.
        const region = regions[name]
        if ((region.signals || region.partialEffect) && before?.effect && change.effect) {
          object(change.effect,region.signals ? ['height','color','curve'] : ['height','color','curve','period'])
          if (!Object.keys(change.effect).length) fail('empty-change')
          if (!['height','color','curve'].every(key=>Object.hasOwn(change.effect,key))) {
            spec[name].effect = {...before.effect,...change.effect}
          }
        }
        for (const key of Object.keys(change)) {
          if (Object.hasOwn(regions[name].parameters || {},key)) last = {name,key,value:change[key]}
        }
      }
      const id = 'view'+(++serial)
      if (JSON.stringify(spec).length>8192) fail('budget')
      if (Object.values(spec).reduce((n,c)=>n+(Array.isArray(c.when)?c.when.length:0),0)>8) fail('behavior-budget')
      const plan = new Map()
      const css = render(id,spec,48,plan)
      return {id,spec,plan,last,offset:current.offset,css}
    }
    // One private, detached plan per active turn. No listener, applied style,
    // history entry, storage or public candidate is touched until approval.
    function preflight(input) {
      guard()
      if(typeof input!=='string'||input.length>8192)return
      const q=JSON.parse(input)
      object(q,['op','base','changes'])
      if(q.op!=='present'||q.base!==revision)return
      const entry=warm={input,compiled:compile(q.changes)}
      return ()=>{if(warm===entry)warm=null}
    }
    function stage(changes,input) {
      const {id,spec,plan,last,offset,css}=warm && warm.input===input ? warm.compiled : compile(changes)
      const sheet = root.ownerDocument.createElement('style')
      sheet.textContent = css
      root.ownerDocument.head.append(sheet)
      if (!sheet.sheet || (css && !sheet.sheet.cssRules.length)) {sheet.remove();fail('style-blocked')}
      sheets.set(id,sheet)
      pending.set(id,{id,spec,plan,last,offset})
      if (pending.size>3) pending.delete(pending.keys().next().value)
      prune()
      return id
    }
    function show(next) {
      if (next.id && !sheets.get(next.id)?.isConnected) fail('missing-style')
      if (next.plan?.size && !bindings) bindings = visualSubscriptions(root,guard)
      bindings?.swap(next.plan)
      stopRefining()
      if (next.id) root.setAttribute(attr,next.id)
      else root.removeAttribute(attr)
      if (shift && shift.read()!==next.offset) shift.write(next.offset)
      revision++
      warm=null
      pending.clear()
      refine(next)
    }
    function apply(id) {
      const next = pending.get(id)
      if (!next || !sheets.get(id)?.isConnected) fail('unknown-candidate')
      commit(next)
    }
    function commit(next) {
      show(next)
      history.splice(index+1,history.length,next)
      if (history.length>12) history.shift()
      index = history.length-1
      prune()
    }
    function call(input) {
      try {
        guard()
        if (typeof input !== 'string' || input.length>8192) fail('packet')
        const q = JSON.parse(input)
        object(q,['op','base','name','changes','candidate','delta'])
        refresh()
        if (q.op === 'catalog') return {revision,regions:names.slice(),parents:directory.parents(),customized:Object.keys(history[index].spec),
          last:history[index].last && {...history[index].last}, operations:Object.keys(ops),
          commands:['inspect','prepare','apply','present','adjust','undo','redo','stock',...(shift?['move']:[])],
          ...(shift?{shift:history[index].offset}:{})}
        if (q.op === 'inspect') {
          if (typeof q.name !== 'string' || !names.includes(q.name)) fail('unknown-region')
          const region = regions[q.name]
          // The contract describes ports, never whether or how many rows match.
          const node = region.signals || region.privateGeometry ? null : root.querySelector(region.selector)
          const rect = node?.getBoundingClientRect()
          const bounds = rect ? [rect.x,rect.y,rect.width,rect.height].map(Math.round) : null
          return {revision,...directory.describe(q.name),role:region.role,axis:region.axis,
            children:directory.children(q.name),bounds,direction:node && getComputedStyle(node).direction,
            edit:structuredClone(history[index].spec[q.name] || {})}
        }
        if (q.base !== revision) fail('stale')
        switch (q.op) {
          case 'move': {
            if (!shift) fail('operation')
            if (!Number.isInteger(q.delta)) fail('range')
            const current=history[index]
            const offset=number(shift.nudge(current.offset,number(q.delta,-256,256)),-256,256)
            if (offset===current.offset) fail('limit')
            commit({...current,offset,last:null})
            break
          }
          case 'prepare': return {revision,candidate:stage(q.changes)}
          case 'apply': apply(q.candidate); break
          case 'present': apply(stage(q.changes,input)); break
          case 'adjust': {
            const {spec,last} = history[index]
            if (!last) fail('select-parameter')
            const {name,key} = last
            apply(stage({[name]:{[key]:spec[name][key]+number(q.delta,-100,100)}}))
            break
          }
          case 'undo': case 'redo': {
            const target = index+(q.op==='undo'?-1:1)
            if (!history[target]) fail('history-limit')
            show(history[target]);index = target;prune()
            break
          }
          case 'stock': {
            commit(stock)
            break
          }
          default: fail('operation')
        }
        return {revision,applied:true,last:history[index].last && {...history[index].last},
          ...(shift?{shift:history[index].offset}:{})}
      } catch (e) {
        return {revision,error:e instanceof SyntaxError?'packet':e.message}
      }
    }
    // The local save gesture can retain one already validated sheet. No
    // command received on the stream can freeze a session or write storage.
    function freeze() {
      guard()
      const selected = history[index]
      if (!selected.id) {close();return ()=>{}}
      const sheet = sheets.get(selected.id)
      // Reloading a saved design starts with a fresh effect object. Freezing
      // cancels idle work, so finish this one drawing before detaching it.
      if (!selected.refined && hasDrawing(selected.spec)) {
        try { sheet.textContent=render(selected.id,selected.spec,96) }
        catch { /* Keep the first validated sheet on refinement failure. */ }
      }
      sheets.delete(selected.id)
      const retained = bindings
      retained?.freeze()
      bindings = undefined
      close()
      root.setAttribute(attr,selected.id)
      const unmount=()=>{
        retained?.close()
        if(root.getAttribute(attr)===selected.id) root.removeAttribute(attr)
        sheet.remove()
      }
      unmount.resetEvents=()=>retained?.reset()
      return unmount
    }
    return {call,close,freeze,preflight,brief(){guard();return directory.brief()},snapshot(){
      guard()
      return structuredClone(history[index].spec)
    }}
  }
})()
