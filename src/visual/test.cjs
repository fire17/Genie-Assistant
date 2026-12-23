// Real packaged Android page, synthetic account and data. No network or device.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {execFileSync}=require('node:child_process')
const src=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
function pack(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'genie-visual-'))
  try{
    const file=path.join(dir,'phone.html')
    execFileSync(process.execPath,['android/pack.cjs',file],{cwd:path.join(__dirname,'../..')})
    return fs.readFileSync(file,'utf8')
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
async function run(b,html,dir,width){
 const page=await b.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'})
 const failures=[]
 page.on('pageerror',e=>failures.push(e.message))
 await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort())
 await page.addInitScript(()=>{
  window.GenieHost={chatTask:()=>true,overlay:()=>false,selected:()=>false,paired:()=>false,homeAccess:()=>false,
    overlayAllowed:()=>false,lineMode:()=>'off',sharingHealth:()=>false,linkState:()=>'offline',linkHealth(){},shareHealth(){},pinChat(){}}
 })
 await page.goto('https://appassets.androidplatform.net/index.html')
 await page.evaluate(w=>deviceInsets(w,844,24,16,0),width)
 await page.locator('#chatKinds').waitFor()
 await page.evaluate(d=>{document.querySelector('#stage').dir=d;return document.fonts.ready},dir)
 await page.waitForTimeout(300)
 // The test injects trusted local source. The model boundary accepts only JSON.
 await page.evaluate(src('behavior.js')+'\n'+src('discovery.js')+'\n'+src('session.js')+'\n'+src('inbox.js')+'\n'+src('turn.js')+'\n'+src('progress.js')+
  '\nwindow.previewTest={stream:progressiveViews,drive:visualTurns,open:openVisualSession,regions:inboxVisualRegions}')
 const shot=async id=>{
   if (process.env.GENIE_VISUAL_SHOTS) await page.screenshot({path:path.join(process.env.GENIE_VISUAL_SHOTS,dir+width+id+'.png'),clip:{x:0,y:0,width,height:420}})
 }
 await shot('original')
 // Synthetic Android voice wire. No microphone, provider login or API usage.
 await page.evaluate(()=>{
   window.visualWire=[]
   Object.assign(window.GenieHost,{paired:()=>true,
    control:packet=>visualWire.push(JSON.parse(packet)),
    realtime:enabled=>visualWire.push({mic:enabled})})
 })
 const titleY=await page.locator('#chatKinds').evaluate(el=>el.getBoundingClientRect().top)
 const checkLine=async()=>{
  await page.waitForFunction(()=>{
   const line=document.querySelector('#voiceStrip'),dock=document.querySelector('.rtShade')
   return line&&dock&&Math.abs(parseFloat(getComputedStyle(line).top)-dock.offsetTop)<2
  },null,{timeout:2200})
  assert.equal(await page.locator('#chatKinds').evaluate(el=>el.getBoundingClientRect().top),titleY)
  assert(!await page.locator('#stage[data-call-strip],.genieCallStop,.rtSheet[aria-modal]').count())
  assert(await page.locator('#voiceStrip').isVisible())
  assert(!await page.locator('#appDock').isVisible())
  assert.equal(await page.locator('.rtSheet').getAttribute('role'),'region')
 }
 await page.locator('#inboxMore').tap()
 await page.locator('#menu').getByText(/Realtime|מצב זמן אמת/).tap()
 assert.equal(await page.locator('.rtTalk').getAttribute('aria-pressed'),'true')
 assert(await page.locator('.rtStartVoice').isVisible())
 await checkLine()
 assert(!await page.locator('.rtSample,.rtNudge:visible,.rtStock:visible').count())
 assert.equal(await page.evaluate(()=>visualWire.some(m=>m.mic)),false)
 await page.locator('.rtEdit').tap()
 // An earlier preset should not mask a confirmed live change.
 await page.locator('[data-setting=searchShape][data-option=round]').tap()
 await page.locator('.rtSave').tap()
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='30px')
 await page.locator('.rtTalk').tap()
 await page.locator('.rtStartVoice').tap({timeout:3400})
 await page.waitForFunction(()=>visualWire.some(m=>m.mic),null,{timeout:2200})
 await checkLine()
 await page.evaluate(()=>{
  const send=payload=>deviceEvent('realtime',JSON.stringify(payload))
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  deviceEvent('J',JSON.stringify({type:'ready'}))
  const commit=id=>send({type:'input_audio_buffer.committed',item_id:id})
  const latest=()=>visualWire.findLast(m=>m.type==='response.create')?.response
  let serial=0
  const command=(args,fn='inbox_view',token=latest()?.metadata?.layout)=>{
   const id='synthetic'+(++serial)
   send({type:'response.done',response:{status:'completed',metadata:{layout:token},output:[
    {type:'function_call',status:'completed',call_id:id,name:fn,arguments:JSON.stringify(args)}]}})
   const out=visualWire.find(m=>m.item?.call_id===id)?.item.output
   return out&&JSON.parse(out)
  }
  check(!command({op:'stock',base:0}),'unrequested')
  commit('voice-one')
  check(latest().tools.length===1 && latest().tools[0].name==='inbox_view','scoped')
  const contract=JSON.parse(latest().instructions.split('Current layout capabilities: ')[1])
  check(contract.direction===document.querySelector('#stage').dir && contract.revision===0 &&
    contract.regions.search.ranges.radius[1]===24 && !latest().instructions.includes('searchBox'),'fast contract')
  check(contract.regions.search.events.includes('listScroll'),'event index')
  const before=command({op:'catalog'})
  check(before.regions.includes('search')&&before.parents.search==='shelf'&&
    before.parents.marks==='rows'&&contract.regions.search.parent===before.parents.search,'find')
  const port=command({op:'inspect',name:'marks'})
  check(port.signals.includes('unread') && !port.bounds &&
    contract.regions.marks.signals.includes('draft'),'data ports')
  const inspect=command({op:'inspect',name:'search'})
  check(inspect.revision===0 && inspect.ranges.radius && inspect.parent==='shelf' &&
    JSON.stringify(inspect.events)===JSON.stringify(contract.regions.search.events),'inspect')
  const first=command({op:'present',base:0,changes:{search:{radius:10}}})
  check(first.applied && first.revision===1 && first.last.value===10,'first view')
  const fine=command({op:'adjust',delta:2})
  check(fine.applied && fine.revision===2 && fine.last.value===12,'relative follow-up bound to observed revision')
  const moved=command({op:'move',base:2,delta:2})
  check(moved.applied && moved.revision===3 && moved.shift===2,'selector')
  check(command({op:'undo',base:3}).shift===0,'restore selector')
  check(command({op:'redo',base:4}).shift===2,'redo selector')
  const delayed=latest().metadata.layout
  send({type:'input_audio_buffer.speech_started'})
  send({type:'input_audio_buffer.speech_stopped'})
  commit('voice-two')
  check(command({op:'stock',base:2},'inbox_view',delayed).error==='not-executed','interruption')
  check(!command({op:'stock',base:2},'inbox_view',delayed),'late result')
  check(command({op:'inspect',name:'search'}).edit.radius===12,'preserved')
  check(command({op:'catalog'}).customized.join()==='search','index only includes edited regions')
  check(command({kind:'messages'},'phone_action').error==='not-executed','no phone actions')
  check(latest().tool_choice==='none','spoken reply only')
  send({type:'response.done',response:{status:'completed',metadata:latest().metadata,output:[]}})
  commit('voice-fast')
  check(command({op:'present',base:5,changes:{search:{radius:12}}}).revision===6,'single inference')
  check(command({op:'move',base:5,delta:2}).error==='stale','stale move')
  send({type:'response.done',response:{status:'completed',metadata:latest().metadata,output:[]}})
  commit('voice-three')
  for(let i=0;i<8;i++)check(command({op:'catalog'}).revision===6,'bounded continuation')
  check(latest().tool_choice==='none','bounded effort')
 })
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='12px')
 await shot('voice')
 await page.locator('.rtEnd').tap()
 await page.waitForFunction(()=>visualWire.at(-1)?.mic===false,null,{timeout:2600})
 assert.equal(await page.locator('#glass').getAttribute('data-rt-shift'),null)
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='30px')
 await page.locator('.rtEdit').tap()
 await page.locator('.rtStock').tap()
 await page.locator('.rtClose').tap()
 assert(!await page.locator('#stage[data-line-surface]').count())
 assert(await page.locator('#appDock').isVisible())
 await page.waitForFunction(()=>!document.querySelector('#inbox').hasAttribute('data-visual-preview'))
 await page.waitForTimeout(350)
 assert.deepEqual(failures,[])
 // Test a conditional design before committing, and after closing.
 // Check the real, editable field and the restored signed defaults.
 await page.locator('#inboxMore').tap()
 await page.locator('#menu').getByText(/Realtime|מצב זמן אמת/).tap()
 await page.evaluate(()=>visualWire.length=0)
 await page.locator('.rtStartVoice').tap()
 await page.waitForFunction(()=>visualWire.some(m=>m.mic),null,{timeout:2200})
 const delivered=await page.evaluate(()=>{
  const send=payload=>deviceEvent('realtime',JSON.stringify(payload))
  deviceEvent('J',JSON.stringify({type:'ready'}))
  send({type:'input_audio_buffer.committed',item_id:'new-shape'})
  const meta=visualWire.findLast(m=>m.type==='response.create').response.metadata
  const test=['all','searchFocus',['not','selectorOpen']]
  const effect={height:4,color:'#7c9aff',curve:['mul',['sin',['mul',11,'x']],['cos',['mul',18,'x']]]}
  const changes={marks:{from:['all','unread',['not','muted']],effect},
    shelf:{spacing:9},search:{radius:8,effect,during:['recent','listScroll',200],when:[
    {if:test,set:{radius:17,effect}},
    {if:['all',test,'landscape'],set:{effect:{...effect,height:2}}}
  ]}}
  send({type:'response.done',response:{metadata:meta,status:'completed',output:[{
   type:'function_call',status:'completed',call_id:'focus-test',name:'inbox_view',
   arguments:JSON.stringify({op:'present',base:0,changes})}]}})
  return JSON.parse(visualWire.find(m=>m.item?.call_id==='focus-test').item.output)
 })
 assert(delivered.applied,JSON.stringify(delivered))
 const previewInput=page.locator('#searchBox')
 const sentBeforeFocus=await page.evaluate(()=>visualWire.length)
 await page.locator('#sourceStrip .sourceRail').evaluate(rail=>{
  rail.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',pointerId:224}))
  rail.dispatchEvent(new Event('scroll'))
  rail.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerType:'touch',pointerId:224}))
 })
 assert(await page.locator('.rtShade[data-voice]').isVisible())
 assert.equal(await page.locator('#inbox .lookup').evaluate(el=>getComputedStyle(el,'::after').content),'none')
 await previewInput.tap({timeout:2500})
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').height==='4px',null,{timeout:2200})
 await page.evaluate(w=>deviceInsets(w,844,24,16,316),width)
 await checkLine()
 assert(await page.locator('.rtSave').evaluate(el=>el.getBoundingClientRect().bottom<=844-316+1))
 assert(await previewInput.evaluate(el=>el===document.activeElement))
 await page.evaluate(w=>deviceInsets(w,844,24,16,0),width)
 await previewInput.blur()
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').content==='none',null,{timeout:2500})
 assert.equal(await page.evaluate(()=>visualWire.length),sentBeforeFocus)
 await page.locator('.rtSave').tap()
 await page.locator('.rtClose').tap()
 const search=page.locator('#searchBox')
 const readPulse=()=>page.evaluate(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').content!=='none')
 await page.waitForFunction(()=>!document.querySelector('#inbox').hasAttribute('data-vpulse-list-200'))
 await page.locator('#contacts').dispatchEvent('scroll')
 assert(await readPulse(),'saved event without an open session')
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').content==='none',null,{timeout:1800})
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup')).borderRadius==='8px',null,{timeout:2600})
 assert.equal(await page.locator('.sourceShelf').evaluate(el=>getComputedStyle(el).display),'grid')
 assert.equal(await page.locator('.sourceShelf').evaluate(el=>getComputedStyle(el).rowGap),'9px')
 const cells=page.locator('#chatRows > .contact:has(.face):has(.about)')
 const sample=await cells.evaluateAll(rows=>rows.map(el=>({
   marked:getComputedStyle(el,'::before').clipPath.startsWith('polygon'),
   expected:el.classList.contains('unseen')&&!el.hasAttribute('data-muted')
 })))
 assert(sample.length>1)
 assert(sample.every(x=>x.marked===x.expected))
 await search.tap()
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').height==='4px',null,{timeout:2600})
 assert(await search.evaluate(el=>document.activeElement===el))
 await search.blur()
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('#inbox .lookup'),'::after').content==='none',null,{timeout:2600})
 await page.locator('#inboxMore').tap()
 await page.locator('#menu').getByText(/Realtime|מצב זמן אמת/).tap()
 await page.locator('.rtEdit').tap()
 await page.locator('.rtStock').tap()
 await page.locator('.rtClose').tap()
 await page.waitForFunction(()=>!document.querySelector('#inbox').hasAttribute('data-visual-preview'))
 await page.waitForTimeout(350)
 const result=await page.evaluate(()=>{
  const {open,regions}=previewTest,root=document.querySelector('#inbox')
  const abort=new AbortController(),authorized=()=>true
  const view=open({regions,root,authorized,signal:abort.signal})
  const call=(op,base,args={})=>view.call(JSON.stringify({op,base,...args}))
  const input=document.querySelector('#searchBox'),rows=document.querySelector('#chatRows')
  const source=document.querySelector('#sourceStrip'),first=rows.firstElementChild
  const state={input,rows,first,source,view,call,abort}
  window.visualState=state
  const changes={
   shelf:{order:['search','sources'],spacing:3},
   rows:{order:['content','avatar'],inset:12,spacing:9},
   sources:{order:['grid','rail','main'],spacing:5},
   search:{radius:11,effect:{height:5,color:'#5ef3e7',period:2400,
    curve:['mul',['sin',['add',['mul',22,'x'],['mul',3,'phase']]],['sin',['mul',3.14,'x']]]}}
  }
  state.changes=changes
  const before=input.getBoundingClientRect().y
  const output=call('prepare',0,{changes})
  const staged=input.getBoundingClientRect().y
  const active=call('apply',0,{candidate:output.candidate})
  const rect=s=>document.querySelector(s).getBoundingClientRect()
  return {before,staged,output,active,after:rect('#searchBox').y,source:rect('#sourceStrip').y,
   avatar:rect('#chatRows .face').x,about:rect('#chatRows .about').x,
   main:rect('#sourceStrip > [data-inbox-source=main]').x,grid:rect('#sourceGridKey').x,
   effect:getComputedStyle(input.parentNode,'::after').clipPath.slice(0,7),
   animation:getComputedStyle(input.parentNode,'::after').animationName,
   overflow:source.scrollWidth-source.clientWidth}
 })
 assert(result.active.applied,JSON.stringify(result))
 assert.equal(result.before,result.staged)
 assert(result.after<result.source && result.after<result.before,JSON.stringify(result))
 assert.equal(result.avatar>result.about,dir==='ltr',JSON.stringify(result))
 assert.equal(result.main>result.grid,dir==='ltr',JSON.stringify(result))
 assert.equal(result.effect,'polygon')
 assert.equal(result.animation,'none')
 assert(result.overflow<=1)
 await shot('custom')
 const check=await page.evaluate(async()=>{
  const {input,source,first,call,view,abort,changes}=visualState
  const {open,regions}=previewTest
  const root=document.querySelector('#inbox'),scroll=document.querySelector('#contacts')
  const count=()=>document.querySelectorAll('style').length
  const base=count()-1
  function expect(ok,label){if(!ok)throw Error(label)}
  input.focus({preventScroll:true})
  input.value='private-synthetic'
  input.setSelectionRange(2,5)
  scroll.scrollTop=90
  const y=scroll.scrollTop
  expect(y>0,'requires scroll')
  const details=call('inspect',1,{name:'search'})
  expect(!JSON.stringify(details).includes(input.value)&&details.edit.radius===11,'minimal context')
  details.edit.radius=999
  expect(call('adjust',1,{delta:2}).applied,'context')
  expect(getComputedStyle(input.parentNode).borderRadius==='13px','relative')
  expect(call('apply',1,{candidate:'old'}).error==='stale','stale')
  for(const bad of [
   {search:{effect:{...changes.search.effect,color:'red; display:none'}}},
   {search:{effect:{...changes.search.effect,curve:['eval','input']}}},
   {search:{radius:999}}, {sources:{order:['main','rail','rail']}},
   {rows:{html:'<b>unsafe</b>'}}, {unknown:{spacing:0}}, {search:{action:'send'}}
  ])expect(call('prepare',2,{changes:bad}).error,'blocked')
  expect(view.call('{"op":"prepare","base":2,"changes":{"__proto__":{}}}').error,'prototype')
  expect(view.call(' '.repeat(8193)).error,'size')
  for(let i=0;i<15;i++)expect(call('prepare',2,{changes:{search:{radius:i}}}).candidate,'stage')
  expect(count()-base<=5,'bounded staging')
  expect(call('undo',2).applied,'undo')
  expect(call('redo',3).applied,'redo')
  expect(call('stock',4).applied,'stock')
  expect(!root.hasAttribute('data-visual-preview'),'stock restored')
  const times=[],layouts=[]
  for(let i=0;i<40;i++){
   await new Promise(requestAnimationFrame)
   const start=performance.now()
   const value=call(i%2?'redo':'undo',5+i)
   const commit=performance.now()
   expect(value.applied,'swap')
   input.getBoundingClientRect()
   const measured=performance.now()
   times.push(commit-start);layouts.push(measured-commit)
  }
  expect(document.activeElement===input && document.querySelector('#searchBox')===input &&
   input.value==='private-synthetic'&&input.selectionStart===2&&input.selectionEnd===5,'caret')
  expect(first===document.querySelector('#chatRows').firstElementChild&&scroll.scrollTop===y,'row and scroll')
  expect(call('undo',45).applied,'restore preview')
  input.value=''
  input.blur()
  const banner=document.querySelector('#releaseBanner')
  banner.hidden=false
  expect(getComputedStyle(document.querySelector('.sourceShelf')).display==='contents','banner')
  banner.hidden=true
  const run=previewTest.drive(view,abort.signal)
  let step=0
  const author=async result=>{
    if(result.error)throw Error(result.error)
    switch(step++){
      case 0: return JSON.stringify({op:'inspect',name:'search'})
      case 1: return JSON.stringify({op:'prepare',base:result.revision,changes:{search:{radius:14}}})
      case 2: return JSON.stringify({op:'apply',base:result.revision,candidate:result.candidate})
      default:return null
    }
  }
  expect((await run(author)).done && step===4,'same model feedback')
  let turn=0
  const follow=await run(info=>{
    if(turn++)return null
    expect(info.last.key==='radius','turn target')
    return JSON.stringify({op:'adjust',base:info.revision,delta:2})
  })
  expect(follow.done && getComputedStyle(input.parentNode).borderRadius==='16px','followup')
  const blocked=await run(info=>{
    call('undo',info.revision)
    return JSON.stringify({op:'stock',base:info.revision})
  })
  expect(blocked.error==='stale','late model')
  expect((await run(()=>'{')).error==='step-limit','bounded tool calls')
  // A local evaluator measures the proposed departure from the intended radius.
  // Avoid any actual provider, recorded voice, artificial wait or hard-coded timing.
  const stream=previewTest.stream(view,abort.signal,proposal=>{
    const distance=Math.abs(16-proposal.search.radius)
    return {ready:distance<=3,score:10-distance,needsMore:distance>0}
  })
  const generate=n=>JSON.stringify({search:{radius:n}})
  const radius=()=>parseFloat(getComputedStyle(input.parentNode).borderRadius)
  const seen=[]
  const improved=await stream.run(()=>generate(14),({pass})=>{
    seen.push(radius())
    return generate(14+pass)
  })
  expect(improved.committed===3 && seen.join()==='14,15' && radius()===16,'first visible before refinement')
  const good=await stream.run(()=>generate(16),()=>{throw Error('unnecessary computation')})
  expect(good.reason==='complete' && good.committed===1,'no idle compute')
  const lower=await stream.run(()=>generate(15),()=>generate(13))
  expect(lower.reason==='kept' && lower.committed===1 && radius()===15,'never regress')
  const broken=await stream.run(()=>generate(14),()=>'{')
  expect(broken.reason==='invalid' && radius()===14,'retain good frame on failure')
  let release,started
  const ready=new Promise(resolve=>{started=resolve})
  const slow=stream.run(()=>generate(15),()=>new Promise(resolve=>{release=resolve;started()}))
  await ready
  const next=await stream.run(()=>generate(16))
  release(generate(13))
  expect((await slow).reason==='stopped' && radius()===16 && next.committed===1,'newer request wins')
  const manual=await stream.run(()=>generate(14),({revision})=>{
    call('undo',revision)
    return generate(16)
  })
  expect(manual.reason==='superseded' && radius()===16,'manual change wins')
  const stop=await stream.run(()=>generate(15),()=>{stream.stop();return generate(16)})
  expect(stop.reason==='stopped' && radius()===15,'keep current')
  const timed=await stream.run(()=>new Promise(()=>{}),undefined,{budget:8})
  expect(timed.reason==='stopped' && !timed.committed && radius()===15,'budget')
  stream.dispose()
  const waiting=run(()=>new Promise(()=>{}))
  expect((await run(author)).error==='busy','single writer')
  abort.abort()
  expect((await waiting).error==='expired','in-flight revocation')
  expect(!root.hasAttribute('data-visual-preview')&&count()===base,'cleanup')
  expect(call('catalog').error==='expired','revoked')
  let allowed=true
  const grant=open({root,regions,authorized:()=>allowed,signal:new AbortController().signal})
  allowed=false
  expect(grant.call('{"op":"catalog"}').error==='expired','withdrawn')
  // Measure the host readback path independently of cached undo/redo.
  // This is local activation through computed style, not phone paint time.
  const probe=open({root,regions,authorized:()=>true,signal:new AbortController().signal})
  const measuredEdits=[]
  input.focus({preventScroll:true})
  input.value='synthetic';input.setSelectionRange(1,6)
  for(let i=0;i<40;i++){
   await new Promise(requestAnimationFrame)
   const radius=7+i%12
   const packet=JSON.stringify({op:'present',base:i,changes:{search:{radius}}})
   const start=performance.now()
   const receipt=probe.call(packet,true)
   measuredEdits.push(performance.now()-start)
   expect(receipt.applied&&receipt.checked?.length===1&&receipt.checked[0].key==='radius'&&
    receipt.checked[0].name==='search'&&receipt.checked[0].kind==='computed-style','checked edit')
   expect(getComputedStyle(input.parentElement).borderTopLeftRadius===radius+'px','rendered value')
   expect(count()-base<=12,'bounded measured history')
  }
  probe.close()
  expect(count()===base&&!root.hasAttribute('data-visual-preview'),'measured edits released')
  expect(document.activeElement===input&&input.value==='synthetic'&&input.selectionStart===1&&input.selectionEnd===6,'measured focus')
  input.value='';input.blur()
  const p95=s=>s.sort((a,b)=>a-b)[Math.ceil(s.length*.95)-1]
  return {samples:times.length,activationP95:p95(times),layoutP95:p95(layouts),
    checkedEdits:measuredEdits.length,checkedEditP95:p95(measuredEdits)}
 })
 // Reuse one declaration on two separate host grants. Calls reconstructs
 // the entire group on each tap. No component id appears in the rule.
 for(const [where,filters] of [['inbox','#inbox .filters'],['dockPage','#dockPage .callFilters']]){
  if(where==='dockPage')await page.locator('[data-dock=calls]').tap({timeout:2200})
  const buttons=page.locator(filters+' > button[aria-pressed]')
  await buttons.first().waitFor({timeout:2200})
  const outcome=await page.evaluate(where=>{
   const root=document.getElementById(where)
   const v=previewTest.open({root,authorized:()=>true,signal:new AbortController().signal,indicatorInputs:{}})
   window.testPaint=v
   return v.call(JSON.stringify({op:'present',base:0,changes:{
    groupButtons:{indicator:{from:'active',edges:['top','bottom'],size:2,color:'#B997FF'}}
   }}))
  },where)
  assert(outcome.applied,JSON.stringify(outcome))
  const selected=()=>buttons.evaluateAll(items=>items.map(el=>({
   lit:getComputedStyle(el).boxShadow.includes('185, 151, 255'),
   active:el.getAttribute('aria-pressed')==='true'
  })))
  function verify(snapshot){
   assert.equal(snapshot.filter(s=>s.active).length,1)
   for(const s of snapshot)assert.equal(s.lit,s.active,JSON.stringify(snapshot))
   return snapshot.findIndex(s=>s.lit)
  }
  const a=verify(await selected()),b=a===1?0:1
  await buttons.nth(b).tap({timeout:2200})
  assert.equal(verify(await selected()),b)
  await shot(where+'-pressed')
  const undo=await page.evaluate(()=>{
   const result=testPaint.call(JSON.stringify({op:'undo',base:1}))
   testPaint.close()
   delete window.testPaint
   return result
  })
  assert(undo.applied)
  assert(!(await selected()).some(s=>s.lit))
  assert((await selected())[b].active)
 }
 await page.locator('[data-dock=chat]').tap({timeout:2200})
 await page.locator('#sourceGridKey').tap()
 await page.locator('#sourceGrid').waitFor({timeout:1400})
 assert.deepEqual(failures,[])
 console.log(dir,width,check)
 await page.close()
}
;(async()=>{
 const html=pack(),browser=await chromium.launch({channel:'chrome'})
 try{
  for(const [dir,w] of [['rtl',390],['ltr',360]])await run(browser,html,dir,w)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
