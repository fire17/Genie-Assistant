// Standalone, synthetic signed component. No real native bridge or data.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const fs=require('node:fs')
const path=require('node:path')

function inventory(){
 const dir=path.resolve(__dirname,'../../android/app')
 const methods=[]
 for(const file of fs.readdirSync(dir).filter(s=>s.endsWith('.java'))){
  const text=fs.readFileSync(path.join(dir,file),'utf8')
  const matches=[...text.matchAll(/@JavascriptInterface\s+public\s+(?:synchronized\s+)?\w+\s+(\w+)\s*\(/g)]
  assert.equal(matches.length,text.match(/@JavascriptInterface\b/g)?.length||0,'Classify new declarations in '+file)
  for(const m of matches)methods.push(file+':'+m[1])
 }
 for(const name of ['approveSend','agentAllow','exportInvite','installRelease','requestKey','control'])
  assert(methods.some(key=>key.endsWith(':'+name)),name)
 return methods
}

test('A new local family works through a second adapter. All annotated Java method names are inert.',async()=>{
 const inventoryNames=inventory()
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:360,height:730}})
  await page.setContent('<main></main>')
  const src=['behavior','tree','app-use'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')
  await page.addScriptTag({content:src})
  const stats=await page.evaluate(names=>{
   const root=document.querySelector('main')
   const tree=visualNodeTree(root,s=>{throw Error(s)},null,root)
   const life=new AbortController()
   let authorized=true,revision=1,actions=0
   const adapter=()=>localAppActions.open({root,signal:life.signal,authorized:()=>authorized,
     revision:()=>revision,expose:n=>tree.expose(n),takeover:()=>{}})
   const port=adapter()
   function assert(ok,reason){if(!ok)throw Error(reason)}
   function packet(channel=port){
    const offers=channel.offer(revision)
    assert(offers.length===1&&offers[0].family==='palette'&&offers[0].choice==='cool','wrong offer')
    assert(!JSON.stringify(offers).includes('private'),'label left the device')
    return {op:'activate',ticket:offers[0].ticket,base:revision}
   }
   assert(port.offer(revision).length===0,'empty view')
   const choice=document.createElement('button')
   choice.textContent='private local example'
   root.append(choice)
   localAppActions.filter(choice,'palette','cool',()=>{actions++;return true},()=>true)
   const copy=choice.cloneNode(true)
   copy.dataset.action='agentAllow'
   root.append(copy)
   const hidden=document.createElement('button')
   root.append(hidden)
   hidden.setAttribute('data-app-protected','')
   localAppActions.filter(hidden,'account','forbidden',()=>{actions+=100;return true},()=>true)
   assert(tree.read().children.length===2&&!tree.expose(hidden),'protected tree')
   const another=adapter()
   const one=packet(),two=packet(another)
   assert(!another.run(one).executed&&!another.run(two).executed,'cross principal')
   assert(port.run(one).executed&&!port.run(one).executed,'single use')
   another.close()
   for(const name of names){
    const p=packet()
    const method=name.split(':')[1]
    assert(!port.run({...p,op:method}).executed,'verb')
    assert(!port.run({...packet(),ticket:method}).executed,'method')
    assert(!port.run({...packet(),method}).executed,'extra field')
   }
   const stale=packet()
   revision++
   assert(!port.run(stale).executed,'stale revision')
   const revoked=packet()
   authorized=false
   assert(!port.run(revoked).executed,'revocation')
   authorized=true
   const disabled=packet()
   choice.disabled=true
   assert(!port.run(disabled).executed,'disabled')
   choice.disabled=false
   const expired=packet()
   const later=performance.now()+16000
   Object.defineProperty(performance,'now',{value:()=>later,configurable:true})
   assert(!port.run(expired).executed,'expired lease')
   delete performance.now
   const latencies=[]
   for(let n=0;n<60;n++){
    const at=performance.now()
    assert(port.run(packet()).executed,'local activation')
    latencies.push(performance.now()-at)
   }
   const detached=packet()
   life.abort()
   assert(!port.run(detached).executed&&port.offer(revision).length===0,'closed')
   tree.close()
   return {actions,n:names.length,latencies}
  },inventoryNames)
  assert.equal(stats.actions,61)
  assert.equal(stats.n,inventoryNames.length)
  const sorted=stats.latencies.sort((a,b)=>a-b)
  console.log('Annotated Java methods checked',stats.n,'synthetic 3-node host only, offer+dispatch p50/p95 ms',sorted[29].toFixed(2),sorted[56].toFixed(2))
 }finally{await browser.close()}
})

// A later model response can refer only to a single, verified local choice.
// Synthetic data is deliberately repeated to catch accidental identity-by-label.
test('A new family keeps a unique selected target in either orientation and drops ambiguous or blocked continuations',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage()
  const src=['behavior','tree','app-use'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')
  for(const [width,height] of [[360,730],[730,360]]){
   await page.setViewportSize({width,height})
   await page.goto('about:blank')
   await page.setContent('<main></main>')
   await page.addScriptTag({content:src})
   const result=await page.evaluate(()=>{
    const root=document.querySelector('main')
    const tree=visualNodeTree(root,s=>{throw Error(s)},null,root)
    const life=new AbortController()
    let revision=1,calls=0
    const port=localAppActions.open({root,signal:life.signal,authorized:()=>true,
     revision:()=>revision,expose:n=>tree.expose(n),takeover:()=>{}})
    const render=mode=>{
     const node=document.createElement('button')
     node.textContent='private-record'
     node.setAttribute('aria-pressed',String(mode==='on'))
     if(mode==='locked')node.setAttribute('data-app-protected','')
     root.append(node)
     localAppActions.filter(node,'display','detail',()=>{
      revision++;calls++
      root.replaceChildren()
      render(mode==='redacted'?'locked':'on')
      if(mode==='ambiguous')render('on')
      return true
     },()=>true)
    }
    function attempt(mode,next='view'){
     root.replaceChildren()
     render(mode)
     const [offer]=port.offer(revision)
     const r=port.run({op:'activate',ticket:offer.ticket,base:revision,next})
     return {r,still:port.current(),leak:JSON.stringify([offer,r]).includes('private-record')}
    }
    const good=attempt('one')
    root.firstElementChild.setAttribute('data-app-protected','')
    const revoked=port.current()
    const duplicate=attempt('ambiguous'),hidden=attempt('redacted'),bad=attempt('one','send')
    life.abort();tree.close()
    return {good,revoked,duplicate,hidden,bad,calls}
   })
   assert.ok(result.good.still)
   assert.equal(result.good.still,result.good.r.after.target)
   assert.equal(result.revoked,null)
   for(const state of [result.duplicate,result.hidden]){
    assert.equal(state.r.executed,true)
    assert.equal(state.r.after,null)
    assert.equal(state.still,null)
   }
   for(const state of [result.good,result.duplicate,result.hidden,result.bad])assert.equal(state.leak,false)
   assert.equal(result.bad.r.executed,false)
   assert.equal(result.calls,3)
  }
 }finally{await browser.close()}
})

test('An arbitrary local choice prepares asynchronously and commits once on the original foreground grant',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage()
  await page.clock.install()
  await page.setContent('<main><button>private synthetic detail</button></main>')
  await page.addScriptTag({content:fs.readFileSync(path.join(__dirname,'app-use.js'),'utf8')})
  const run=await page.evaluate(async()=>{
   const root=document.querySelector('main'),key=root.querySelector('button')
   const life=new AbortController()
   let revision=0,commits=0,granted=true
   const work=[]
   const lease=localAppActions.open({root,signal:life.signal,authorized:()=>granted,revision:()=>revision,
    expose:node=>node===key?'current':null,takeover(){}})
   const bind=()=>localAppActions.filter(key,'palette','cool',{prepare:signal=>new Promise(resolve=>{
    work.push({signal,finish:()=>resolve(()=>{
     ++commits
     key.setAttribute('aria-pressed','true')
     return true
    })})
   })},()=>true)
   bind()
   function begin(){
    const choice=lease.offer(revision)[0]
    if(JSON.stringify(choice).includes('private'))throw Error('private data')
    const args={op:'activate',ticket:choice.ticket,next:'view',base:revision}
    const result=lease.run(args)
    if(lease.run(args).executed)throw Error('ticket replay')
    return result
   }
   const first=begin()
   if(commits!==0)throw Error('premature effect')
   work.at(-1).finish()
   const confirmed=await first
   const rejected=[]
   for(const invalidate of [()=>{revision++},bind,()=>{granted=false},()=>key.setAttribute('data-visual-lock','true'),()=>lease.cancel(),
    ()=>{const label=key.firstChild;const prev=label.nodeValue;label.nodeValue='changed';label.nodeValue=prev},
    ()=>{key.setAttribute('data-visual-lock','');key.removeAttribute('data-visual-lock')},
    ()=>{key.replaceChildren(key.firstChild.cloneNode())}
   ]){
    const current=begin()
    invalidate()
    work.at(-1).finish()
    rejected.push((await current).executed)
    granted=true
    key.removeAttribute('data-visual-lock')
   }
   const obsolete=begin(),previous=work.at(-1),latest=begin()
   previous.finish()
   rejected.push((await obsolete).executed)
   work.at(-1).finish()
   if(!(await latest).executed)throw Error('lost replacement')
   // Starving the timer queue must not extend a grant past its deadline.
   const stuck=begin(),stamp=performance.now(),descriptor=Object.getOwnPropertyDescriptor(performance,'now')
   Object.defineProperty(performance,'now',{configurable:true,value:()=>stamp+4600})
   work.at(-1).finish()
   rejected.push((await stuck).executed)
   if(descriptor)Object.defineProperty(performance,'now',descriptor)
   else delete performance.now
   const delayed=begin()
   window.releaseDelayed=async()=>{
    const result=await delayed
    work.at(-1).finish()
    const final=begin()
    life.abort()
    work.at(-1).finish()
    return [result.executed,(await final).executed,work.every(item=>item.signal.aborted),commits,lease.offer(revision).length]
   }
   return {confirmed,commits,rejected}
  })
  assert.deepEqual(run,{confirmed:{executed:true,operation:'select',after:{target:'current'}},commits:2,rejected:Array(10).fill(false)})
  await page.clock.fastForward(4600)
  assert.deepEqual(await page.evaluate(()=>window.releaseDelayed()),[false,false,true,2,0])
 }finally{await browser.close()}
})


// No product-specific adapters. A runtime model only receives public control
// keys and tickets. The owner can replace private data or remount a row.
test('An unknown source, renderer and selector compose after opening without any new tool verb',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:650,height:640}})
  await page.route('**/*',r=>r.abort())
  await page.setContent('<main><div data-visual-private class="pageList"></div></main>')
  const src=['app-use','collection'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')
  await page.addScriptTag({content:src})
  const result=await page.evaluate(async()=>{
   const host=document.querySelector('main'),list=host.firstElementChild
   const life=new AbortController()
   let rev=1,style='wide',target=0
   const refs=new WeakMap()
   const port=localAppActions.open({root:host,revision:()=>rev,signal:life.signal,authorized:()=>true,
    expose(n){if(!refs.has(n))refs.set(n,'h'+(++target));return refs.get(n)},takeover(){}})
   const operate=(family,choice)=>{
    const options=port.offer(rev)
    if(JSON.stringify(options).includes('PRIVATE'))throw Error('leak')
    const ticket=options.find(o=>o.family===family&&o.choice===choice)?.ticket
    if(!ticket)throw Error('missing '+family+' '+choice)
    return port.run({op:'activate',ticket,base:rev,next:'view'})
   }
   const empty=port.offer(rev).length
   const makePicker=()=>localAppActions.picker({host,family:'tileWidth',options:{wide:'Wide',compact:'Compact',fluid:'Fluid'},
    label:'Density',css:'density',kind:'view',read:()=>style,
    change(key){style=host.dataset.width=key;rev++},allowed:()=>true})
   const chooser=makePicker()
   host.prepend(chooser)
   const issued=port.offer(rev)[0]
   chooser.replaceWith(makePicker())
   const stale=port.run({op:'activate',ticket:issued.ticket,base:rev})
   const active=operate('tileWidth','fluid')
   const valid=active.executed&&port.current()===active.after.target&&host.dataset.width==='fluid'
   const dimension=(title,key,codes)=>({title:[title],labels:Object.fromEntries(codes.map(c=>[c,[c]])),project:r=>r[key]})
   const collection=visualCollection({domain:'unfamiliar',host,local:s=>s,dimensions:{
    light:dimension('Light','shade',['sun','shade']),material:dimension('Material','stock',['cotton','paper']),
    stage:dimension('Stage','phase',['new','used'])
   }})
   const author=collection.connect()
   const data=(shade,stock,phase)=>({shade,stock,phase,name:'PRIVATE'})
   const initial=[data('sun','paper','new'),data('shade','paper','new'),data('sun','cotton','new'),data('sun','paper','used')]
   const count=()=>[...host.querySelectorAll('.rtOverValue')].map(v=>Number(v.textContent))
   collection.publish(list,initial)
   const spec=collection.compile(null,{by:'light',controls:['onlyMaterial','onlyStage']})
   author.swap(spec)
   const before=count()
   const pressed=operate('summaryOnlyMaterial','paper')
   const handle=port.current()
   const node=host.querySelector('[data-visual-key="summaryOnlyMaterial-paper"]')
   node.focus()
   const middle=count()
   operate('summaryOnlyStage','new')
   const narrowed=count()
   const replace=rows=>collection.replaceSource({signal:life.signal,allowed:()=>true,
    prepare:async({domain,version})=>({version,domain,length:rows.length,read:i=>rows[i]})})
   const bad=await replace([data('sun','canvas','new')])
   const intact=count()
   const good=await replace([data('shade','paper','new'),data('shade','paper','new'),data('sun','cotton','new')])
   const swapped=count(),stable=node===document.activeElement&&node.isConnected&&node.getAttribute('aria-pressed')==='true'
   operate('summaryOnlyMaterial','all')
   const reset=count()
   collection.publish(list,[])
   const absent=[count(),host.querySelector('.rtOverEmpty')?.textContent],options=port.offer(rev).filter(o=>o.family==='summaryOnlyMaterial').map(o=>o.choice)
   author.close()
   const closed=port.offer(rev).filter(o=>o.family.startsWith('summary')).length
   life.abort()
   return {empty,stale:stale.executed,valid,before,middle,narrowed,failed:!!bad.error,intact,swapped,stable,reset,
    ok:good.applied&&pressed.executed&&pressed.after.target===handle,absent,options,closed,remaining:port.offer(rev).length}
  })
  assert.deepEqual(result,{empty:0,stale:false,valid:true,before:[3,1],middle:[2,1],narrowed:[1,1],
   failed:true,intact:[1,1],swapped:[0,2],stable:true,reset:[1,2],ok:true,absent:[[],'אין התאמות'],
   options:['all','cotton','paper'],closed:0,remaining:0})
 }finally{await browser.close()}
})

test('A second adapter re-discovers unfamiliar controls, expires the series together and guards an in-flight step',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const p=await browser.newPage()
  await p.setContent('<main><input type="text"></main>')
  await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'app-use.js'),'utf8')})
  const result=await p.evaluate(async()=>{
   const root=document.querySelector('main'),field=root.firstElementChild
   field.focus()
   const scope=new AbortController()
   const axes=['instrument','register','timbre','tempo']
   let now=0,version=1,effects=0,approve=0,ready
   Object.defineProperty(performance,'now',{value:()=>now})
   const host=localAppActions.open({root,field,signal:scope.signal,review:()=>{approve++},authorized:()=>true,
    expose:n=>n.id||'cursor',revision:()=>version,takeover(){}})
   function mount(i){
    const el=document.createElement('button')
    el.id='row'+i
    el.textContent='synthetic-private'
    root.append(el)
    const commit=()=>{
     effects++
     version++
     el.setAttribute('aria-pressed','true')
     if(i<3&&!root.querySelector('#row'+(i+1)))mount(i+1)
     return true
    }
    const op=i===2?{prepare:()=>new Promise(resolve=>{ready=()=>resolve(commit)})}:commit
    localAppActions.filter(el,axes[i],'chosen',op,()=>true)
   }
   mount(0)
   let leak=false
   const read=(initial=false)=>{
    const list=initial?host.offer(version):host.resume(version)
    if(JSON.stringify(list).includes('synthetic-private'))leak=true
    if(!initial&&list.some(o=>o.requires!=='grant'))throw Error('review in continuation')
    return list
   }
   const issue=(options,i,next='select')=>host.run({op:'activate',base:version,next,ticket:options.find(o=>o.family===axes[i]).ticket})
   const start=read(true)
   if(!start.some(o=>o.requires==='tap'))throw Error('missing approval control')
   issue(start,0)
   const second=read()
   if(read().length)throw Error('reissued')
   issue(second,1)
   const third=read(),delayed=issue(third,2)
   const anchor=root.querySelector('#row1')
   anchor.setAttribute('data-app-protected','')
   ready()
   const locked=await delayed
   if(read().length)throw Error('continued after refusal')
   anchor.removeAttribute('data-app-protected')
   now=2000
   issue(read(true),0)
   now=16998
   const last=read()
   now=17001
   const expired=issue(last,1)
   issue(read(true),0)
   issue(read(),1)
   const valid=issue(read(),2)
   ready()
   if(!(await valid).after)throw Error('no selection')
   const fourth=read()
   const end=issue(fourth,3,'view')
   const stopped=read().length
   scope.abort()
   return {families:[second,third,fourth].map(list=>list.map(o=>o.family)),locked:locked.executed,expired:expired.executed,
    stopped,approve,leak,effects,last:end.after.target}
  })
  assert.deepEqual(result,{families:[['register'],['timbre'],['tempo']],locked:false,expired:false,
   stopped:0,approve:0,leak:false,effects:7,last:'row3'})
 }finally{await browser.close()}
})

test('A new choice family can drive local paint. A revoked source stays silent under negation.',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:390,height:740}})
  await page.route('**/*',r=>r.abort())
  await page.setContent('<main><nav></nav><header>Test</header><div data-app-protected></div></main>')
  const src=['behavior','app-use','tree','session'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')
  await page.addScriptTag({content:src})
  const result=await page.evaluate(async()=>{
   const root=document.querySelector('main'),bar=root.firstElementChild,target=root.querySelector('header')
   const life=new AbortController()
   const open=nodeRoot=>openVisualSession({root,signal:life.signal,nodeRoot,authorized:()=>true,
    regions:{badge:{selector:'header',parameters:{radius:['border-radius',0,24]}}}})
   let actions=0
   const bind=(parent,family,value,on)=>{
    const option=document.createElement('button')
    option.textContent='private '+value
    option.setAttribute('aria-pressed',String(on))
    localAppActions.filter(option,family,value,()=>++actions,()=>true)
    parent.append(option)
    return option
   }
   const changes={badge:{when:[{if:['not',['selected','fabric','plain']],set:{radius:19}}]}}
   const send=(v,base,changes)=>v.call(JSON.stringify({op:'present',base,changes}))
   const local=open(root)
   const empty=local.choiceInputs()
   const plain=bind(bar,'fabric','plain',false)
   const active=bind(bar,'fabric','twill',true)
   bind(root.lastElementChild,'pay','commit',true)
   const clone=active.cloneNode(true)
   bar.append(clone)
   const catalog=local.choiceInputs()
   const blocked=send(local,0,{badge:{when:[{if:['selected','pay','commit'],set:{radius:8}}]}})
   const live=send(local,blocked.revision,changes)
   const radii=[]
   async function check(){
    await Promise.resolve()
    radii.push(getComputedStyle(target).borderTopLeftRadius)
   }
   await check()
   plain.setAttribute('data-visual-lock','')
   await check()
   plain.removeAttribute('data-visual-lock')
   await check()
   active.setAttribute('data-app-protected','')
   await check()
   active.removeAttribute('data-app-protected')
   await check()
   const duplicate=bind(bar,'fabric','twill',true)
   await check()
   duplicate.remove()
   await check()
   bar.remove()
   await check()
   root.prepend(bar)
   await check()
   bar.hidden=true
   await check()
   bar.hidden=false
   await check()
   local.close()
   await check()
   const restricted=open(target)
   const hidden=restricted.choiceInputs()
   const narrow=send(restricted,0,changes)
   restricted.close()
   const restored=open(root)
   const again=send(restored,0,changes)
   await check()
   life.abort()
   await check()
   return {catalog,actions,radii,empty,hidden,blocked:blocked.error,narrow:narrow.error,
    live:live.applied,again:again.applied,marker:root.hasAttribute('data-vchoice')}
  })
  assert.deepEqual(result.catalog,{fabric:['plain','twill']})
  assert.equal(result.actions,0)
  assert.equal(result.empty,undefined)
  assert.equal(result.hidden,undefined)
  assert.equal(result.blocked,'behavior-state')
  assert.equal(result.narrow,'behavior-state')
  assert.equal(result.live,true)
  assert.equal(result.again,true)
  assert.equal(result.marker,false)
  assert.deepEqual(result.radii,Array.from({length:14},(_,i)=>i%2?'0px':'19px'))
 }finally{await browser.close()}
})

test('The visible title, binding and original glow stay in agreement until the owner changes target',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:360,height:730}})
  await page.setContent('<main><button aria-pressed="false">Ocean</button></main>')
  await page.addScriptTag({content:['behavior','app-use','tree','session'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')})
  const out=await page.evaluate(async()=>{
   const root=document.querySelector('main'),button=root.firstElementChild
   const life=new AbortController()
   const session=openVisualSession({root,signal:life.signal,authorized:()=>true,regions:{}})
   const bind=()=>localAppActions.filter(button,'palette','sea',()=>true,()=>true,'filter',['Ocean','ים'])
   const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve))
   const visible=()=>!!document.querySelector('[data-visual-cue]')
   bind()
   const key='palette/sea'
   function light(){
    const directory=session.choiceDirectory(),name=directory.resolve(key)
    if(!session.call(JSON.stringify({op:'point',base:session.call('{"op":"catalog"}').revision,name})).indicated)throw Error('cue')
    return {pin:session.capture(),directory,name}
   }
   const original=light()
   button.style.transform='translateX(2px)'
   await tick()
   const stays=original.pin()===original.name&&visible()
   button.firstChild.nodeValue='ים'
   const immediate=!original.pin()&&!original.directory.resolve(key)&&!session.capture()
   await tick()
   const removed=!visible()
   const translated=light()
   const fresh=translated.pin()===translated.name
   bind()
   await tick()
   const replaced=!visible()&&!translated.pin()&&!translated.directory.resolve(key)
   const last=light()
   life.abort()
   return {stays,immediate,removed,fresh,replaced,closed:!visible()&&!last.pin()&&!last.directory.resolve(key)}
  })
  assert.deepEqual(out,{stays:true,immediate:true,removed:true,fresh:true,replaced:true,closed:true})
 }finally{await browser.close()}
})

test('A semantic name stays bound to one live signed control across the entire response',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:392,height:642}})
  await page.route('**/*',r=>r.abort())
  await page.setContent('<main><div><button type="button" aria-pressed="false">fixture-private</button></div></main>')
  const src=['behavior','app-use','tree','session'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')
  await page.addScriptTag({content:src})
  const data=await page.evaluate(()=>{
   const root=document.querySelector('main'),rail=root.firstElementChild
   const session=openVisualSession({root,signal:new AbortController().signal,authorized:()=>true,regions:{}})
   let effects=0
   const bind=button=>localAppActions.filter(button,'novelTool','dusk',()=>++effects,()=>true)
   const first=rail.firstElementChild
   bind(first)
   const old=session.choiceDirectory()
   const key='novelTool/dusk',name=old.resolve(key)
   const point=session.call(JSON.stringify({op:'point',base:0,name}))
   const pin=session.capture()
   const seen=pin()===name
   // Identical label and node, but a different binding.
   bind(first)
   const blocked=pin()===null&&old.resolve(key)===null
   const live=session.choiceDirectory()
   const same=live.resolve(key)===name
   const twin=first.cloneNode(true)
   bind(twin)
   rail.append(twin)
   const conflict=!live.resolve(key)&&!session.choiceDirectory()
   first.replaceWith(twin)
   const moved=live.resolve(key)===null
   const next=session.choiceDirectory()
   const works=!!next.resolve(key)
   rail.setAttribute('data-app-protected','')
   const privateNow=next.resolve(key)===null&&!session.choiceDirectory()
   session.close()
   return {options:old.options,seen,blocked,same,conflict,moved,works,privateNow,effects,lit:point.indicated}
  })
  assert.deepEqual(data,{options:{novelTool:['dusk']},lit:true,seen:true,blocked:true,same:true,
   conflict:true,moved:true,works:true,privateNow:true,effects:0})
 }finally{await browser.close()}
})

// Many ordinary children precede the visible controls. Nothing here names a
// real app surface, and the new options are mounted after opening the grant.
test('A large view keeps the last signed choice addressable, with bounded offers and no stale twin',async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage({viewport:{width:1024,height:760}})
  await page.setContent('<main></main>')
  await page.addScriptTag({content:['behavior','tree','app-use','session','voice'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')})
  const result=await page.evaluate(async()=>{
   const root=document.querySelector('main'),ctrl=new AbortController(),wire=[]
   const allowed=()=>true
   const view=openVisualSession({root,regions:{},authorized:allowed,signal:ctrl.signal,lifetime:30000})
   const present=q=>view.call(JSON.stringify(q))
   const base=()=>present({op:'catalog'}).revision
   const host=localAppActions.open({root,authorized:allowed,signal:ctrl.signal,takeover(){},revision:base,expose:n=>view.expose(n)})
   const driver=visualVoiceTurns({send:q=>wire.push(q),present,allowed,appUse:host,
    choices:()=>view.choiceDirectory(),context:()=>({regions:view.brief(),revision:base()}),
    hint:s=>view.hint(s),capture:()=>view.capture(),notify(){},finish(){}})
   const fragment=document.createDocumentFragment()
   for(let i=0;i<1200;i++)fragment.append(document.createElement('span'))
   root.append(fragment)
   const choices=Object.fromEntries(Array.from({length:12},(_,k)=>['pick'+k,'Ink '+k]))
   let commits=0
   function add(family,options){
    let current='pick0'
    const row=localAppActions.picker({host:root,family,options,label:'Local names',css:'pickers',
     read:()=>current,allowed,change:code=>{current=code;commits++}})
    root.append(row)
    return row
   }
   const first=add('paletteA',choices)
   const middle=add('paletteB',choices)
   const last=add('paletteC',{...choices,pick11:'Winter Sea'})
   const target=last.lastElementChild
   const copy=target.cloneNode(true)
   copy.setAttribute('aria-label','Spoof name')
   root.append(copy)
   const light=()=>document.querySelector('[data-visual-cue]')
   const ambiguous=!view.hint('Ink 9')&&!light()
   const spoof=!view.hint('Spoof name')&&!light()
   const lit=view.hint('Do you see Winter Sea?')===true&&!!light()
   view.hint('')
   middle.setAttribute('data-app-protected','')
   const locked=!!view.hint('Ink 11')&&!!light()
   view.hint('')
   const actions=host.offer(base())
   const available=actions.length
   const visible=actions.every(a=>a.family!=='paletteB')
   const initial=actions.find(o=>o.family==='paletteC'&&o.choice==='pick11')
   if(!initial)throw Error('A control at the end of the mounted view disappeared')
   const twin=add('paletteC',{pick0:'A',pick11:'Winter Sea'})
   const blocked=!host.run({op:'activate',ticket:initial.ticket,base:base()}).executed&&!commits
   const denied=host.offer(base()).every(o=>o.family!=='paletteC'||o.choice!=='pick11')
   twin.remove()
   middle.removeAttribute('data-app-protected')
   const begin=id=>{
    driver.event({type:'input_audio_buffer.committed',item_id:id})
    const req=wire.findLast(m=>m.type==='response.create').response
    return {id,req,index:JSON.parse(req.instructions.split('Current layout capabilities: ')[1])}
   }
   const end=({req,id},cmd)=>{
    driver.event({type:'response.done',response:{metadata:req.metadata,status:'completed',output:[
     {type:'function_call',status:'completed',name:req.tools[0].name,call_id:id,arguments:JSON.stringify(cmd)}]}})
    const receipt=JSON.parse(wire.find(m=>m.item?.call_id===id).item.output)
    driver.event({type:'response.done',response:{metadata:wire.at(-1).response.metadata,status:'completed',output:[]}})
    return receipt
   }
   const turn=begin('one')
   const key='paletteC/pick11',ticket=turn.index.selectionTickets[key]
   const complete=turn.req.tools[0].parameters.properties.ticket.enum.includes(ticket)
   const count=Object.keys(turn.index.selectionTickets).length
   const exact=end(turn,{op:'activate',ticket}).executed&&target.getAttribute('aria-pressed')==='true'
   const locate=begin('two')
   const point=end(locate,{op:'point',name:key}).indicated
   const repeat=begin('three')
   const marked=repeat.index.localControls.find(o=>o.same===true)
   const renew=marked.ticket!==ticket&&marked.choice==='pick11'&&marked.family==='paletteC'
   const same=end(repeat,{op:'activate',name:'same',ticket:marked.ticket}).executed
   const leaked=JSON.stringify(wire).includes('Winter Sea')
   const later=begin('four')
   const stale=later.index.selectionTickets['paletteC/pick8']
   last.children[8].setAttribute('data-visual-lock','')
   const refused=!end(later,{op:'activate',ticket:stale}).executed
   const privateControl=first.firstElementChild
   privateControl.setAttribute('data-private','')
   const privateGone=host.offer(base()).every(o=>o.choice!=='pick0'||o.family!=='paletteA')
   const label=target.textContent
   target.textContent='private replacement'
   const rebound=!view.hint(label)&&!view.hint('private replacement')
   driver.close();ctrl.abort();view.close()
   return {ambiguous,spoof,lit,locked,available,visible,blocked,denied,count,complete,exact,point,renew,same,leaked,refused,privateGone,rebound,commits}
  })
  assert.deepEqual(result,{ambiguous:true,spoof:true,lit:true,locked:true,available:24,visible:true,blocked:true,denied:true,
   count:36,complete:true,exact:true,point:true,renew:true,same:true,leaked:false,refused:true,privateGone:true,rebound:true,commits:1})
 }finally{await browser.close()}
})
