// Scoped local data plane. It knows no DOM selectors, chat protocols or chart
// types. The owner supplies the current scope as an opaque object. Rendering
// consumes only finite categorical indices and weights.
function visualCollectionFeed({domain,dimensions,vocabulary,active,changed}){
 const current=new WeakMap()
 // Keep committed closures outside the preparation scope. A committed
 // reader must never keep an obsolete reader, its job or its abort handle.
 function compact(rows,more){
  return {length:rows.length,more,cache:new Map(),
   read:(key,index)=>rows[index].tuple[keys.indexOf(key)],weight:index=>rows[index].count}
 }
 const keys=Object.keys(vocabulary)
 let pending
 const fail=()=>{throw Error('invalid-source')}
 function encode(key,record){
  const code=vocabulary[key].indexOf(dimensions[key].project(record))
  if(code<0)fail()
  return code
 }
 function update(scope,items,more){
  const next=Array.isArray(items)?{length:items.length,more:!!more,cache:new Map(),
   read:(key,i)=>encode(key,items[i]),weight:()=>1}:null
  if(next)current.set(scope,next)
  else current.delete(scope)
  // Invalidate before any provider cleanup can call back into this owner.
  const older=pending
  pending=null
  older?.abort()
 }
 function select(where){
  if(where===null)return null
  if(!where||Object.getPrototypeOf(where)!==Object.prototype)fail()
  const names=Object.keys(where)
  if(!names.length||names.length>3||names.some(key=>!Object.hasOwn(vocabulary,key)))fail()
  return Object.fromEntries(names.sort().map(key=>{
   const values=where[key],allowed=vocabulary[key]
   if(!Array.isArray(values)||!values.length||values.length>allowed.length||
      values.some(v=>typeof v!=='string'||!allowed.includes(v))||new Set(values).size!==values.length)fail()
   return [key,allowed.filter(v=>values.includes(v))]
  }))
 }
 // A query is independent of the drawing. It can be interrupted between
 // chunks. Only completed reductions enter the bounded per-generation cache.
 function query(snapshot,by,where){
  const id=JSON.stringify([by,where])
  const prior=snapshot.cache.get(id)
  if(prior)return ()=>prior
  const tests=Object.entries(where||{}).map(([key,values])=>[key,new Set(values.map(v=>vocabulary[key].indexOf(v)))])
  const bins=vocabulary[by].map(()=>0)
  let pos=0,total=0
  return ()=>{
   const end=Math.min(snapshot.length,pos+256)
   records:for(;pos<end;pos++){
    let category
    for(const [key,allowed] of tests){
     const code=snapshot.read(key,pos)
     if(!allowed.has(code))continue records
     if(key===by)category=code
    }
    const i=category??snapshot.read(by,pos)
    const weight=snapshot.weight(pos)
    bins[i]+=weight
    total+=weight
   }
   if(pos<snapshot.length)return null
   const result={bins,total}
   if(snapshot.cache.size>=12)snapshot.cache.delete(snapshot.cache.keys().next().value)
   snapshot.cache.set(id,result)
   return result
  }
 }
 // Host-only, read-only source adapter. The previous snapshot continues to
 // serve the foreground during loading. A candidate can never widen a grant
 // by selecting a different domain or naming a list, field or record.
 async function replace({scope,prepare,signal,cancel,allowed}){
  const base=current.get(scope)
  if(!base||!keys.length||keys.length>8||typeof prepare!=='function')return {error:'unsupported'}
  if(signal.aborted||cancel?.aborted||!active(scope))return {error:'cancelled'}
  const owner=new AbortController()
  const older=pending
  pending=owner
  const stop=()=>owner.abort()
  const live=()=>pending===owner&&!owner.signal.aborted&&current.get(scope)===base&&active(scope)
  const valid=()=>live()&&allowed()&&live()
  let wait
  const cancelled=new Promise(resolve=>owner.signal.addEventListener('abort',()=>resolve(null),{once:true}))
  const timer=setTimeout(stop,5000)
  try{
   signal.addEventListener('abort',stop,{once:true})
   cancel?.addEventListener('abort',stop,{once:true})
   older?.abort()
   if(!valid())return {error:'cancelled'}
   const result=await Promise.race([cancelled,prepare({version:1,domain,signal:owner.signal})])
   if(!valid())return {error:'cancelled'}
   if(!result||Object.getPrototypeOf(result)!==Object.prototype||
      Object.keys(result).some(key=>!['version','domain','length','read','more'].includes(key)))fail()
   const {version,domain:name,length,read,more=false}=result
   if(version!==1||name!==domain||typeof read!=='function'||typeof more!=='boolean'||
      !Number.isSafeInteger(length)||length<0||length>250000)fail()
   // Compact a prepared snapshot into a bounded table. Never retain the
   // adapter or any of its raw records once its signal is released.
   const table=new Map()
   for(let start=0;start<length;start+=256){
    if(start)await Promise.race([cancelled,new Promise(resolve=>{wait=setTimeout(resolve,0)})])
    if(!valid())return {error:'cancelled'}
    const end=Math.min(start+256,length)
    for(let i=start;i<end;i++){
     const record=read(i)
     if(!record||typeof record!=='object'||typeof record.then==='function')fail()
     const tuple=keys.map(key=>encode(key,record)),id=tuple.join(',')
     let group=table.get(id)
     if(!group){
      if(table.size===1024)fail()
      group={tuple,count:0}
      table.set(id,group)
     }
     group.count++
     if(owner.signal.aborted)return {error:'cancelled'}
    }
   }
   const rows=Array.from(table.values())
   if(!valid())return {error:'cancelled'}
   current.set(scope,compact(rows,more))
   changed()
   return {applied:true}
  }catch{return {error:owner.signal.aborted?'cancelled':'source-unavailable'}}
  finally{
   clearTimeout(timer)
   clearTimeout(wait)
   signal.removeEventListener('abort',stop)
   cancel?.removeEventListener('abort',stop)
   if(pending===owner)pending=null
   stop()
  }
 }
 return {update,select,query,replace,get:scope=>current.get(scope),has:scope=>current.has(scope)}
}

// Trusted contract for a locally rendered collection. The coordinator only
// sees its finite vocabulary. Data sources, labels, aggregates and even the
// existence of a match stay outside the session, receipts and persistence.
const visualReflows=new WeakMap()
function visualCollection({domain,dimensions,host,local,terms}){

 const vocabulary=Object.fromEntries(Object.entries(dimensions).map(([key,d])=>[key,Object.keys(d.labels)]))
 const connected=list=>!!list&&list.isConnected&&list.parentElement===host&&!list.hidden&&
  host.querySelector(':scope > .pageList')===list
 const sources=visualCollectionFeed({domain,dimensions,vocabulary,active:connected,changed:()=>mounted?.refresh()})
 const charts=['strip','bars','numbers'],formats=['count','percent'],orders=['fixed','largest','smallest']
 // Control choices come only from the signed display and data vocabulary.
 const labels={
  chart:{strip:['פס','Strip'],bars:['עמודות','Bars'],numbers:['מספרים','Numbers']},
  format:{count:['כמות','Count'],percent:['אחוזים','Percent']},
  order:{fixed:['רגיל','Default'],largest:['מהגדול','Largest'],smallest:['מהקטן','Smallest']},
  by:Object.fromEntries(Object.entries(dimensions).map(([name,d])=>[name,d.title]))
 }
 const titles={chart:['תצוגה','Chart'],format:['יחידות','Units'],order:['סדר','Order'],by:['חלוקה','Group by']}
 // Each trusted dimension can also supply a local single-choice row. Its
 // vocabulary is fixed by the source contract even when there are no rows.
 // No records, values of the current controls or native handles enter it.
 const subsets=new Map()
 if(Object.keys(vocabulary).length>1){
  for(const [dimension,codes] of Object.entries(vocabulary)){
   // 'summary' + 'Only' + dimension must fit the same family namespace.
   if(!/^[a-z][a-zA-Z0-9]{0,12}$/.test(dimension)||!codes.length||
      codes.length>7||codes.includes('all')||codes.some(c=>!(/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(c))))continue
   const key='only'+dimension[0].toUpperCase()+dimension.slice(1)
   subsets.set(key,dimension)
   labels[key]={all:['הכול','All'],...dimensions[dimension].labels}
   titles[key]=dimensions[dimension].title
  }
 }
 function selectedState(spec){
  if(!spec?.controls)return spec
  const state={...spec}
  for(const key of spec.controls){
   const d=subsets.get(key)
   if(d)state[key]=spec.where?.[d]?.[0]??'all'
  }
  return state
 }
 function choicePatch(spec,key,code){
  const dimension=subsets.get(key)
  if(!dimension)return {[key]:code}
  const where={...spec.where}
  if(code==='all')delete where[dimension]
  else where[dimension]=[code]
  return {where:Object.keys(where).length?where:null}
 }
 const axes=typeof localAppActions==='undefined'?[]:Object.keys(labels).filter(key=>{
  const codes=Object.keys(labels[key])
  return codes.length>=2&&codes.length<=8&&codes.every(v=>/^[a-zA-Z][a-zA-Z0-9]{0,23}$/.test(v))
 })
 function choicesFor(spec){
  const reserved=new Set(Object.keys(spec.where||{}))
  for(const key of spec.controls||[]){
   const d=subsets.get(key)
   if(!d)continue
   if(d===spec.by)throw Error('group-filter-conflict')
   if(spec.where?.[d]?.length>1)throw Error('single-choice-required')
   reserved.add(d)
  }
  if(reserved.size>3)throw Error('invalid-overview')
  return (spec.controls||[]).map(key=>{
   const items=Object.entries(labels[key]).filter(([code])=>key!=='by'||!reserved.has(code))
   if(items.length<2)throw Error('group-filter-conflict')
   return {key,title:local(...titles[key]),items:Object.fromEntries(items.map(([k,label])=>[k,local(...label)]))}
  })
 }
 const contract={version:1,domain,controls:axes,dimensions:vocabulary,...(terms?{terms}:{}),charts,formats,orders,maxGroups:4,scope:'filtered-loaded',where:'other dimensions only, never by. Each key maps to an array of allowed values. Max three keys'}
 // The grammar describes proportions in reading order. It never contains
 // positions of individual records, selectors, markup or measurement results.
 const flow=globalThis.CSS?.supports('container-type: inline-size')&&CSS.supports('selector(:nth-child(1 of *))')?
  {version:1,rows:'1..4 repeating rows of 1..3 relative integer widths, each 1..3, sum per row divides 12',
   gap:[6,16],radius:[6,26],narrow:'automatic single column'}:null
 function compileLayout(previous,delta){
  const fail=()=>{throw Error('invalid-layout')}
  if(!flow||!delta||Object.getPrototypeOf(delta)!==Object.prototype||
     !Object.keys(delta).length||Object.keys(delta).some(k=>!['version','rows','gap','radius'].includes(k)))fail()
  const next={version:1,gap:10,radius:18,...previous,...delta}
  const {version,rows,gap,radius}=next
  if(version!==1||!Number.isInteger(gap)||gap<6||gap>16||
     !Number.isInteger(radius)||radius<6||radius>26||!Array.isArray(rows)||!rows.length||rows.length>4)fail()
  for(const row of rows){
   if(!Array.isArray(row)||!row.length||row.length>3||
      row.some(n=>!Number.isInteger(n)||n<1||n>3)||12%row.reduce((a,b)=>a+b,0)!==0)fail()
  }
  return next
 }
 function layoutCSS(scope,{rows,gap,radius}){
  const list=scope+' > [data-rt-collection]'
  const permitted='[data-rt-tile]:not([hidden],[inert],[data-auth],[data-private],[data-visual-private])'
  const cycle=rows.reduce((n,r)=>n+r.length,0)
  let i=0
  let css=list+'{display:grid!important;align-content:start;grid-auto-flow:row;grid-template-columns:repeat(12,minmax(0,1fr))!important;gap:'+gap+'px!important;container:rtList / inline-size;overflow-anchor:none}'+
   list+' > *{grid-column:1/-1!important}'+
   list+' > '+permitted+'{min-width:0;container:rtTile / inline-size;margin:0!important;border-radius:'+radius+'px!important;padding:12px!important;box-shadow:inset 0 0 0 1px #e5f1ff20;background-color:#d3eeff0c}'
  for(const row of rows){
   const total=row.reduce((a,b)=>a+b,0)
   const threshold=Math.ceil((140+gap)*total/Math.min(...row)-gap)
   if(row.length>1)css+='@media (min-width:'+(threshold+36)+'px){@container rtList (min-width:'+threshold+'px){'
   for(const [column,weight] of row.entries()){
    i++
    if(row.length>1)css+=list+' > :nth-child('+cycle+'n+'+i+' of '+permitted+'){grid-column:'+
       (column?'':'1 / ')+'span '+12*weight/total+'!important}'
   }
   if(row.length>1)css+='}}'
  }
  return css
 }
 // Hold a live node, never its content or an ordinal derived from private
 // data. A clamped scroll at either edge can still be undone exactly.
 const held=new WeakMap()
 function capture(){
  const list=host.querySelector(':scope > [data-rt-collection]')
  if(!list||!list.clientHeight||!sources.has(list))return
  let pin=held.get(list)
  const top=()=>list.getBoundingClientRect().top
  if(!pin||pin.at!==list.scrollTop||pin.node?.parentElement!==list){
   if(!list.scrollTop)return
   // Signed tiles have monotone row tops. Find the first row at or
   // below the viewport edge, in logarithmic time even for long lists.
   const items=list.children,start=top()
   let lo=0,hi=items.length
   while(lo<hi){
    const mid=(lo+hi)>>1
    if(items[mid].getBoundingClientRect().top<start-1)lo=mid+1
    else hi=mid
   }
   let node=items[Math.min(lo,items.length-1)]
   if(!node)return
   if(lo&&node.getBoundingClientRect().top>=start+list.getBoundingClientRect().height)node=items[lo-1]
   pin={node,offset:node.getBoundingClientRect().top-start}
  }
  return ()=>{
   if(!list.isConnected||list.parentElement!==host||pin.node.parentElement!==list)return
   const ratio=list.getBoundingClientRect().height/list.offsetHeight
   if(!(ratio>0))return
   const offset=(pin.node.getBoundingClientRect().top-top()-pin.offset)/ratio
   if(Math.abs(offset)>.5)list.scrollTop+=offset
   pin.at=list.scrollTop
   held.set(list,pin)
   visualReflows.set(list,pin.at)
  }
 }
 let mounted
 function compile(previous,delta){
  const fail=()=>{throw Error('invalid-overview')}
  const keys=['version','by','chart','format','order','limit','where','controls']
  if(!delta||Object.getPrototypeOf(delta)!==Object.prototype||!Object.keys(delta).length||
     Object.keys(delta).some(key=>!keys.includes(key)))fail()
  const view={version:1,chart:'strip',format:'count',order:'fixed',limit:4,...previous,...delta}
  if(view.version!==1||typeof view.by!=='string'||!Object.hasOwn(vocabulary,view.by)||
     !charts.includes(view.chart)||!formats.includes(view.format)||!orders.includes(view.order)||
     !Number.isInteger(view.limit)||view.limit<1||view.limit>4)fail()
  if(Object.hasOwn(view,'where')){
   view.where=sources.select(view.where)
   if(!view.where)delete view.where
   else if(Object.hasOwn(view.where,view.by))throw Error('group-filter-conflict')
  }
  if(Object.hasOwn(view,'controls')){
   const v=view.controls
   if(v===null)delete view.controls
   else{
    if(!Array.isArray(v)||v.length<1||v.length>2||new Set(v).size!==v.length||v.some(k=>!axes.includes(k)))fail()
    choicesFor(view)
   }
  }
  return view
 }
 // Source replacement publishes a new generation. Only the current mounted
 // list can wake a renderer. A detached page cannot overwrite the new one.
 function available(){
  const list=host.querySelector(':scope > .pageList')
  return connected(list)&&sources.has(list)
 }
 function publish(list,items,more=false){
  if(!list?.isConnected||list.parentElement!==host)return
  list.toggleAttribute('data-rt-collection',Array.isArray(items))
  sources.update(list,items,more)
  mounted?.refresh(true)
 }
 function replaceSource(options){
  const scope=host.querySelector(':scope > .pageList')
  return sources.replace({...options,scope})
 }
 function model(bins,total,spec){
  const rows=bins.map((count,i)=>({count,i}))
  if(spec.order!=='fixed')rows.sort((a,b)=>spec.order==='largest'?b.count-a.count:a.count-b.count)
  // If a limit would omit a category, keep the rest explicit. A slice
  // never silently changes the denominator or pretends to be the total.
  const limit=Math.min(spec.limit,rows.length>4?3:4)
  if(rows.length>limit){
   const other=rows.splice(limit).reduce((sum,row)=>sum+row.count,0)
   rows.push({count:other,i:-1})
  }
  // Largest remainder keeps rounded shares at 100. Empty lists have no ratio.
  let residual=100
  for(const row of rows){
   const fraction=total?row.count*100/total:0
   row.width=fraction
   row.percent=Math.floor(fraction)
   row.remainder=fraction-row.percent
   residual-=row.percent
  }
  if(total)for(const row of rows.slice().sort((a,b)=>b.remainder-a.remainder).slice(0,residual))row.percent++
  return rows
 }
 function paint(doc,spec,bins,total,more){
  function el(tag,cls,text){
   const e=doc.createElement(tag)
   if(cls)e.className=cls
   if(text!==undefined)e.textContent=text
   return e
  }
  const l=local,d=dimensions[spec.by],labels=Object.values(d.labels)
  const card=el('div','rtOverview')
  card.dataset.chart=spec.chart
  card.setAttribute('data-visual-private','')
  card.setAttribute('role','group')
  const heading=l(...d.title)
  card.setAttribute('aria-label',heading)
  const title=el('div','rtOverTitle')
  title.append(el('strong','',heading),el('span','',more?l('רק מה שנטען','Loaded only'):l('ברשימה זו','In this list')))
  card.append(title)
  if(spec.where){
   const labels=Object.entries(spec.where).map(([key,values])=>{
    const dim=dimensions[key]
    const label=values.map(value=>l(...dim.labels[value])).join(l(' או ',' or '))
    return values.length>1&&Object.keys(spec.where).length>1?'('+label+')':label
   })
   card.append(el('div','rtOverScope',l('רק ','Only ')+labels.join(l(' וגם ',' and '))))
  }
  if(!total){
   card.append(el('span','rtOverEmpty',spec.where?l('אין התאמות','No matches'):l('אין פריטים להצגה','No items to show')))
   return card
  }
  const band=el('div','rtOverBand'),values=el('div','rtOverValues')
  band.setAttribute('aria-hidden','true')
  const rows=model(bins,total,spec)
  values.style.setProperty('--groups',String(rows.length))
  for(const row of rows){
   const label=row.i<0?l('אחר','Other'):l(...labels[row.i])
   const tile=el('div','rtOverTile')
   const text=spec.format==='percent'?row.percent+'%':String(row.count)
   const value=el('bdi','rtOverValue',text),name=el('span','rtOverName',label)
   value.dir='ltr'
   tile.dataset.ink=String(row.i)
   tile.setAttribute('role','img')
   tile.setAttribute('aria-label',label+' · '+text)
   const stripe=el('i','')
   stripe.dataset.ink=String(row.i)
   stripe.style.width=row.width+'%'
   tile.append(name,value)
   if(spec.chart==='bars'){
    const track=el('div','rtOverTrack')
    track.append(stripe);tile.append(track)
   }else if(spec.chart==='strip')band.append(stripe)
   values.append(tile)
  }
  if(spec.chart==='strip')card.append(band)
  card.append(values)
  return card
 }
 function connect(guard,select){
  let recipe,painted,batch,stopped=false,epoch=0
  let switches
  function releaseChoices(){switches?.clear();switches=null}
  function retire(){releaseChoices();painted?.remove();painted=null}
  function updateChoices(list,spec){
   if(!spec.controls){releaseChoices();return}
   if(!switches?.connected()){releaseChoices()}
   switches??=localAppActions.choices({root:host,owner:'summary',
    allowed:()=>!stopped&&mounted===handle&&available(),
    change(key,value,manual){
     if(!recipe?.controls?.includes(key))return false
     const patch=choicePatch(recipe,key,value)
     if(guard){
      try{guard();return select?.(patch,manual)===true}catch{return false}
     }
     // After saving there is no session, voice driver, storage access or
     // grant. A physical choice can still switch this mounted renderer.
     try{handle.swap(compile(recipe,patch));return true}catch{return false}
    }
   })
   switches.show(painted?.parentElement===host?painted:list,choicesFor(spec),selectedState(spec))
  }
  function revoke(){
   stopped=true;++epoch
   clearTimeout(batch)
   if(mounted===handle)mounted=null
   retire()
  }
  function refresh(replaced=false){
   const turn=++epoch,spec=recipe
   clearTimeout(batch)
   if(!spec||stopped||!host.isConnected||mounted!==handle){retire();return}
   const list=host.querySelector(':scope > .pageList')
   const source=list&&sources.get(list)
   if(!source||list.hidden){retire();return}
   updateChoices(list,spec)
   const reduce=sources.query(source,spec.by,spec.where)
   function run(){
    if(turn!==epoch||stopped||mounted!==handle)return
    if(!host.isConnected||list.parentElement!==host||list.hidden||sources.get(list)!==source){retire();return}
    try{
     guard?.()
     if(turn!==epoch||stopped||mounted!==handle)return
     const result=reduce()
     if(turn!==epoch||stopped||mounted!==handle||sources.get(list)!==source)return
     if(!result){
      // A host scope change immediately removes an old private aggregate.
      // An in-scope alternative can retain its predecessor until complete.
      if(replaced){painted?.remove();painted=null}
      batch=setTimeout(run,0)
      return
     }
     const next=paint(host.ownerDocument,spec,result.bins,result.total,source.more)
     if(turn!==epoch||stopped||mounted!==handle)return
     if(painted?.parentElement===host)painted.replaceWith(next)
     else list.before(next)
     painted=next
    }catch{if(replaced&&turn===epoch)retire()}
   }
   run()
  }
  const handle={refresh,permits:next=>!switches||switches.permits(next?choicesFor(next):[],selectedState(next)),freeze(){guard=select=null},swap(next){if(next===recipe)return;recipe=next;refresh()},close:revoke}
  mounted?.close()
  mounted=handle
  return handle
 }
 function choiceInputs(next,previous){
  return new Map(choicesFor(next).filter(({key})=>!previous?.controls?.includes(key))
   .map(({key,items})=>[localAppActions.familyFor('summary',key),Object.keys(items)]))
 }
 return {contract,compile,connect,publish,available,flow,compileLayout,layoutCSS,capture,replaceSource,choiceInputs}
}
