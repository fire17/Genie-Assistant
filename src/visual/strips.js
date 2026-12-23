// The host's static choice factory supplies the vocabulary, never an item,
// a selection, a label or a value read from the page. Keep that identity on
// this device. Only grant-local aliases and current order cross the wire.
const visualStrips=(()=>{
  const identities=new WeakMap()
  const valid=key=>typeof key==='string' && key.length<=96 && /^[a-zA-Z][a-zA-Z0-9]{0,23}(?:-[a-zA-Z][a-zA-Z0-9]{0,23}){1,15}$/.test(key)
  function declare(node,codes){
    if(!Array.isArray(codes)||codes.length>16||codes.some(code=>typeof code!=='string'||!/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(code)))return
    const key=codes.slice().sort().join('-')
    if(!valid(key)||new Set(codes).size!==codes.length)return
    identities.set(node,key)
    node.setAttribute('data-visual-strip',key)
  }
  function session(saved={}){
    const names=new Map(),keys=new Map()
    function alias(key){
      if(!names.has(key)&&names.size<12){
        const name='strip'+String.fromCharCode(65+names.size)+'Buttons'
        keys.set(name,key)
        names.set(key,name)
      }
      return names.get(key)
    }
    // Room-local event handles are independent of where the hint is drawn.
    // A saved recipe resolves them against stable host vocabulary on re-entry.
    const events=new Map()
    function tap(name){return 'tap'+name[5]}
    function resolve(key){
      if(!valid(key)||!alias(key))throw Error('invalid-strip-key')
      return alias(key)
    }
    function translate(edit,store){
      if(!Array.isArray(edit?.indicator?.during))return edit
      function visit(value,depth){
        if(depth>7)throw Error('behavior-budget')
        if(Array.isArray(value)&&value[0]==='selected')return value
        if(Array.isArray(value))return value.map(v=>visit(v,depth+1))
        if(typeof value!=='string')return value
        if(/^tap[A-L]$/.test(value)){
          const key=keys.get('strip'+value[3]+'Buttons')
          if(!store||!key)throw Error('missing-strip-key')
          return '@tap/'+key
        }
        if(!store&&value.startsWith('@tap/'))return tap(resolve(value.slice(5)))
        return value
      }
      return {...edit,indicator:{...edit.indicator,during:visit(edit.indicator.during,0)}}
    }
    function entry(name,edit){
      if(name.startsWith('@strip/'))name=resolve(name.slice(7))
      else if(/^strip[A-L]Buttons$/.test(name))throw Error('missing-strip-key')
      return [name,translate(edit,false)]
    }
    const initial=Object.fromEntries(Object.entries(saved).map(([name,edit])=>entry(name,edit)))
    const restored=new Set(names.keys())
    function groupSelector(key){
      const group='[role="group"][data-visual-strip="'+key+'"]'
      return group+':not(:has(~ '+group+')):not('+group+' ~ '+group+')'
    }
    // One passive listener for each referenced source, no observer, no click
    // forwarding, no selected option, labels or records in the event.
    function source(key,name,controls,safe){
      if(!events.has(key)){
        const selector=groupSelector(key)
        events.set(key,{
          id:'strip-'+name[5].toLowerCase(),
          listen(root,emit,signal){
            root.addEventListener('click',event=>{
              if(!event.isTrusted||signal.aborted)return
              const button=event.target.closest?.(controls),group=button?.parentElement
              if(group?.parentElement!==root||identities.get(group)!==key||
                 !group.matches(selector)||!button.matches(controls+safe)||
                 button.matches(':disabled,[aria-disabled="true"]'))return
              emit()
            },{signal,capture:true,passive:true})
          }
        })
      }
      return events.get(key)
    }
    const qualified=new Set()
    return {
      admitPath(key){
        if(qualified.size<24)qualified.add(key)
        return qualified.has(key)
      },
      initial,
      save:spec=>Object.fromEntries(Object.entries(spec).map(([name,value])=>
        [keys.has(name)?'@strip/'+keys.get(name):name,translate(value,true)])),
      identity:node=>{
        const key=identities.get(node)
        return key&&node.getAttribute('data-visual-strip')===key?key:null
      },
      project(visible,make,indicator,controls,safe){
        const rows={}
        const count=new Map()
        for(const key of visible)count.set(key,(count.get(key)||0)+1)
        for(const key of new Set([...visible,...restored])){
          const name=alias(key)
          if(!name)continue
          const order=count.get(key)===1?visible.indexOf(key)+1:0
          if(!order&&!restored.has(key))continue
          rows[name]={...make('> '+groupSelector(key)),strip:{order,event:tap(name)}}
        }
        if(names.size){
          const current={...indicator.events}
          // Dormant inputs can only fire when the same authorized family
          // returns. The local history may still refer to these sources.
          for(const [key,name] of names)current[tap(name)]=source(key,name,controls,safe)
          indicator.events=current
        }
        return rows
      }
    }
  }
  return {declare,session}
})()
