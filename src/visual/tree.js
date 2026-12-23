// The packer derives opaque references only from static shell markup. Runtime
// content, labels, list indices and browser-generated IDs are never identities.
const visualIdentity=(()=>{
  const keys=new Map([/*STATIC_VISUAL_KEYS*/])
  const ids=new Map([...keys].map(([id,[token]])=>[token,id]))
  const explicit=/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/
  const compiled=/^s_[0-9a-f]{20}$/
  const boundary='[data-visual-private],[data-private],[data-auth],[data-app-protected],[data-visual-editor],[contenteditable],'+
    '[type=password],[autocomplete~=one-time-code],[autocomplete~=current-password],[autocomplete~=new-password],'+
    '[role=log],[role=feed],[role=listbox],iframe,object,embed,script,style,template,noscript'
  function shape(node){
    // Values come only from the built-in element vocabulary. No type labels
    // from arbitrary custom elements, input content or credentials are stored.
    const tag=node.localName
    if(!/^[a-z][a-z0-9]{0,16}$/.test(tag))return null
    const role=node.getAttribute('role')||''
    const type=/^(input|button)$/.test(tag)?node.type:''
    if(!/^(?:|button|tab|navigation|toolbar|group|search|banner|tablist|region|main|heading|tabpanel|img|switch|checkbox|radio|presentation|none)$/.test(role))return null
    return tag+'/'+role+'/'+type
  }
  function find(root,key){
    if(!explicit.test(key)||key==='root')return null
    const id=ids.get(key)
    if(!id&&compiled.test(key))return null
    const selector=id?'[id="'+id+'"]':'[data-visual-key="'+key+'"]'
    const matches=root.querySelectorAll(selector)
    if(matches.length!==1)return null
    const node=matches[0]
    if(id&&node.localName!==keys.get(id)[1])return null
    if(id&&node.hasAttribute('data-visual-key'))return null
    return node.closest(boundary)?null:node
  }
  function reference(root,node){
    if(!node||node===root||!root.contains(node)||node.closest(boundary))return null
    const stated=node.getAttribute('data-visual-key')
    if(stated!=null)return explicit.test(stated)&&!compiled.test(stated)&&stated!=='root'?stated:null
    const signed=keys.get(node.getAttribute('id'))
    return signed&&signed[1]===node.localName?signed[0]:null
  }
  function key(root,node){
    const name=reference(root,node)
    return name&&find(root,name)===node?name:null
  }
  function structure(records){
    for(const r of records){
      if(r.type==='attributes')return true
      if(!r.target.closest(boundary)&&[r.addedNodes,r.removedNodes].some(list=>
         Array.prototype.some.call(list,n=>n.nodeType===1)))return true
    }
    return false
  }
  return {key,find,reference,shape,boundary,structure}
})()

// One lock store per visual surface, independent of designs and undo stacks.
// Remounting a node can restore a lock, never a grant to read it or activate it.
function visualLocks(root,namespace){
  const storage=namespace+'.locks.v1'
  const active=new Map(),local=new WeakSet(),temporary=new Set()
  let observer,disposed=false,owned=new Map()
  const attr='data-visual-lock'
  function load(){
    try{
      const value=localStorage.getItem(storage)
      if(!value)return new Map()
      if(value.length>16384)return null
      const saved=JSON.parse(value)
      if(!Array.isArray(saved)||saved.length>128||saved.some(record=>
         !Array.isArray(record)||record.length!==2||typeof record[0]!=='string'||
         !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(record[0])||
         typeof record[1]!=='string'||!/^([a-z0-9]+)\/[a-z]*\/[a-z-]*$/.test(record[1])||record[1].length>64))return null
      return new Map(saved)
    }catch{return null}
  }
  function release(node){
    if(node?.getAttribute(attr)==='personal'&&local.has(node))node.removeAttribute(attr)
    if(node)local.delete(node)
  }
  function mark(node){
    node.setAttribute(attr,'personal')
    local.add(node)
  }
  function reconcile(){
    if(disposed)return
    for(const [key,node] of active){
      // A duplicate must never disarm a lock on a known, still-live node.
      // Only a new binding needs an unambiguous lookup.
      if(!owned.has(key)||visualIdentity.reference(root,node)!==key||visualIdentity.shape(node)!==owned.get(key)){
        release(node)
        active.delete(key)
      }
    }
    for(const [key,type] of owned){
      const node=active.get(key)||visualIdentity.find(root,key)
      if(!node||visualIdentity.shape(node)!==type)continue
      if(node.getAttribute(attr)==='personal')local.add(node)
      else if(!node.hasAttribute(attr))mark(node)
      if(local.has(node))active.set(key,node)
    }
    if(!owned.size){observer?.disconnect();observer=null;return}
    if(observer)return
    observer=new MutationObserver(records=>{
      // Typing, scrolling and list churn below a record boundary do no work.
      if(visualIdentity.structure(records))reconcile()
    })
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:[
      'id','data-visual-key','role','type','data-visual-private','data-private','data-auth','data-app-protected','data-visual-editor',
      'autocomplete','contenteditable',attr]})
  }
  function reload(){
    const next=load()
    if(next){owned=next;reconcile()}
  }
  function sync(e){if(e.key===null||e.key===storage)reload()}
  function change(node,enabled){
    if(disposed||!root.contains(node)||node.closest(visualIdentity.boundary))return 'denied'
    if(enabled?node.hasAttribute(attr):!local.has(node)||node.getAttribute(attr)!=='personal')return 'denied'
    const key=enabled?visualIdentity.key(root,node):[...active].find(([,n])=>n===node)?.[0]
    if(!enabled&&key&&key!==visualIdentity.key(root,node))return 'conflict'
    const type=visualIdentity.shape(node)
    if(key&&type){
      const next=load()
      if(next){
        if(next.has(key)&&next.get(key)!==type)return 'conflict'
        if(enabled)next.set(key,type)
        else next.delete(key)
        const data=JSON.stringify([...next])
        if(next.size<=128&&data.length<=16384)try{
          if(next.size)localStorage.setItem(storage,data)
          else localStorage.removeItem(storage)
          owned=next
          if(!enabled)release(node)
          reconcile()
          return 'saved'
        }catch{}
      }
      // If the old lock is durable, never pretend that failing to remove
      // the stored record is a successful unlock.
      if(!enabled&&owned.has(key))return 'conflict'
    }
    for(const entry of temporary)if(!entry.deref()||entry.deref()===node)temporary.delete(entry)
    if(enabled){mark(node);temporary.add(new WeakRef(node))}
    else release(node)
    return 'temporary'
  }
  reload()
  window.addEventListener('storage',sync)
  function flush(){
    if(observer&&visualIdentity.structure(observer.takeRecords()))reconcile()
  }
  return {change,flush,destroy(){
    disposed=true
    observer?.disconnect()
    window.removeEventListener('storage',sync)
    for(const node of active.values())release(node)
    for(const entry of temporary)release(entry.deref())
    temporary.clear()
    active.clear()
    owned.clear()
  }}
}

// A saved appearance may outlive the voice grant. Track only the public
// structures it mentions. Never retain a voice session, driver or tool here.
function retainVisualNodes(root,entries){
  const anchors=entries.filter(e=>e.key&&e.key!=='root'&&e.shape)
  function refresh(){
    for(const entry of anchors){
      const node=visualIdentity.find(root,entry.key)
      const valid=node&&visualIdentity.shape(node)===entry.shape
      const before=entry.ref.deref()
      if(before!==node||!valid)before?.removeAttribute(entry.marker)
      // A clone may have copied a runtime marker without its identity.
      for(const copy of root.querySelectorAll('['+entry.marker+']')){
        if(!valid||copy!==node)copy.removeAttribute(entry.marker)
      }
      if(valid&&before!==node)entry.ref=new WeakRef(node)
      if(valid&&!node.hasAttribute(entry.marker))node.setAttribute(entry.marker,'')
    }
  }
  let observer
  if(anchors.length){
    observer=new MutationObserver(records=>{if(visualIdentity.structure(records))refresh()})
    observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:[
      'id','role','type','data-visual-key','data-visual-private','data-private','data-auth','data-app-protected','data-visual-editor','autocomplete','contenteditable']})
  }
  return ()=>{
    observer?.disconnect()
    for(const entry of entries)entry.ref.deref()?.removeAttribute(entry.marker)
    entries.length=0
  }
}

// An authenticated surface grants a root, never its text, model, handlers or data.
// The tree is independent of semantic shortcuts and of the window which owns it.
// A query describes appearance, not a selector, a caption or a text probe.
// Use the same vocabulary to advertise and validate tool arguments.
const visualTargetQuery={type:'object',additionalProperties:false,properties:{
  kind:{type:'string',enum:['button','tab','input','image','link','control','element']},
  shape:{type:'string',enum:['round','pill','square','wide','tall']},
  color:{type:'string',enum:['red','orange','yellow','green','cyan','blue','purple','pink','white','gray','black'],
    description:'Visible solid background only.'},
  from:{type:'string',enum:['left','right','top','bottom']},
  ordinal:{type:'integer',minimum:1,maximum:64,description:'Physical order from the requested edge, starting at 1.'}
}}
const visualNodeTree=(()=>{
  const privatePart=':is([data-visual-private],[data-private],[data-auth],[data-app-protected],[data-visual-editor],[contenteditable],'+
    'iframe,object,embed,script,style,template,noscript,[type=password],[autocomplete~=one-time-code],'+
    '[autocomplete~=current-password],[autocomplete~=new-password],[role=log],[role=feed],[role=listbox])'
  const invisible=':is([hidden],[inert])'
  const closed=privatePart+','+invisible
  const lock='[data-visual-lock]'
  const shield=selector=>':not(:where('+selector+', '+selector+' *)):not(:has('+selector+'))'
  const guard=shield(lock)+':not(:where('+privatePart+','+privatePart+' *,'+invisible+','+invisible+' *))'
  const aliases=new WeakMap()
  const primitive=/^(button|header|footer|nav|section|article|main|div|span|form|label|input|textarea|img|video|audio|svg|path|a|aside|canvas|ul|ol|li|h[1-6])$/
  const kind=node=>primitive.test(node.localName)?node.localName:'element'
  const localName=/^node_[a-f0-9]{24}$/
  const savedName=/^part_[a-zA-Z][a-zA-Z0-9_-]{0,63}$/
  // The browser validates declarations. Only inert literal values and pure
  // drawing/math functions can be expressed. No custom variables or resource loads.
  const functions=/^(?:rgba?|hsla?|oklch|oklab|hwb|color|color-mix|lab|lch|(?:repeating-)?(?:linear|radial|conic)-gradient|calc|clamp|max|min|repeat|minmax|fit-content)$/
  const blocked=/^(?:all$|content|quotes|counter|cursor|pointer|touch-|user-|visibility|opacity|position|inset|top$|bottom$|left$|right$|z-index|float|clear|overflow|clip|scroll|overscroll|resize|appearance|animation|transition|offset|transform|translate|rotate|scale|perspective|filter|backdrop|mask|mix-|isolation|contain|will-change|view-transition|anchor|direction|unicode-bidi|writing-mode|text-security|font-family|font$|font-face|list-style|speak|forced-color-adjust|outline|zoom|interactivity|reading-flow|reading-order|behavior)/
  function declarations(style,fail,doc){
    if(!style||Object.getPrototypeOf(style)!==Object.prototype||!Object.keys(style).length||Object.keys(style).length>16)fail('style')
    const parser=doc.createElement('div').style
    return Object.entries(style).map(([key,value])=>{
      if(!/^[a-z][a-z-]{0,47}$/.test(key)||blocked.test(key)||typeof value!=='string'||value.length>160||
         !/^[a-zA-Z0-9#.(),% +/\-]+$/.test(value)||/\/\*|--|\b(?:inherit|initial|revert|unset|none|hidden)\b|(?:^|[ (])-[.\d]/i.test(value)||
         [...value.matchAll(/([\w-]+)\(/g)].some(m=>!functions.test(m[1]))||
         !CSS.supports(key,value))fail('style')
      if(key==='display'&&!/^(?:inline-)?(?:flex|grid|block)$/.test(value))fail('style')
      parser.cssText=''
      parser.setProperty(key,value)
      if(!parser.length)fail('style')
      // Check longhands as well as shorthands. A color lock covers a
      // background shorthand that would overwrite background-color.
      const properties=[...new Set([key,...Array.from(parser)].flatMap(p=>{
        const parts=p.split('-')
        return parts.map((_,i)=>parts.slice(0,i+1).join('-'))
      }))]
      return {key,value,properties}
    })
  }
  return function create(root,fail,inputs,host=root){
    const doc=root.ownerDocument, nodes=new Map(),marked=new Map()
    let dirty=false,observer
    const bindings=typeof localAppActions!=='undefined'&&localAppActions.witnesses?.()
    function eligible(node,restoring=false){
      // The signed shell is often inert during cold start. A local saved
      // style can bind then. Its selector stays dormant until the root opens.
      return node&&root.contains(node)&&node.isConnected&&!node.closest(restoring?privatePart:closed)
    }
    function changed(records){
      for(const r of records){
        if(r.target!==root&&r.target.parentElement?.closest(closed))continue
        if(r.type==='attributes'||(!r.target.matches(closed)&&
           [r.addedNodes,r.removedNodes].some(list=>Array.prototype.some.call(list,n=>n.nodeType===1)))){
          dirty=true
          break
        }
      }
    }
    function watch(){
      if(observer)return
      observer=new MutationObserver(changed)
      observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:[
        'data-visual-lock','data-visual-lock-style','data-visual-key','data-visual-private','data-private','data-auth','data-app-protected',
        'hidden','inert','type','autocomplete','role','contenteditable','data-visual-editor']})
    }
    function resolve(name,restoring=false){
      if(typeof name!=='string')fail('unknown-node')
      const node=nodes.get(name)?.deref()
      if(!eligible(node,restoring)||identity(node)!==name)fail('stale-node')
      return node
    }
    function identity(node){
      if(node===host)return 'part_root'
      // Local stable keys are optional, and never a prerequisite for editing.
      const key=visualIdentity.key(root,node)
      if(key)return 'part_'+key
      if(!aliases.has(node))aliases.set(node,'node_'+Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join(''))
      return aliases.get(node)
    }
    function remember(node){
      const name=identity(node)
      if(!nodes.has(name)&&nodes.size>=1024)fail('tree-budget')
      nodes.set(name,new WeakRef(node))
      return name
    }
    function read(name,start=0,prior){
      watch()
      const parent=name===undefined?root:resolve(name)
      if(!Number.isSafeInteger(start)||start<0||start>16384||!eligible(parent))fail('tree-page')
      // Never publish handles from an incomplete or invalidated page.
      const children=[],staged=new Map()
      let available=1024-nodes.size
      function collect(node){
        const id=identity(node)
        if(prior?.refs.has(id)&&prior.refs.get(id).deref()!==node)fail('tree-expired')
        if(!nodes.has(id)&&--available<0)fail('tree-budget')
        staged.set(id,new WeakRef(node))
        return id
      }
      let child=parent.children[start],i=start
      for(;child&&children.length<16&&i-start<64;child=child.nextElementSibling,i++){
        if(!eligible(child))continue
        const locked=!!child.closest(lock)
        const box=child.getBoundingClientRect()
        children.push({name:collect(child),kind:kind(child),box:[box.x,box.y,box.width,box.height].map(Math.round),
          ...(locked?{locked:true}:{})})
      }
      const result={self:collect(parent),children,...(child?{more:i}:{})}
      if(name!==undefined){
        const style=doc.defaultView.getComputedStyle(parent)
        const box=parent.getBoundingClientRect()
        result.name=name
        result.kind=kind(parent)
        result.locked=!!parent.closest(lock)
        result.box=[box.x,box.y,box.width,box.height].map(Math.round)
        result.paint={color:style.color,background:style.backgroundColor,radius:style.borderTopLeftRadius,
          size:style.fontSize,spacing:style.letterSpacing,display:style.display}
        result.durable=savedName.test(name)
      }
      for(const [id,ref] of staged)nodes.set(id,ref)
      return result
    }
    // Remember only pages actually inspected by this grant. The baseline
    // is a value copy of the public reply. No markup, labels or strong DOM
    // references are retained. There is no interval or per-node listener.
    const pages=new Map()
    function page(name,start=0,prior){
      const value=read(name,start,prior)
      const now=performance.now()
      const before=prior?.value
      const refs=new Map(value.children.map(c=>[c.name,nodes.get(c.name)]))
      if(prior&&JSON.stringify(value)===JSON.stringify(before))
        return {self:value.self,cursor:prior.cursor,unchanged:true}
      for(const [id,item] of pages)if(item.until<=now)pages.delete(id)
      if(pages.size>=4)pages.delete(pages.keys().next().value)
      const cursor='page_'+Array.from(crypto.getRandomValues(new Uint8Array(10)),n=>n.toString(16).padStart(2,'0')).join('')
      pages.set(cursor,{cursor,name,start,parent:nodes.get(value.self),refs,value:structuredClone(value),until:now+30000})
      if(!prior)return {...value,cursor}
      const diff={}
      const changedBox=(a,b)=>a.some((v,i)=>v!==b[i])
      if(before.more!==value.more)diff.more=value.more??null
      if(name!==undefined){
        if(before.locked!==value.locked)diff.locked=value.locked
        if(changedBox(value.box,before.box))diff.box=value.box
        for(const [k,v] of Object.entries(value.paint))if(v!==before.paint[k])
          (diff.paint??={})[k]=v
      }
      const old=new Map(before.children.map(c=>[c.name,c]))
      for(const c of value.children){
        const prev=old.get(c.name)
        if(!prev){(diff.added??=[]).push(c);continue}
        if(changedBox(c.box,prev.box)||c.locked!==prev.locked)
          (diff.updated??=[]).push({name:c.name,...(changedBox(c.box,prev.box)?{box:c.box}:{}),
            ...(c.locked!==prev.locked?{locked:!!c.locked}:{})})
      }
      for(const id of old.keys())if(!refs.has(id))(diff.removed??=[]).push(id)
      // Appending new nodes and dropping removed nodes needs no order list.
      const expected=[...old.keys()].filter(id=>refs.has(id)).concat((diff.added||[]).map(c=>c.name))
      if(value.children.some((c,i)=>c.name!==expected[i]))diff.order=[...refs.keys()]
      const update={self:value.self,cursor,diff}
      return JSON.stringify(update).length<JSON.stringify(value).length+cursor.length?
        update:{...value,cursor,reset:true}
    }
    function since(cursor){
      const prior=pages.get(cursor)
      const parent=prior?.parent.deref()
      if(!prior||prior.until<=performance.now()||!eligible(parent)||doc.hidden||
         nodes.get(prior.value.self)?.deref()!==parent||identity(parent)!==prior.value.self){
        pages.delete(cursor)
        fail('tree-expired')
      }
      try{return page(prior.name,prior.start,prior)}
      catch(e){pages.delete(cursor);throw e}
    }
    function bind(name,restore){
      watch()
      if(restore&&savedName.test(name)&&!nodes.has(name)){
        const node=name==='part_root'?host:visualIdentity.find(root,name.slice(5))
        if(eligible(node,true)&&identity(node)===name)remember(node)
      }
      const self=resolve(name,restore)===host
      const marker='data-visual-'+name
      const selector='['+marker+']'+guard
      const target=()=>resolve(name,restore)
      function validate(change){
        const element=target()
        if(!restore&&(element.closest(lock)||element.querySelector(lock)))fail('locked')
        const styles=[change.style]
        if(Array.isArray(change.when))for(const rule of change.when)styles.push(rule?.set?.style)
        for(const style of styles)if(style!==undefined)for(const {properties} of declarations(style,fail,doc)){
          const props=lockedProperties(properties)
          if(!restore&&(element.closest(props)||element.querySelector(props)))fail('locked')
        }
      }
      function lockedProperties(properties){
        return properties.map(p=>'[data-visual-lock-style~="'+p+'"]').join(',')
      }
      function css(scope,style){
        return declarations(style,fail,doc).map(({key,value,properties})=>{
          const props=lockedProperties(properties)
          return scope+(self?'':' ')+selector+shield(':is('+props+')')+'{'+key+':'+value+'!important}'
        }).join('\n')
      }
      function mount(){
        const node=target()
        const before=marked.get(marker)?.ref.deref()
        if(before&&before!==node)before.removeAttribute(marker)
        if(!node.hasAttribute(marker))node.setAttribute(marker,'')
        marked.set(marker,{ref:new WeakRef(node),marker,key:savedName.test(name)?name.slice(5):null,
          shape:visualIdentity.shape(node)})
      }
      const state=p=>self?p:':has(['+marker+']'+p+')'
      const states={...inputs?.states,over:state(':hover'),press:state(':active'),inside:state(':focus-within')}
      return {node:true,css,target,mount,validate,selector,states,events:inputs?.events}
    }
    // A single pointer outside the observed page. It leaves the target,
    // design, focus and history alone. Styling belongs to the host.
    let cue=null
    function paintColor(style){
      if(style.backgroundImage!=='none')return
      const rgb=/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(style.backgroundColor)
      if(!rgb)return
      const [r,g,b]=rgb.slice(1).map(Number)
      const hi=Math.max(r,g,b),lo=Math.min(r,g,b),span=hi-lo
      if(span<16)return hi<44?'black':lo>224?'white':'gray'
      const h=(360+60*(hi===r?(g-b)/span:hi===g?2+(b-r)/span:4+(r-g)/span))%360
      return h<15||h>=345?'red':h<44?'orange':h<70?'yellow':h<165?'green':
        h<198?'cyan':h<251?'blue':h<300?'purple':'pink'
    }
    function hasShape(shape,box,style){
      const {width:w,height:h}=box
      const ratio=w/h
      if(shape==='wide')return ratio>1.25
      if(shape==='tall')return ratio<0.8
      const radius=(v,size)=>v.endsWith('%')?parseFloat(v)*size/100:parseFloat(v)
      const rounded=[style.borderTopLeftRadius,style.borderTopRightRadius,
        style.borderBottomRightRadius,style.borderBottomLeftRadius].every(value=>{
          const [x,y=x]=value.split(' ')
          return Math.min(radius(x,w),radius(y,h))>=Math.min(w,h)*0.45
        })
      return shape==='pill'?rounded&&ratio>1.25:
        ratio>=0.9&&ratio<=1.11&&rounded===(shape==='round')
    }
    const selectors={
      button:'button,[role=button],input[type=button],input[type=submit]',
      tab:'[role=tab]',input:'input,textarea,select,[role=textbox]',
      image:'img,[role=img],svg,canvas',link:'a[href],[role=link]',
      control:'button,input,select,textarea,a[href],[role=link],[role=button],[role=tab],[role=switch],[role=checkbox]'
    }
    // One synchronous read phase. No text, pixels, clicks, CSS from the caller,
    // observers per node or background polling. Never pick from a partial scan.
    function locate(query,name){
      const fields=visualTargetQuery.properties
      if(!query||Object.getPrototypeOf(query)!==Object.prototype||
         !Object.keys(query).every(k=>Object.hasOwn(fields,k)&&(k==='ordinal'?
           Number.isSafeInteger(query[k])&&query[k]>=1&&query[k]<=fields[k].maximum:
           fields[k].enum.includes(query[k]))))fail('invalid-match')
      const {kind,shape,color,from,ordinal=1}=query
      if(!(kind||shape||color)||(!from&&Object.hasOwn(query,'ordinal')))fail('invalid-match')
      watch()
      const scope=name===undefined?root:resolve(name),win=doc.defaultView
      if(!eligible(scope)||doc.hidden)fail('unclear-target')
      const selector=kind&&kind!=='element'?selectors[kind]:null
      const hits=[]
      const horizontal=from==='left'||from==='right',reverse=from==='right'||from==='bottom'
      let budget=768,layouts=320
      function visit(node,depth){
        if(--budget<0||depth>48)fail('narrow-target')
        if(node.matches(closed)||node.getAttribute('aria-hidden')==='true')return
        if(!selector||node.matches(selector)){
          if(--layouts<0)fail('narrow-target')
          const box=node.getBoundingClientRect()
          const x=(Math.max(0,box.left)+Math.min(win.innerWidth,box.right))/2
          const y=(Math.max(0,box.top)+Math.min(win.innerHeight,box.bottom))/2
          if(box.width>1&&box.height>1&&x>0&&x<win.innerWidth&&y>0&&y<win.innerHeight&&
             node.checkVisibility?.({opacityProperty:true,visibilityProperty:true})!==false){
            const style=win.getComputedStyle(node)
            if((!color||paintColor(style)===color)&&(!shape||hasShape(shape,box,style))){
              const hit=doc.elementFromPoint(x,y)
              if(hit&&(node.contains(hit)||hit.contains(node))){
                hits.push({node,pos:(horizontal?x:y)*(reverse?-1:1)})
                if(!from&&hits.length>1)fail('unclear-target')
              }
            }
          }
        }
        for(let child=node.firstElementChild;child;child=child.nextElementSibling)visit(child,depth+1)
      }
      visit(scope,0)
      if(from)hits.sort((a,b)=>a.pos-b.pos)
      const target=hits[ordinal-1]
      if(!target||hits.some(item=>item!==target&&Math.abs(item.pos-target.pos)<2))fail('unclear-target')
      return target.node
    }
    function find(query,name){return remember(locate(query,name))}
    function unpoint(){
      if(!cue)return
      const old=cue
      cue=null
      cancelAnimationFrame(old.frame)
      clearTimeout(old.timer)
      old.ring.remove()
    }
    // A transparent control may fill a painted shell. Keep targeting the
    // original control and use only a coincident, in-scope outline for paint.
    function outline(target,box,win){
      let node=target
      let paint=win.getComputedStyle(target)
      const parent=target.parentElement
      if(paint.backgroundColor==='rgba(0, 0, 0, 0)'&&paint.backgroundImage==='none'&&
         paint.borderRadius==='0px'&&paint.boxShadow==='none'&&eligible(parent)){
        const edges=parent.getBoundingClientRect()
        if(['top','right','bottom','left'].every(k=>Math.abs(edges[k]-box[k])<=1)){
          node=parent
          paint=win.getComputedStyle(parent)
        }
      }
      const sx=box.width/(node.offsetWidth||box.width)
      const sy=box.height/(node.offsetHeight||box.height)
      const axes=[[],[]]
      for(const key of ['borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius']){
        const [x,y=x]=paint[key].split(' ')
        const radius=(v,scale)=>v.endsWith('%')?v:Math.max(6,(parseFloat(v)||0)*scale+3)+'px'
        axes[0].push(radius(x,sx))
        axes[1].push(radius(y,sy))
      }
      return axes.map(axis=>axis.join(' ')).join(' / ')
    }
    function point(target,alive){
      watch()
      if(typeof target==='string')target=resolve(target)
      if(!eligible(target)||target.closest(lock)||target===doc.body||doc.hidden||!alive()){unpoint();return false}
      if(cue?.target===target&&cue.valid())return true
      unpoint()
      const ring=doc.createElement('div')
      ring.setAttribute('aria-hidden','true')
      ring.inert=true
      ring.setAttribute('data-visual-cue','')
      ring.style.cssText='position:fixed;pointer-events:none!important;box-sizing:border-box;z-index:2147483646;'+
        'border:2px solid var(--genie-cue-rim,#cdfffc);background:transparent;'+
        'box-shadow:0 0 0 1px #304f7690,0 0 9px 2px var(--genie-cue,#52fceabe),0 0 21px 5px #ac7bff94,inset 0 0 10px #72ffe44d'
      const sameBinding=bindings&&bindings.pin(target),shape=visualIdentity.shape(target)
      const valid=()=>visualIdentity.shape(target)===shape&&(!sameBinding||sameBinding(target))
      const current=cue={target,ring,valid,sameBinding}
      const win=doc.defaultView
      const draw=()=>{
        if(cue!==current)return
        try{
          if(doc.hidden||!eligible(target)||target.closest(lock)||!valid()||!alive()||cue!==current)return unpoint()
          const box=target.getBoundingClientRect()
          const left=Math.max(1,box.left-3),top=Math.max(1,box.top-3)
          const width=Math.min(win.innerWidth-1,box.right+3)-left
          const height=Math.min(win.innerHeight-1,box.bottom+3)-top
          if(width<7||height<7||!box.width||!box.height||
             target.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)return unpoint()
          const hit=doc.elementFromPoint(left+width/2,top+height/2)
          if(!hit||(!target.contains(hit)&&!hit.contains(target)))return unpoint()
          const radius=outline(target,box,win)
          const geometry=[left,top,width,height,radius].join('/')
          if(current.geometry!==geometry){
            current.geometry=geometry
            Object.assign(ring.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',
              borderRadius:radius})
          }
          current.frame=requestAnimationFrame(draw)
        }catch{unpoint()}
      }
      draw()
      if(!cue)return false
      ;(root===doc.body?doc.documentElement:doc.body).append(ring)
      current.timer=setTimeout(()=>{if(cue===current)unpoint()},1050)
      if(!win.matchMedia('(prefers-reduced-motion: reduce)').matches)
        ring.animate?.([{opacity:.88},{opacity:1,offset:.14},{opacity:1,offset:.65},{opacity:0}],
          {duration:1050,easing:'ease-out',fill:'forwards'})
      return true
    }
    // The user can refer to a highlighted instance after its glow fades.
    // Never look up a replacement by selector, stable key or list position.
    function capture(accept){
      if(!cue||!cue.valid())return null
      const weak=new WeakRef(cue.target)
      const sameBinding=cue.sameBinding
      const key=remember(cue.target),shape=visualIdentity.shape(cue.target)
      const until=performance.now()+30000
      return (query,scope)=>{
        const node=weak.deref()
        if(performance.now()>=until||!eligible(node)||doc.hidden||
           nodes.get(key)?.deref()!==node||identity(node)!==key||
           visualIdentity.shape(node)!==shape||sameBinding&&!sameBinding(node)||accept&&!accept(node)||
           node.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)return null
        const r=node.getBoundingClientRect()
        const x=(Math.max(0,r.left)+Math.min(doc.defaultView.innerWidth,r.right))/2
        const y=(Math.max(0,r.top)+Math.min(doc.defaultView.innerHeight,r.bottom))/2
        const hit=r.width&&r.height&&doc.elementFromPoint(x,y)
        if(!hit||!node.contains(hit)&&!hit.contains(node))return null
        // A late visual search must still describe the instance that lit up.
        // Do not silently follow physical order to its new occupant.
        if(query!==undefined&&locate(query,scope)!==node)return null
        return key
      }
    }
    const tokens={
        kind:{button:'button',כפתור:'button',לחצן:'button',tab:'tab',לשונית:'tab',image:'image',תמונה:'image'},
        shape:{round:'round',circle:'round',circular:'round',עיגול:'round',עגול:'round',עגולה:'round',מרובע:'square',square:'square',wide:'wide',רחב:'wide'},
        color:{אדום:'red',כתום:'orange',צהוב:'yellow',ירוק:'green',טורקיז:'cyan',כחול:'blue',סגול:'purple',ורוד:'pink',לבן:'white',אפור:'gray',שחור:'black'},
        from:{left:'left',right:'right',top:'top',bottom:'bottom',משמאל:'left',שמאל:'left',שמאלי:'left',מימין:'right',ימין:'right',ימני:'right',למעלה:'top',למטה:'bottom',מלמעלה:'top',מלמטה:'bottom'},
        ordinal:{first:1,second:2,third:3,ראשון:1,שני:2,שלישי:3}
    }
    // Conservative local shortcut while the model is still listening. Unknown
    // words defer to the full turn. Only the tool can confirm an edit target.
    function partialMatch(phrase,earlier){
      const words=phrase.replace(/^(?:(?:hey|היי) )?(?:(?:do |can )?you see |show me |(?:אתה |את )?רואה (?:את )?|תראה לי (?:את )?)/,'').split(' ')
      const query={}
      for(const raw of words){
        if(['the','on','at','from','בצד'].includes(raw))continue
        const word=raw.replace(/^ה(?=[א-ת])/,'')
        const key=Object.keys(tokens).find(k=>Object.hasOwn(tokens[k],word))
        if(key){
          if(Object.hasOwn(query,key))return
          query[key]=tokens[key][word]
        }else if(!query.color&&visualTargetQuery.properties.color.enum.includes(word))query.color=word
        else return
      }
      if((query.kind||query.shape)&&(query.color||query.from||query.shape&&query.kind))return query
      // A correction can replace just the edge, color or ordinal. A new
      // object does not inherit the previous object's other properties.
      if(earlier&&!query.kind&&!query.shape&&Object.keys(query).length)return {...earlier,...query}
    }
    // The same lazy traversal supplies the on-device name resolver and the
    // compact, text-free overview. Never traverse records or an editor.
    const controls='button,a[href],input,textarea,select,img,[role=img],[role=button],[role=tab],[role=switch],[role=checkbox],[role=radio],[aria-label],[aria-description],[title],[data-visual-description]'
    function scan(callback){
      if(!eligible(root)||root.closest(lock))return false
      let count=0
      const walk=doc.createTreeWalker(root,1,{acceptNode(n){
        if(++count>2048)throw Error('tree-budget')
        if(n.matches(closed+','+lock+',[aria-hidden=true]'))return 2
        return n.matches(controls)?1:3
      }})
      for(let n=walk.nextNode();n;n=walk.nextNode())if(callback(n)===false)return false
      return true
    }
    function visible(n){
      if(n.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)return null
      const b=n.getBoundingClientRect(),win=doc.defaultView
      return b.width&&b.height&&b.right>0&&b.bottom>0&&b.left<win.innerWidth&&b.top<win.innerHeight?b:null
    }
    function overview(limit=28){
      watch()
      const result=[]
      // Return opaque, grant-bound handles only. The model may page the tree
      // for deeper elements. Do not displace handles held by an older turn.
      try{scan(n=>{
        if(nodes.size>=960||result.length>=Math.min(48,limit))return false
        const box=visible(n)
        if(box)result.push({name:remember(n),kind:kind(n),box:[box.x,box.y,box.width,box.height].map(Math.round),
          ...(n.matches('img,[role=img]')||n.querySelector('svg,img')?{graphic:true}:{})})
      })}catch{}
      return result
    }
    // Partial speech can only point at a unique visible affordance.
    // No contact text or field values. No matching result leaves the device.
    function spoken(words,alive){
      if(!words){unpoint();return}
      const normalize=s=>s.toLowerCase().replace(/[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/g,'').replace(/[’'׳]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
      const phrase=normalize(words.slice(-220))
      const parts=phrase.split(/(?:^| )(?:בעצם|התכוונתי|אלא|לא לא|i mean|instead|actually|rather) /)
      const hint=parts.at(-1)
      if(!hint||hint.length<3)return unpoint()
      let query
      for(const part of parts)query=partialMatch(part,query)
      if(query){
        try{return point(locate(query),alive)}
        catch{return unpoint()}
      }
      let match=null
      const sentence=' '+hint+' '
      // Accept attached Hebrew articles/prepositions on whole names only.
      // A partial such as "ספר" cannot identify "ספרייה".
      function mentions(label){
        const name=label&&label.length<=60&&normalize(label)
        if(!name||name.length<3)return false
        if(sentence.includes(' '+name+' '))return true
        return /^[א-ת]/.test(name)&&['ה','ל','ב','לה','בה'].some(prefix=>sentence.includes(' '+prefix+name+' '))
      }
      // Exact labels beat distinctive words. A tie abstains. Keep every
      // label local and never use textContent, values, private IDs or URLs.
      let best=0
      const filler=/^(?:the|and|you|with|talk|show|button|open|this|that|icon|אתה|את|עם|שיחה|תראה|כפתור|אייקון|הזה|הזאת|של|אתם|תאיר|רואה)$/
      function rank(label){
        if(!label||label.length>100)return 0
        const name=normalize(label)
        if(mentions(name))return 100+name.length
        const words=new Set(name.split(' ').map(w=>w.replace(/^ה(?=[א-ת]{3})/,'')))
        let score=0
        for(const w of words)if(w.length>=3&&!filler.test(w)&&mentions(w))score+=1
        return score
      }
      try{
        if(!scan(node=>{
          const registered=node.hasAttribute('data-visual-option')
          const labels=registered?
            (typeof localAppActions!=='undefined'&&localAppActions.spokenLabels?.(node)):
            ['aria-label','aria-description','data-visual-description','title','alt','placeholder'].map(k=>node.getAttribute(k))
          if(!labels)return
          if(!registered&&node.matches('input[type=search]'))labels.push('search','חיפוש')
          const score=Math.max(0,...labels.map(rank))
          if(!score||score<best||!visible(node))return
          if(score===best){match=null;return}
          best=score;match=node
        }))return unpoint()
      }catch{return unpoint()}
      if(match)return point(match,alive)
      else unpoint()
    }
    return {
      pin:bindings&&bindings.pin,
      expose(node){if(!eligible(node)||node.closest(lock))return null;watch();return remember(node)},
      read:page,since,bind,point,unpoint,spoken,overview,capture,find,known:name=>nodes.has(name),has:name=>localName.test(name)||savedName.test(name),
      changed(){
        if(!observer)return false
        changed(observer.takeRecords())
        if(!dirty)return false
        dirty=false
        for(const [name,ref] of nodes)if(!eligible(ref.deref())||identity(ref.deref())!==name){
          nodes.delete(name)
          const marker='data-visual-'+name
          marked.get(marker)?.ref.deref()?.removeAttribute(marker)
          marked.delete(marker)
        }
        return true
      },
      close(keep={}){
        pages.clear()
        unpoint()
        if(bindings)bindings.close()
        observer?.disconnect()
        observer=null
        nodes.clear()
        const retained=[]
        for(const entry of marked.values()){
          if(Object.hasOwn(keep,entry.marker.slice('data-visual-'.length)))retained.push(entry)
          else entry.ref.deref()?.removeAttribute(entry.marker)
        }
        marked.clear()
        return retained.length?retainVisualNodes(root,retained):undefined
      }
    }
  }
})()

// A local user gesture can lock an arbitrary live component. There is no
// corresponding model operation. A signed application lock always takes priority.
function visualLockPicker(root,row,l,notify,invalidate,locks){
  const key=document.createElement('button')
  key.type='button'
  key.className='rtLock'
  key.setAttribute('aria-label',l('נעילה או שחרור של עיצוב רכיב','Lock or unlock an element’s appearance'))
  key.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 15v2"/></svg>'
  key.setAttribute('aria-pressed','false')
  row.insertBefore(key,row.querySelector('.rtClose'))
  let armed,timer
  function cancel(){
    clearTimeout(timer)
    armed?.abort()
    armed=null
    root.removeAttribute('data-visual-picking')
    key.setAttribute('aria-pressed','false')
  }
  function pick(e){
    if(!e.isTrusted||!root.contains(e.target)||row.contains(e.target))return
    e.stopImmediatePropagation()
    if(e.cancelable)e.preventDefault()
    if(e.type!=='click')return
    cancel()
    const target=e.target.closest('button,a,[role=button],[role=tab]')||e.target
    if(target===root||!root.contains(target)||target.closest('[data-visual-private],[data-private],[data-auth],[data-app-protected],[data-visual-editor],[inert],[hidden],[contenteditable],[type=password]')){
      notify(l('בחרו רכיב ממשק אחר','Choose another interface element'))
      return
    }
    const held=target.closest('[data-visual-lock]')
    if(held){
      if(!root.contains(held)||held.getAttribute('data-visual-lock')!=='personal'){
        notify(l('נעילת מערכת','Locked by the app'))
        return
      }
    }
    const status=locks?.change(held||target,!held)
    if(status==='denied'||status==='conflict'){
      notify(l('לא ניתן לשנות את הנעילה','Lock could not be changed'))
      return
    }
    if(!locks){
      if(held)held.removeAttribute('data-visual-lock')
      else target.setAttribute('data-visual-lock','personal')
    }
    invalidate()
    notify(held?l('העיצוב פתוח לשינוי','Appearance unlocked'):status==='saved'?
      l('נעילת העיצוב נשמרה במכשיר','Appearance lock saved on this device'):
      l('עיצוב הרכיב נעול בתצוגה הזו','Appearance locked in this view'))
  }
  key.onclick=e=>{
    if(!e.isTrusted)return
    if(armed){cancel();return}
    armed=new AbortController()
    const {signal}=armed
    key.setAttribute('aria-pressed','true')
    root.setAttribute('data-visual-picking','')
    for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','contextmenu'])
      window.addEventListener(type,pick,{capture:true,signal})
    window.addEventListener('keydown',e=>{if(e.key==='Escape'){cancel();e.stopImmediatePropagation()}},{signal,capture:true})
    timer=setTimeout(cancel,12000)
    notify(l('נגיעה ברכיב תנעל או תשחרר אותו','Tap an element to lock or unlock it'))
  }
  return ()=>{cancel();key.remove()}
}
