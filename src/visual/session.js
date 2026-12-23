// Local preview engine. Only the trusted host owns nodes, selectors, data and actions.
// Each authorized caller gets a fresh closure. Never attach this function to a remote bridge.
const openVisualSession = (() => {
  let serial = 0
  const sessions = new WeakMap()
  const attr = 'data-visual-preview'
  const locked=':is([data-visual-lock],[data-visual-lock-style],[data-app-protected])'
  const unchanged=':not(:where('+locked+','+locked+' *)):not(:where(:has('+locked+')))'
  class VisualFailure extends Error {}
  const fail = code => { throw new VisualFailure(code) }
  // Host exceptions can contain private values. Only known public contract
  // errors may cross the boundary to the caller.
  const publicErrors = new Set(['invalid-layout','invalid-source','invalid-overview','group-filter-conflict','single-choice-required',
    'behavior-budget','behavior-rule','behavior-rules','behavior-state','behavior-test',
    'event','event-conflict','event-budget','event-sequence','event-unavailable','expired'])
  function failureCode(e){
    if(e instanceof SyntaxError)return 'packet'
    if(e instanceof VisualFailure)return e.message
    try{if(publicErrors.has(e?.message))return e.message}catch{}
    return 'unavailable'
  }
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
  // The formula describes a signal. A second, optional pair of functions
  // turns each sample into the boundaries of a ribbon. Both use the same
  // bounded math. Only the presentation functions have access to y.
  function expression(expr, mapped=false) {
    let count=0
    function compile(v,depth){
      if(++count>48||depth>10)fail('complexity')
      if(v==='x')return x=>x
      if(v==='phase')return (_,t)=>t
      if(mapped&&v==='y')return (_,t,y)=>y
      if(typeof v==='number'){number(v,-100,100);return ()=>v}
      if(!Array.isArray(v)||typeof v[0]!=='string'||!Object.hasOwn(ops,v[0]))fail('expression')
      const op=ops[v[0]]
      if(v.length!==op.length+1)fail('arity')
      const a=compile(v[1],depth+1)
      if(op.length===1)return (x,t,y)=>op(a(x,t,y))
      const b=compile(v[2],depth+1)
      return (x,t,y)=>op(a(x,t,y),b(x,t,y))
    }
    return compile(expr,0)
  }

  const unit = value => Math.max(-1,Math.min(1,number(value,-1e9,1e9)))
  function project(effect,band,vertical){
    const f=expression(effect.curve)
    let low,high
    if(band!=null){
      object(band,['low','high'])
      low=expression(band.low,true)
      high=expression(band.high,true)
    }
    const pair=vertical?(u,v)=>v+' '+u:(u,v)=>u+' '+v
    const position=n=>(50-45*n).toFixed(2)+'%'
    return (phase,steps)=>{
      const main=[],returning=[]
      for(let i=0;i<=steps;i++){
        const x=i/steps,y=unit(f(x,phase)),u=(i*100/steps)+'%'
        if(!low){main.push(pair(u,position(y)));continue}
        const a=unit(low(x,phase,y)),b=unit(high(x,phase,y))
        main.push(pair(u,position(Math.max(a,b))))
        returning.push(pair(u,position(Math.min(a,b))))
      }
      if(low)return 'polygon('+main.join(',')+','+returning.reverse().join(',')+')'
      return vertical?'polygon(0% 0%,'+main.join(',')+',0% 100%)':
        'polygon(0% 100%,'+main.join(',')+',100% 100%)'
    }
  }

  // Admit only declarative functions. A rejected candidate must not evict
  // the finer sampling of the current renderer. Both keys expire with history.
  const drawings=new WeakMap(),filled={}
  function sample(effect,band,steps,vertical){
    const key=band??filled
    let projections=drawings.get(effect)
    const current=projections?.get(key)
    if(current&&current.steps>=steps&&current.vertical===vertical)return current.paths
    const plot=project(effect,band,vertical)
    const paths=Array.from({length:effect.period===undefined?1:13},(_,i)=>plot(i/12,steps))
    if(!projections)drawings.set(effect,projections=new WeakMap())
    projections.set(key,{steps,vertical,paths})
    return paths
  }

  // Semantic state is a local input to a pure display program. Its value
  // stays local. Logical edges follow writing direction.
  const sides=['top','bottom','start','end']
  function indicatorCSS(scope,region,program,plan) {
    if(!region.indicator)fail('unsupported-indicator')
    object(program,['from','edges','color','size','during','layers'])
    const {from,edges,color,size=2,during,layers}=program
    if(!Array.isArray(edges)||!edges.length||edges.length>4||
       new Set(edges).size!==edges.length||edges.some(x=>!sides.includes(x)))fail('edges')
    if(typeof color!=='string'||color.length!==7||!/^#[\da-f]{6}$/i.test(color))fail('color')
    number(size,1,3)
    const match=visualPredicate(region.indicator.signals)(from)
    const gate=during==null?'':':where('+visualConditions(region.indicator,plan)(during)+')'
    // An adapter may supply at most three numeric strokes. No raw paint,
    // content, tag, event, URL, layout or activation is accepted here.
    const strokes=layers===undefined?[{scale:1}]:layers
    if(!Array.isArray(strokes)||!strokes.length||strokes.length>3)fail('indicator-layers')
    const paint=rtl=>strokes.map(layer=>{
      object(layer,['scale','opacity','softness'])
      const px=number(layer.scale,.5,1)*size
      const blur=number(layer.softness===undefined?0:layer.softness,0,3)
      const alpha=number(layer.opacity===undefined?1:layer.opacity,.15,1)
      const ink=color+Math.round(alpha*255).toString(16).padStart(2,'0')
      if(edges.length===4)return 'inset 0 0 '+blur+'px '+px+'px '+ink
      return edges.map(side=>{
        const dy=side==='top'?px:side==='bottom'?-px:0
        const dx=dy?0:((side==='end')===rtl?px:-px)
        return 'inset '+dx+'px '+dy+'px '+blur+'px '+ink
      }).join(',')
    }).join(',')
    const target=scope+gate+' '+region.selector+unchanged+':where('+match+'):not(:focus-visible)'
    const rule=(dir,ink)=>target+dir+'{box-shadow:'+ink+'!important}'
    const normal=paint(false),reverse=paint(true)
    return '@media not (forced-colors:active){'+rule('',normal)+
      (reverse===normal?'':rule(':dir(rtl)',reverse))+'}'
  }

  function rules(scope, region, change, id, steps=48, plan) {
    if ((region.states || region.parameters) && Object.hasOwn(change,'when')) {
      const {when,...base} = change
      const css = Object.keys(base).length ? rules(scope,region,base,id,steps,plan) : ''
      const reactive = compileVisualBehavior({scope,states:region.states||{},events:region.events,plan,rules:when,
        render:(target,set,index)=>rules(target,region,set,id+'b'+index,steps,plan)})
      return css+'\n'+reactive
    }
    if(region.node){
      object(change,['style'])
      return region.css(scope,change.style)
    }
    const {selector, slots, axis, parameters, decoration} = region
    // Only a display-only projection may bind to item data. No user
    // expression can alter its geometry, action target, stacking or order.
    if (region.signals) {
      object(change,['from','effect','during','band'])
      if (!change.effect || change.effect.period !== undefined) fail('static-effect')
    }
    const match = region.signals ? ':where('+visualPredicate(region.signals)(change.from)+')' : ''
    const target = scope+' '+selector+unchanged+match
    const pieces = []
    const slotNames = Object.keys(slots || {})
    const keys = Object.keys(parameters || {})
    object(change,[...keys,...(region.signals?['from']:[]),...(slots?['order']:[]),...(decoration?['effect','band']:[]),...(region.events?['during']:[])])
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
    if ((Object.hasOwn(change,'during')||Object.hasOwn(change,'band')) && !change.effect) fail('missing-effect')
    if (Object.hasOwn(change,'effect')) {
      const effect = change.effect
      object(effect,['height','color','curve','period'])
      const height = number(effect.height,1,decoration)
      const color = effect.color
      if (typeof color !== 'string' || color.length!==7 || !/^#[\da-f]{6}$/i.test(color)) fail('color')
      const duration = effect.period===undefined ? null : number(effect.period,1200,12000)
      const paths = sample(effect,change.band,steps,region.edge==='start')
      // No per-record animation. The marker occupies space inside the
      // existing gutter and never participates in hit testing or layout.
      const condition = change.during == null ? '' : ':where('+visualConditions(region,plan)(change.during)+')'
      const paint = scope+condition+' '+selector+match
      if (region.edge==='start') {
        return paint+'::before{content:"";position:absolute;inset-block:17%;inset-inline-start:1px;width:'+
          height+'px;pointer-events:none;opacity:.85;background:'+color+';clip-path:'+paths[0]+'}'
      }
      const layer = paint+'::after'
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
  function visualDirectory(regions,names,port) {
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
        const r=regions[name],shortcut=port?.describe(r)
        descriptions.set(name,{
          ...(parents.has(name)?{parent:parents.get(name)}:{}),
          ...(r.within?{within:r.within}:{}),
          ...(r.strip?{strip:r.strip}:{}),
          ...(r.summary?{summary:r.summary}:{}),
          ...(r.flow?{flow:r.flow}:{}),
          slots:Object.keys(r.slots||{}),
          ...(shortcut?{shortcut}:{}),
          ...(r.indicator?{indicator:{version:1,signals:Object.keys(r.indicator.signals),edges:sides,
            events:Object.keys(r.indicator.events||{}),states:Object.keys(r.indicator.states||{})}}:{}),
          ranges:Object.fromEntries(Object.entries(r.parameters||{}).map(([key,p])=>[key,p.slice(1)])),
          ...(r.events?{events:Object.keys(r.events)}:{}),
          ...(r.signals?{signals:Object.keys(r.signals)}:{}),
          ...(r.states?{states:Object.keys(r.states)}:{}),
          decorationHeight:r.decoration,
          ...(r.decoration?{band:{version:1,variables:['x','phase','y']}}:{})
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

  return function open({root, regions, authorized, signal, shift, allowCompare=false, port=null, lifetime=120000,
                        discover=regions===undefined, restoreKeys=[], indicatorInputs=null, collection=null,selectLocal=null,nodeRoot=root}) {
    if (!root?.isConnected || sessions.has(root) || root.hasAttribute(attr) ||
        !signal || signal.aborted || authorized() !== true) fail('unavailable')
    number(lifetime,1,1200000)
    const expires = performance.now()+lifetime
    // Scope follows the user's grant. Semantic names are shortcuts into it.
    const tree=typeof visualNodeTree==='function'&&nodeRoot&&root.contains(nodeRoot)?
      visualNodeTree(nodeRoot,fail,indicatorInputs||regions?.field,root):null
    const loading=new Map()
    // An isolated field or remote preview has no access to surrounding choices.
    let selections=tree&&nodeRoot===root&&typeof localAppActions!=='undefined'?localAppActions.signals?.(root):null
    function cancelPaint(){
      const previous=[...loading.values()]
      loading.clear()
      // Invalidate now. Run factory teardown after history commits to
      // prevent synchronous cancellation hooks from reentering activation.
      for(const controller of previous)queueMicrotask(()=>controller.abort())
    }
    const fixed=collection?{...regions,overview:{role:'local overview',privateGeometry:true,
      summary:collection.contract},...(collection.flow?{layout:{role:'collection layout',privateGeometry:true,
      flow:collection.flow}}:{})}:regions||{}
    const discoverNow=()=>discover ? discoverVisualRegions(root,restoreKeys,indicatorInputs) : {}
    function known(source){
      if(!collection||collection.available())return {...source,...fixed}
      return source
    }
    const inferred=discoverNow()
    regions=known(inferred)
    let names=Object.keys(regions)
    let directory=visualDirectory(regions,names,port)
    const signature=active=>Object.entries(active).map(([name,r])=>r.strip?name+'@'+r.strip.order:name).join(',')
    const dataVersion=()=>typeof localAppActions==='undefined'?0:localAppActions.generation(nodeRoot)
    let fingerprint=signature(regions),observedVersion=dataVersion()
    function refresh(){
      const version=dataVersion()
      const moved=tree?.changed()||version!==observedVersion
      if(!discover&&!moved)return
      const next=discoverNow()
      const active=known(next)
      const key=signature(active)
      if(key===fingerprint&&!moved)return
      // A different contract invalidates queued edits. Retain dormant rules
      // for undo and local save, without exposing absent targets for editing.
      const keys=Object.keys(active)
      const index=visualDirectory(active,keys,port)
      regions={...regions,...active}
      names=keys
      directory=index
      fingerprint=key
      observedVersion=version
      revision++
      cancelPaint()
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
    let bindings,control,overview,layout,sourceLifetime
    function render(id,spec,steps,plan=new Map(),offer={}) {
      const scope='['+attr+'="'+id+'"]'
      return Object.entries(spec).map(([name,edit],i)=>{
        const region=regions[name],{shortcut,indicator,...style}=edit
        if(region.summary)return ''
        if(region.flow)return collection.layoutCSS(scope,edit)
        let css=''
        if(shortcut!==undefined){
          object(shortcut,['action','version','during'])
          const contract=port?.describe(region)
          if(!contract||!contract.actions.includes(shortcut.action)||
              (shortcut.version!==undefined&&shortcut.version!==contract.version))fail('unsupported-shortcut')
          if(offer.control)fail('control-budget')
          const condition=scope+(shortcut.during==null?'':visualConditions(region,plan)(shortcut.during))
          offer.control={condition,target:region.textTarget,action:shortcut.action}
          css=condition+' '+region.selector+unchanged+'{--rt-inset:48px}'+
            condition+' '+region.selector+unchanged+' > .rtShortcut{display:inline-flex}'
        }
        if(indicator!==undefined)css+=indicatorCSS(scope,region,indicator,plan)
        return css+(Object.keys(style).length?rules(scope,region,style,id+'x'+i,steps,plan):'')
      }).join('\n')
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
      const restore=layout&&collection.capture()
      closed = true
      tree?.close()
      sourceLifetime?.abort()
      cancelPaint()
      control?.close()
      overview?.close()
      warm = null
      bindings?.close()
      selections?.stop()
      stopRefining()
      clearTimeout(timer)
      signal.removeEventListener('abort',close)
      // A locally retained sheet must not keep the old voice session alive.
      signal=authorized=shift=null
      root.removeAttribute(attr)
      restore?.()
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
      const keep = new Set([...history,...pending.values()].flatMap(v=>(v.options||[v]).map(item=>item.id)))
      for (const [id,style] of sheets) {
        if (!keep.has(id)) {style.remove(); sheets.delete(id)}
      }
    }
    function compile(changes) {
      // A saved design can be installed before the host has republished
      // its first list. A voice request cannot target an absent source.
      const dormant=collection&&revision===0?['overview','layout'].filter(key=>
        fixed[key]&&restoreKeys.includes(key)&&!names.includes(key)):[]
      for(const key of dormant)regions[key]=fixed[key]
      const handles=Object.keys(changes||{}).filter(key=>tree?.has(key))
      object(changes,[...names,...dormant,...handles])
      for(const name of handles)if(changes[name]!==null)
        regions[name]=tree.bind(name,!revision&&restoreKeys.includes(name))
      const targets = Object.keys(changes)
      if (!targets.length) fail('empty-change')
      const current = history[index]
      const spec = {...current.spec}
      for(const name of Object.keys(spec))if(tree?.has(name)&&!tree.known(name))delete spec[name]
      let last = null
      const checks=[]
      for (const name of targets) {
        const change = changes[name]
        if (change === null) {delete spec[name]; continue}
        if (!change || Object.getPrototypeOf(change)!==Object.prototype ||
            !Object.keys(change).length) fail('empty-change')
        if(regions[name].strip?.order===0 && !(revision===0&&restoreKeys.includes(name))) fail('strip-unavailable')
        const before = spec[name]
        if(regions[name].flow){
          spec[name]=collection.compileLayout(before,change)
          continue
        }
        if(regions[name].summary){
          spec[name]=collection.compile(before,change)
          continue
        }
        spec[name] = {...before,...change}
        if(regions[name].node){
          object(change,['style','when'])
          regions[name].validate(change)
          if(Object.hasOwn(change,'style')){
            if(!change.style||Object.getPrototypeOf(change.style)!==Object.prototype||!Object.keys(change.style).length)fail('style')
            spec[name].style={...before?.style,...change.style}
          }
          continue
        }
        if(Object.hasOwn(change,'indicator')){
          if(!regions[name].indicator)fail('unsupported-indicator')
          if(change.indicator===null){
            delete spec[name].indicator
            if(!Object.keys(spec[name]).length)delete spec[name]
          }else{
            object(change.indicator,['from','edges','color','size','during','layers'])
            if(!Object.keys(change.indicator).length)fail('empty-change')
            spec[name].indicator={...before?.indicator,...change.indicator}
            // The event compiler accepts a single start event both as a
            // string and a one-element sequence. Receipts and saved designs
            // use one stable form without changing multi-step input order.
            const gate=spec[name].indicator.during
            if(Array.isArray(gate)&&gate.length===3&&gate[0]==='until'&&
               Array.isArray(gate[1])&&gate[1].length===1&&typeof gate[1][0]==='string'){
              spec[name].indicator.during=['until',gate[1][0],gate[2]]
            }
          }
        }
        if(Object.hasOwn(change,'shortcut')){
          if(!port?.describe(regions[name]))fail('unsupported-shortcut')
          if(change.shortcut===null){
            delete spec[name].shortcut
            if(!Object.keys(spec[name]).length)delete spec[name]
          }else{
            object(change.shortcut,['version','action','during'])
            if(!Object.keys(change.shortcut).length)fail('empty-change')
            spec[name].shortcut={version:1,...before?.shortcut,...change.shortcut}
          }
        }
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
          if (!Object.hasOwn(region.parameters || {},key)) continue
          last = {name,key,value:change[key]}
          // Only signed, singleton shells opt in. Never read from inferred
          // families, records or a state-dependent rule, even on a retry.
          if(checks.length<6 && fixed[name]===region && region.observeStyle===true &&
             (!region.privateGeometry||region.textTarget) && !region.signals && !region.divider &&
             !spec[name]?.when?.length && ['border-radius','row-gap','column-gap'].includes(region.parameters[key][0]))
            checks.push({name,key})
        }
      }
      const id = 'view'+(++serial)
      if (JSON.stringify(spec).length>8192) fail('budget')
      if (Object.values(spec).reduce((n,c)=>n+(Array.isArray(c.when)?c.when.length:0),0)>8) fail('behavior-budget')
      const plan = new Map()
      const offer={}
      const css = render(id,spec,48,plan,offer)
      if(plan.selections){
        const restoring=!revision&&targets.every(k=>restoreKeys.includes(k))
        const projected=changes.overview&&spec.overview?.controls?.length?
          collection?.choiceInputs?.(spec.overview,current.spec.overview):null
        if(!selections?.accepts(plan.selections,current.plan?.selections,restoring,projected))fail('behavior-state')
      }
      return {id,spec,plan,last,checks,control:offer.control,offset:current.offset,css}
    }
    // One private, detached plan per active turn. No listener, applied style,
    // history entry, storage or public candidate is touched until approval.
    // Local hints and explicit tool calls share the same pointer. The
    // transient overlay does not participate in permission or undo state.
    function pointerAlive(){
      return !closed&&root.isConnected&&performance.now()<expires&&authorized()===true
    }
    function hint(text){
      if(!tree||!text)return tree?.unpoint()
      try{guard();return tree.spoken(text,pointerAlive)}catch{tree.unpoint()}
    }
    function uniqueTarget(name){
      if(!names.includes(name))return null
      const region=regions[name]
      if(region.signals||!region.selector)return false
      // A scoped field can point to its own shell. Never reveal how many
      // descendants match a private family, or return field geometry.
      if(region.privateGeometry)return nodeRoot.matches(region.selector)?nodeRoot:null
      const matches=root.querySelectorAll(region.selector)
      return matches.length===1?matches[0]:null
    }
    function indicate(name){
      if(typeof name!=='string'||!tree)return false
      const target=tree.known(name)?name:uniqueTarget(name)
      return !!target&&tree.point(target,pointerAlive)
    }
    function preflight(input) {
      guard()
      if(typeof input!=='string'||input.length>8192)return
      const q=JSON.parse(input)
      object(q,['op','base','changes'])
      if(q.op!=='present'||q.base!==revision)return
      const entry=warm={input,compiled:compile(q.changes)}
      const targets=Object.keys(q.changes)
      if(targets.length===1)try{
        const name=targets[0]
        if(indicate(name)){
          // Guard both semantic aliases and tree handles. Class-only changes,
          // occlusion and scroll can occur without a new structural revision.
          entry.current=()=>false
          const capture=tree.capture(tree.known(name)?null:node=>uniqueTarget(name)===node)
          if(capture)entry.current=capture
        }
      }catch{tree?.unpoint()}
      return ()=>{if(warm===entry)warm=null}
    }
    function materialize({css,...view}) {
      const {id}=view
      const sheet = root.ownerDocument.createElement('style')
      sheet.textContent = css
      root.ownerDocument.head.append(sheet)
      if (!sheet.sheet || (css && !sheet.sheet.cssRules.length)) {sheet.remove();fail('style-blocked')}
      view.ruleCount=sheet.sheet.cssRules.length
      sheets.set(id,sheet)
      return view
    }
    function stage(changes,input) {
      const view=materialize(warm&&warm.input===input?warm.compiled:compile(changes))
      const {id}=view
      pending.set(id,view)
      if (pending.size>3) pending.delete(pending.keys().next().value)
      prune()
      return id
    }
    function observe(next) {
      const checked=[]
      for(const {name,key} of next.checks){
        const region=fixed[name],property=region.parameters[key][0]
        const node=root.querySelector(region.selector)
        if(!node||node.closest('[hidden],[inert],[data-private],[data-visual-private],[data-auth],[data-app-protected]'))continue
        const style=root.ownerDocument.defaultView.getComputedStyle(node)
        if(style.display==='none'||style.visibility!=='visible')continue
        const text=style.getPropertyValue(property)
        const px=text.endsWith('px')?Number(text.slice(0,-2)):NaN
        if(!Number.isFinite(px)||Math.abs(px-next.spec[name][key])>.01){
          // Transient intermediate frames are not stable measurements.
          if(node.getAnimations?.().some(a=>a.transitionProperty===property ||
             property==='border-radius'&&/^border-(top|bottom)-(left|right)-radius$/.test(a.transitionProperty)))continue
          fail('style-conflict')
        }
        checked.push({name,key,kind:'computed-style'})
      }
      return checked.length?checked:undefined
    }
    // A detached proposal can sit across multiple host updates. Recheck
    // its layer on every activation, including private and inferred regions,
    // without asking the document which elements or records matched.
    function requireLayer(next){
      if(!next.id)return
      const layer=sheets.get(next.id)
      if(!layer?.isConnected)fail('missing-style')
      if(!layer.sheet || layer.sheet.disabled || layer.media ||
         layer.sheet.cssRules.length!==next.ruleCount)fail('style-blocked')
    }
    let localGesture=false
    function show(next,verify=false) {
      requireLayer(next)
      if(!localGesture&&overview?.permits&&!overview.permits(next.spec.overview))fail('locked')
      for(const name of Object.keys(next.spec))if(regions[name]?.node)regions[name].target()
      for(const name of Object.keys(next.spec))if(regions[name]?.node)regions[name].mount()
      const restore=collection&&layout!==next.spec.layout?collection.capture():null
      const probe=verify===true&&next.checks?.length
      const previous=probe?root.getAttribute(attr):null
      let checked
      try{
        // Swap only the scoped stylesheet in this task. A conflict must
        // not advance history, replace listeners or cancel prior work.
        if(probe){
          root.setAttribute(attr,next.id)
          checked=observe(next)
          guard()
        }
        if(next.plan?.size&&!bindings)bindings=visualSubscriptions(root,guard)
        bindings?.swap(next.plan)
      }catch(e){
        if(probe&&!closed){
          if(previous===null)root.removeAttribute(attr)
          else root.setAttribute(attr,previous)
          restore?.()
          guard()
        }
        throw e
      }
      stopRefining()
      layout=next.spec.layout
      if(!probe){
        if(next.id)root.setAttribute(attr,next.id)
        else root.removeAttribute(attr)
      }
      if (shift && shift.read()!==next.offset) shift.write(next.offset)
      if(collection&&next.spec.overview){
        overview??=collection.connect(guard,(patch,manual)=>{
          guard()
          refresh()
          const command={op:'present',base:revision,changes:{overview:patch}}
          localGesture=manual===true
          try{return (selectLocal?selectLocal(command):call(JSON.stringify(command))).applied===true}
          finally{localGesture=false}
        })
        overview.swap(next.spec.overview)
      }else{overview?.close();overview=undefined}
      restore?.()
      if(next.control){
        control??=port.attach(root,guard)
        control.swap(next.control)
      }else{control?.close();control=undefined}
      selections?.swap(next.plan?.selections)
      revision++
      warm=null
      pending.clear()
      cancelPaint()
      refine(next)
      return checked
    }
    function apply(id,verify) {
      const next = pending.get(id)
      if (!next || !sheets.get(id)?.isConnected) fail('unknown-candidate')
      return commit(refineChoice(next),verify)
    }
    function present(changes,input,verify){
      // A failed immediate edit must not evict another prepared candidate.
      const prepared=warm?.input===input?warm:null
      if(prepared?.current&&!prepared.current())fail('target-lost')
      const candidate=materialize(prepared?prepared.compiled:compile(changes))
      try{return commit(refineChoice(candidate),verify)}
      catch(e){prune();throw e}
    }
    function commit(next,verify) {
      const checked=show(next,verify)
      history.splice(index+1,history.length,next)
      while(history.length>12||new Set(history.flatMap(v=>(v.options||[v]).map(o=>o.id))).size>16)history.shift()
      index = history.length-1
      prune()
      return checked
    }
    // A choice is a reversible local presentation action. The original and
    // alternatives are ordinary compiled views, with no nested histories.
    // Only the selected one owns subscriptions. No action runs at staging.
    function plain(entry) {
      const {options,choice,...view}=entry
      return view
    }
    function comparison() {
      const current=history[index]
      return current?.options?{comparison:{count:current.options.length-1,selected:current.choice}}:{}
    }
    function alternative(choice) {
      const current=history[index]
      if(!allowCompare||!Number.isInteger(choice)||choice<0||choice>= (current.options?.length??0))
        fail('unknown-choice')
      return current.options[choice]
    }
    function compare(variants,verify) {
      if(!allowCompare||!Array.isArray(variants)||variants.length<2||variants.length>3)fail('variants')
      const options=[plain(history[index])]
      try{
        // Resolve all siblings from the same live recipe. Do not consume
        // earlier prepared candidates or touch the host on partial failure.
        for(const patch of variants)options.push(materialize(compile(patch)))
        if(new Set(options.slice(1).map(v=>JSON.stringify(v.spec))).size!==variants.length)fail('duplicate-choice')
        return commit({...options[1],options,choice:1},verify)
      }finally{prune()}
    }
    function choose(choice,verify) {
      const next=alternative(choice),current=history[index]
      if(choice===current.choice)fail('already-selected')
      const selected={...next,choice,options:current.options}
      // Browsing a hundred times still costs one undo step. A real edit
      // to a selected alternative gets its own immutable history entry.
      const checked=show(selected,choice!==0&&verify)
      history[index]=selected
      prune()
      return checked
    }
    function refineChoice(next) {
      const {choice,options}=history[index]
      if(!choice)return next
      const copy=options.slice()
      copy[choice]=next
      return {...next,options:copy,choice}
    }
    function call(input,verify=false) {
      try {
        guard()
        if (typeof input !== 'string' || input.length>8192) fail('packet')
        const q = JSON.parse(input)
        object(q,['op','base','name','changes','candidate','delta',
          ...(q.op==='tree'?['start','match','since']:q.op==='point'?['match']:[]),
          ...(allowCompare&&q.op==='compare'?['variants']:[]),
          ...(allowCompare&&['choose','inspect'].includes(q.op)?['choice']:[])])
        if(q.op==='compare'||q.op==='choose'){
          if(!allowCompare)fail('operation')
          object(q,['op','base',q.op==='compare'?'variants':'choice'])
        }
        refresh()
        if(q.op==='tree'&&tree){
          if(Object.hasOwn(q,'since')){
            object(q,['op','base','since'])
            return {revision,...tree.since(q.since)}
          }
          object(q,['op','name','start','base','match'])
          const name=Object.hasOwn(q,'match')?tree.find(q.match,q.name):q.name
          return {revision,...tree.read(name,q.start)}
        }
        if(q.op==='point'&&tree){
          object(q,['op','name','base','match'])
          if(q.base!==revision)fail('stale')
          tree.unpoint()
          const name=Object.hasOwn(q,'match')?tree.find(q.match,q.name):q.name
          if(!indicate(name))fail('unclear-target')
          return {revision,indicated:true,applied:false}
        }
        if (q.op === 'catalog') return {revision,...comparison(),
          ...(allowCompare?{history:{canUndo:index>0,canRedo:index+1<history.length}}:{}),regions:names.slice(),parents:directory.parents(),customized:Object.keys(history[index].spec),
          last:history[index].last && {...history[index].last}, operations:Object.keys(ops),
          commands:['inspect',...(tree?['tree','point']:[]),'prepare','apply','present','adjust','undo','redo','stock',...(allowCompare?['compare','choose']:[]),...(shift?['move']:[])],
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
            edit:structuredClone((Object.hasOwn(q,'choice')?alternative(q.choice):history[index]).spec[q.name] || {})}
        }
        if (q.base !== revision) fail('stale')
        let checked
        switch (q.op) {
          case 'move': {
            if (!shift) fail('operation')
            if (!Number.isInteger(q.delta)) fail('range')
            const current=history[index]
            const offset=number(shift.nudge(current.offset,number(q.delta,-256,256)),-256,256)
            if (offset===current.offset) fail('limit')
            commit(refineChoice({...plain(current),offset,last:null}))
            break
          }
          case 'compare': checked=compare(q.variants,verify); break
          case 'choose': checked=choose(q.choice,verify); break
          case 'prepare': return {revision,candidate:stage(q.changes)}
          case 'apply': checked=apply(q.candidate,verify); break
          case 'present': checked=present(q.changes,input,verify); break
          case 'adjust': {
            const {spec,last} = history[index]
            if (!last) fail('select-parameter')
            const {name,key} = last
            checked=present({[name]:{[key]:spec[name][key]+number(q.delta,-100,100)}},input,verify)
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
        return {revision,applied:true,...(temporary()?{previewOnly:true}:{}),...(checked?{checked}:{}),...comparison(),last:history[index].last && {...history[index].last},
          ...(shift?{shift:history[index].offset}:{})}
      } catch (e) {
        return {revision,error:failureCode(e)}
      }
    }
    // The local save gesture can retain one already validated sheet. No
    // command received on the stream can freeze a session or write storage.
    function temporary(){
      return Object.keys(history[index].spec).some(name=>name.startsWith('node_'))
    }
    function freeze() {
      guard()
      if(temporary())fail('temporary')
      const selected = history[index]
      for(const [name,change] of Object.entries(selected.spec))if(regions[name]?.node)regions[name].validate(change)
      if (!selected.id) {close();return ()=>{}}
      requireLayer(selected)
      const sheet = sheets.get(selected.id)
      // Reloading a saved design starts with a fresh effect object. Freezing
      // cancels idle work, so finish this one drawing before detaching it.
      if (!selected.refined && hasDrawing(selected.spec)) {
        try { sheet.textContent=render(selected.id,selected.spec,96) }
        catch { /* Keep the first validated sheet on refinement failure. */ }
      }
      const retainedSummary=overview
      retainedSummary?.freeze()
      overview=undefined
      const retainedControl=control
      retainedControl?.freeze()
      control=undefined
      const retainedChoices=selections
      selections=undefined
      const retained = bindings
      retained?.freeze()
      sheets.delete(selected.id)
      bindings = undefined
      layout=undefined
      const unmark=tree?.close(selected.spec)
      close()
      root.setAttribute(attr,selected.id)
      const unmount=()=>{
        const restore=selected.spec.layout&&root.getAttribute(attr)===selected.id&&collection.capture()
        retainedSummary?.close()
        retainedControl?.close()
        retained?.close()
        retainedChoices?.stop()
        unmark?.()
        if(root.getAttribute(attr)===selected.id) root.removeAttribute(attr)
        sheet.remove()
        restore?.()
      }
      unmount.resetEvents=()=>{retainedControl?.reset();retained?.reset()}
      return unmount
    }
    // A voice acknowledgement describes the registered recipe, never the
    // actual match, current input step, underlying data or host selectors.
    function display() {
      guard()
      return structuredClone(Object.entries(history[index].spec).filter(([name])=>
        (!regions[name].strip||(names.includes(name)&&regions[name].strip.order!==0)) && (!(name==='overview'||name==='layout')||!collection||collection.available())).map(([region,part])=>({
        region,drawing:!!part.effect,during:part.during??null,
        ...(part.style?{style:part.style}:{}),
        ...(region==='overview'&&collection?{summary:part}:{}),
        ...(region==='layout'&&collection?{flow:part}:{}),
        ...(part.shortcut?{shortcut:part.shortcut}:{}),
        ...(part.indicator?{indicator:part.indicator}:{}),
        ...(part.effect?{renderer:part.band?'band':'fill'}:{}),
        ...(part.effect?{color:part.effect.color,height:part.effect.height}:{}),
        ...(part.from!==undefined?{from:part.from}:{}),
        ...(part.when?{conditions:part.when.map(r=>r.if)}:{})
      })))
    }
    // Direct, trusted host API. It is deliberately absent from the model's
    // command parser, index, persistence and transport. Resolve a name within
    // the existing grant, without handing the adapter a new permission.
    async function replaceSource({prepare,signal:cancel}={}){
      try{guard();refresh()}catch{return {error:'expired'}}
      if(!collection?.available()||!names.includes('overview'))return {error:'unsupported'}
      sourceLifetime??=new AbortController()
      return collection.replaceSource({prepare,signal:sourceLifetime.signal,cancel,allowed(){
        try{guard();return true}catch{return false}
      }})
    }
    async function replaceInput({region,event,prepare,signal:cancel}={}) {
      try{guard();refresh()}catch{return {error:'expired'}}
      if(typeof region!=='string'||!names.includes(region)||
         typeof event!=='string'||typeof prepare!=='function')return {error:'unsupported'}
      const port=regions[region],events=port.events||port.indicator?.events
      if(!Object.hasOwn(events||{},event))return {error:'unsupported'}
      if(!bindings)return {error:'inactive'}
      return bindings.replace(events[event],prepare,cancel)
    }
    // A signed renderer factory may run asynchronously. It receives only
    // a version, kind and cancellation signal. It returns a portable paint
    // program. Receipt, history and persistence use the same validator as
    // model-authored changes. No factory or callback enters the recipe.
    async function replaceRenderer({region,prepare,signal:cancel}={}) {
      try{guard();refresh()}catch{return {error:'expired'}}
      if(typeof region!=='string'||!names.includes(region)||!regions[region].indicator||
         typeof prepare!=='function')return {error:'unsupported'}
      if(!history[index].spec[region]?.indicator)return {error:'inactive'}
      if(cancel?.aborted)return {error:'cancelled'}
      const base=revision,owner=new AbortController(),stop=()=>owner.abort()
      const previous=loading.get(region)
      loading.set(region,owner)
      previous?.abort()
      const current=()=>!closed&&!owner.signal.aborted&&loading.get(region)===owner&&revision===base
      let timer
      try {
        cancel?.addEventListener('abort',stop,{once:true})
        if(!current())return {error:'cancelled'}
        const cancelled=new Promise(done=>owner.signal.addEventListener('abort',()=>done(null),{once:true}))
        timer=setTimeout(stop,5000)
        const result=await Promise.race([cancelled,prepare({kind:'inset',version:1,signal:owner.signal})])
        if(!current())return {error:'cancelled'}
        guard()
        refresh()
        if(!current())return {error:'cancelled'}
        object(result,['kind','version','layers'])
        if(result.kind!=='inset'||result.version!==1||!Array.isArray(result.layers))return {error:'incompatible'}
        const layers=structuredClone(result.layers)
        if(!current())return {error:'cancelled'}
        return call(JSON.stringify({op:'present',base,changes:{[region]:{indicator:{layers}}}}))
      }catch{return {error:current()?'renderer-unavailable':'cancelled'}}
      finally{
        clearTimeout(timer)
        cancel?.removeEventListener('abort',stop)
        if(loading.get(region)===owner)loading.delete(region)
        stop()
      }
    }

    function capture(){
      guard()
      const reference=tree?.capture()
      if(!reference)return null
      return (match,scope)=>pointerAlive()?reference(match,scope):null
    }
    // Called immediately after the same voice owner's catalog or edit.
    // Never rebuild the semantic index just to remeasure one viewed page.
    function readChange(cursor,base){
      guard()
      if(!tree||base!==revision)fail('stale')
      const result=tree.since(cursor)
      guard()
      return result
    }
    return {call,close,freeze,preflight,hint,capture,readChange,display,temporary,expose(node){guard();return tree?.expose(node)},replaceSource,replaceInput,replaceRenderer,
      choiceInputs(){guard();return selections?.catalog()},
      choiceDirectory(){
        guard()
        return selections?.directory(node=>{guard();return tree.expose(node)},tree.pin)
      },
      overview(limit){guard();return tree?.overview(limit)},
      brief(){guard();return directory.brief()},snapshot(){
      guard()
      // The local save path serializes a snapshot before detaching the
      // listeners. An inactive staged layer must never become a default.
      requireLayer(history[index])
      return structuredClone(history[index].spec)
    }}
  }
})()
