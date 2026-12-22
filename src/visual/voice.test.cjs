// Offline synthetic transport. Advance the clock without opening a microphone.
const assert=require('node:assert/strict')
const {test}=require('node:test')
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'voice.js'),'utf8')
const factory=new Function('performance','setTimeout','clearTimeout','crypto',source+'\nreturn visualVoiceTurns')

function fixture(preflight){
  let time=0,serial=0,finished=0,allowed=true
  const timers=new Map(),wire=[],edits=[],failures=[],notices=[]
  const make=factory({now:()=>time},(run,ms)=>{
    timers.set(++serial,{run,at:time+ms})
    return serial
  },id=>timers.delete(id),require('node:crypto').webcrypto)
  const driver=make({preflight,allowed:()=>allowed,finish:()=>finished++,failure:e=>failures.push(e),
    notify:e=>notices.push(e.type),send:m=>wire.push(m),
    context:()=>({revision:edits.length}),present:q=>{
      edits.push(q)
      return {applied:true,revision:edits.length}
    }})
  function tick(ms){
    time+=ms
    for(const [id,timer] of timers)if(timer.at<=time){
      timers.delete(id)
      timer.run()
    }
  }
  const speech=(type,item_id)=>driver.event({type:'input_audio_buffer.'+type,item_id})
  const requests=()=>wire.filter(m=>m.type==='response.create').map(m=>m.response)
  const latest=()=>requests().at(-1).metadata
  const done=(metadata,call_id,status='completed')=>driver.event({type:'response.done',response:{
    status,metadata,output:call_id?[{type:'function_call',call_id,status:'completed',name:'inbox_view',
    arguments:JSON.stringify({op:'move',base:edits.length,delta:2})}]:[]
  }})
  return {driver,wire,edits,failures,notices,speech,requests,latest,done,tick,
    commit:id=>speech('committed',id),revoke:()=>{allowed=false},finished:()=>finished,
    timers:()=>timers.size}
}

test('a delayed cancellation preserves the next utterance and its own tool budget',()=>{
  const f=fixture()
  f.commit('one')
  const first=f.latest()
  f.speech('speech_started')
  f.speech('speech_stopped')
  f.commit('two')
  f.commit('one')
  f.tick(16000)
  assert.equal(f.requests().length,1)
  assert.equal(f.wire.filter(m=>m.type==='response.cancel').length,1)
  assert.equal(f.driver.audible(),false)
  f.done(first,'too-late','cancelled')
  assert.equal(f.requests().length,2)
  assert.equal(f.requests()[1].tool_choice,'required')
  assert.equal(f.edits.length,0)
  f.done(first,'stale')
  f.tick(14000)
  f.done(f.latest(),'first-edit')
  assert.equal(f.edits.length,1)
  f.tick(1001)
  f.done(f.latest(),'after-budget')
  assert.equal(f.edits.length,1)
  assert.equal(f.requests().at(-1).tool_choice,'none')
  f.done(f.latest())
  assert.equal(f.timers(),0)
  assert.deepEqual(f.failures,[])
})

test('only the latest uninterrupted utterance proceeds, even with out-of-order speech stop',()=>{
  const f=fixture()
  f.commit('one')
  f.commit('two')
  f.speech('speech_started')
  f.commit('three')
  f.done(f.latest(),'discard')
  assert.equal(f.edits.length,0)
  assert.equal(f.requests().length,1)
  f.speech('speech_stopped')
  assert.equal(f.requests().length,2)
  f.done(f.latest(),'edit')
  f.done(f.latest(),'edit')
  f.commit('two')
  f.commit('one')
  assert.equal(f.requests().length,3)
  assert.equal(f.edits.length,1)
  assert.equal(f.timers(),0)
})

test('a missing completion closes once, never dispatches a queued turn or executes a late edit',()=>{
  for(const interrupted of [true,false]){
    const f=fixture()
    f.commit('one')
    if(interrupted)f.commit('two')
    f.tick(interrupted?20000:30000)
    f.done(f.latest(),'late')
    f.commit('three')
    f.driver.close()
    assert.equal(f.requests().length,1)
    assert.equal(f.edits.length,0)
    assert.equal(f.finished(),1)
    assert.equal(f.timers(),0)
    assert.deepEqual(f.failures,['timeout'])
    assert.equal(f.driver.audible(),false)
  }
})

test('closing, losing access and opening a new session reject obsolete callbacks',()=>{
  const old=fixture(),live=fixture()
  old.commit('one')
  old.driver.close()
  old.tick(40000)
  assert.equal(old.finished(),1)
  assert.deepEqual(old.failures,[])
  assert.equal(old.timers(),0)
  live.commit('one')
  assert.notEqual(old.latest().layout,live.latest().layout)
  live.done(old.latest(),'stale')
  assert.equal(live.timers(),1)
  assert.deepEqual(live.notices,[])
  live.done(live.latest(),'current')
  assert.equal(live.edits.length,1)
  live.revoke()
  live.done(live.latest(),'revoked')
  live.tick(30000)
  assert.equal(live.edits.length,1)
  assert.equal(live.finished(),1)
  assert.equal(live.timers(),0)
  assert.deepEqual(live.failures,[])
})

test('bounded continuations do not restore exhausted tool permissions',()=>{
  const f=fixture()
  f.commit('one')
  for(let i=0;i<8;i++)f.done(f.latest(),'call-'+i)
  assert.equal(f.requests().at(-1).tool_choice,'none')
  f.done(f.latest(),'extra')
  assert.equal(f.edits.length,8)
  assert.equal(f.timers(),0)
})

test('inspection and a past success never authorize a spoken edit acknowledgement',()=>{
  const sent=[],seen=[]
  const make=factory({now:()=>1},()=>0,()=>{},require('node:crypto').webcrypto)
  const d=make({allowed:()=>true,finish(){},notify(){},send:m=>sent.push(m),
    present:q=>{
      seen.push(q.op)
      return q.op==='present'?{revision:1,applied:true}:{revision:1,edit:{}}
    }})
  const turn=item_id=>d.event({type:'input_audio_buffer.committed',item_id})
  const latest=()=>sent.at(-1).response
  const done=op=>d.event({type:'response.done',response:{metadata:latest().metadata,status:'completed',
    output:op?[{type:'function_call',call_id:'c'+sent.length,name:'inbox_view',
      arguments:JSON.stringify({op}),status:'completed'}]:[]}})
  turn('draw')
  done('present')
  assert.equal(latest().tool_choice,'auto')
  assert.equal(latest().output_modalities,undefined)
  done()
  turn('redraw')
  done('inspect')
  assert.deepEqual(latest().output_modalities,['text'])
  assert.equal(latest().tool_choice,'required')
  done('no_edit')
  assert.equal(latest().tool_choice,'none')
  assert.match(latest().instructions,/No change was applied/)
  done()
  turn('missing')
  done()
  assert.match(latest().instructions,/No change was applied/)
  assert.deepEqual(seen,['present','inspect'])
  d.close()
})

function streamed(){
  let released=0
  const early=[]
  const f=fixture(input=>{
    early.push(JSON.parse(input))
    return ()=>released++
  })
  f.commit('draw')
  const metadata=f.latest()
  const item={type:'function_call',id:'i',name:'inbox_view',call_id:'one',status:'completed',
    arguments:JSON.stringify({op:'present',changes:{surface:{radius:8}}})}
  const emit=(fields={},response_id='r',type='response.output_item.done')=>
    f.driver.event({type,response_id,item:{...item,...fields}})
  const done=(output=[item],status='completed',id='r')=>
    f.driver.event({type:'response.done',response:{metadata,id,status,output}})
  const start=()=>f.driver.event({type:'response.created',response:{metadata,id:'r'}})
  return {...f,item,start,emit,complete:done,early,released:()=>released}
}

test('precompute exactly one complete scoped call, activate and acknowledge once on final approval',()=>{
  const f=streamed()
  f.emit() // no bound response yet
  f.start()
  f.emit({},'other')
  f.emit({},'r','response.function_call_arguments.delta')
  for(const bad of [{status:'incomplete'},{arguments:'{'},{arguments:' '.repeat(8193)},{id:''},
                    {type:'message'},{name:'phone_action'},{arguments:'{"op":"stock"}'}])f.emit(bad)
  assert.deepEqual(f.early,[])
  f.emit()
  f.emit()
  f.complete([f.item],'completed','other')
  assert.deepEqual(f.early,[{op:'present',base:0,changes:{surface:{radius:8}}}])
  assert.deepEqual(f.edits,[])
  assert.equal(f.wire.length,1)
  f.complete()
  f.complete()
  assert.deepEqual(f.edits,f.early)
  assert.equal(f.released(),1)
  const receipts=f.wire.filter(m=>m.type==='conversation.item.create')
  assert.equal(receipts.length,1)
  assert.deepEqual(JSON.parse(receipts[0].item.output),{applied:true,revision:1})
  assert.equal(f.requests().at(-1).tool_choice,'auto')
  f.driver.close()
})

test('speech, revocation, budget and identity changes discard speculative work without an edit',()=>{
  for(const reject of [
    f=>f.speech('speech_started'), f=>f.commit('newer'), f=>f.driver.close(), f=>f.revoke(),
    f=>f.tick(15001), f=>f.tick(30001), f=>f.complete([f.item],'cancelled'),
    f=>f.complete([f.item,{...f.item,call_id:'two'}]), f=>f.emit({id:'conflict'}),
    f=>f.complete([{...f.item,id:'another'}]), f=>f.complete([{...f.item,call_id:'other'}]),
    f=>f.complete([{...f.item,arguments:'{"op":"stock"}'}])
  ]){
    const f=streamed()
    f.start();f.emit()
    reject(f)
    f.complete()
    f.driver.close()
    assert.equal(f.edits.length,0)
    assert.equal(f.released(),1)
    assert.equal(f.timers(),0)
  }
})

test('detached compilation preserves manual alternatives, reuses approved work and respects undo',()=>{
  const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'session.js'),'utf8')
  const open=new Function('window',source+'\nreturn openVisualSession')({})
  let active,compiled=0
  const sheets=new Set()
  const root={
    isConnected:true,hasAttribute:()=>false,setAttribute:(_,id)=>active=id,removeAttribute:()=>active=null,
    ownerDocument:{head:{append:s=>sheets.add(s)},
      createElement:()=>({sheet:{cssRules:[{}]},isConnected:true,remove(){sheets.delete(this)}})}
  }
  const regions={surface:{get selector(){compiled++;return '.surface'},parameters:{radius:['border-radius',0,16]}}}
  const controller=new AbortController()
  const view=open({root,regions,authorized:()=>true,signal:controller.signal})
  const edit=(radius,op='present',base=0)=>JSON.stringify({op,base,changes:{surface:{radius}}})
  try {
    const choices=[1,2,3].map(n=>view.call(edit(n,'prepare')).candidate)
    const drop=view.preflight(edit(7))
    assert.equal(sheets.size,3)
    assert.deepEqual(view.snapshot(),{})
    assert(!active)
    drop()
    assert(view.call(JSON.stringify({op:'apply',base:0,candidate:choices[0]})).applied)
    assert.equal(view.call(edit(7)).error,'stale')
    const packet=edit(8,'present',1)
    view.preflight(packet)
    const count=compiled
    assert.equal(view.snapshot().surface.radius,1)
    assert(view.call(packet).applied)
    assert.equal(compiled,count)
    assert(view.call('{"op":"undo","base":2}').applied)
    assert.equal(view.snapshot().surface.radius,1)
    assert.throws(()=>view.preflight(edit(50,'present',3)),/range/)
    view.preflight(edit(4,'present',3))
    controller.abort()
    assert(view.call(edit(4,'present',3)).error)
    assert.equal(sheets.size,0)
    assert(!active)
  }finally{view.close()}
})
