// Offline synthetic transport. Advance the clock without opening a microphone.
const assert=require('node:assert/strict')
const {test}=require('node:test')
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'voice.js'),'utf8')
const factory=new Function('performance','setTimeout','clearTimeout','crypto',source+'\nreturn visualVoiceTurns')

function fixture(preflight,stopPlayback){
  let time=0,serial=0,finished=0,allowed=true
  const timers=new Map(),wire=[],edits=[],failures=[],notices=[]
  const make=factory({now:()=>time},(run,ms)=>{
    timers.set(++serial,{run,at:time+ms})
    return serial
  },id=>timers.delete(id),require('node:crypto').webcrypto)
  const driver=make({preflight,stopPlayback,allowed:()=>allowed,finish:()=>finished++,failure:e=>failures.push(e),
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

test('a late stop or commit cannot replace the correction, even before the old commit',()=>{
  const f=fixture()
  f.speech('speech_started','abandoned')
  f.speech('speech_started','correction')
  f.speech('speech_stopped','abandoned')
  f.commit('abandoned')
  assert.equal(f.requests().length,0)
  f.commit('correction')
  assert.equal(f.requests().length,0)
  f.speech('speech_stopped','correction')
  assert.equal(f.requests().length,1)
  const chosen=f.latest()
  f.speech('speech_started','abandoned')
  f.speech('speech_started','correction')
  f.commit('abandoned')
  assert.equal(f.wire.filter(m=>m.type==='response.cancel').length,0)
  f.done(chosen,'apply')
  assert.equal(f.edits.length,1)
  f.driver.close()
  assert.equal(f.timers(),0)
})

test('manual selection during dictation retires even an uncommitted utterance',()=>{
  for(const when of ['during','after-stop','after-commit']){
    const f=fixture()
    f.speech('speech_started','old')
    if(when==='after-stop')f.speech('speech_stopped','old')
    if(when==='after-commit')f.commit('old')
    f.driver.supersede()
    f.commit('old')
    f.speech('speech_stopped','old')
    assert.equal(f.requests().length,0,when)
    f.speech('speech_started','new')
    f.speech('speech_stopped','new')
    f.commit('new')
    assert.equal(f.requests().length,1)
    f.done(f.latest(),'fresh')
    assert.equal(f.edits.length,1)
    f.driver.close()
    assert.equal(f.timers(),0)
  }
})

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

test('only the matching acknowledgement speaks and the owner can silence its buffered tail exactly once',()=>{
  const stops=[],f=fixture(null,tag=>stops.push(tag))
  const response=(type,id,output=[],metadata=f.latest())=>f.driver.event({type:'response.'+type,
    response:{metadata,id,status:'completed',output}})
  f.commit('one')
  response('created','plan')
  assert.equal(f.driver.audible(),false)
  response('done','plan',[{type:'function_call',status:'completed',name:'inbox_view',
    call_id:'single',arguments:JSON.stringify({op:'move',delta:2})}])
  assert.equal(f.edits.length,1)
  const acknowledgement=f.latest()
  assert.equal(f.driver.audible(),false)
  response('created','answer')
  assert.equal(f.driver.audible(),true)
  response('done','answer')
  assert.equal(f.driver.audible(),true)
  f.driver.supersede()
  f.driver.supersede()
  assert.deepEqual(stops,[acknowledgement.layout])
  assert.equal(f.driver.audible(),false)
  f.commit('two')
  response('created','answer',[],acknowledgement)
  assert.equal(f.driver.audible(),false)
  assert.equal(f.requests().at(-1).tool_choice,'required')
  f.driver.close()
  assert.equal(f.timers(),0)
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
  const d=make({allowed:()=>true,finish(){},notify(){},send:m=>sent.push(m),context:()=>({revision:seen.length}),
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

test('a local comparison click retires an in-flight voice turn and its follow-ups',()=>{
  const f=fixture()
  f.commit('one')
  const first=f.latest()
  f.driver.supersede()
  f.done(first,'late')
  assert.equal(f.requests().length,1)
  assert.equal(f.edits.length,0)
  f.commit('two')
  f.done(f.latest(),'fresh')
  assert.equal(f.edits.length,1)
  f.driver.close()
  assert.equal(f.timers(),0)
})

test('local revision supersedes the last model receipt and a stale correction is never replayed',()=>{
  for(const fresh of [true,false]){
    const wire=[],seen=[]
    let serial=0
    const make=factory({now:()=>5},()=>0,()=>{},require('node:crypto').webcrypto)
    const d=make({allowed:()=>true,finish(){},notify(){},send:e=>wire.push(e),
      context:()=>({revision:4,comparison:{selected:2,count:2}}),
      present:command=>{
        seen.push(command.op)
        return {revision:fresh?4:5}
      }})
    d.event({type:'input_audio_buffer.committed',item_id:'activate'})
    const last=()=>wire.at(-1).response
    const old=()=>d.event({type:'response.done',response:{status:'completed',metadata:last().metadata,
      output:[{type:'function_call',name:'inbox_view',status:'completed',call_id:'late'+(++serial),
        arguments:JSON.stringify({op:'choose',choice:1,base:1})}]}})
    assert.deepEqual(last().tools[0].parameters.properties.base.enum,[4])
    assert.match(last().instructions,/Selected option 2/)
    old()
    assert.deepEqual(seen,['catalog'])
    if(fresh){
      assert.equal(last().tool_choice,'required')
      assert.deepEqual(last().output_modalities,['text'])
      old()
      assert.deepEqual(seen,['catalog'])
    }
    assert.equal(last().tool_choice,'none')
    assert.match(last().instructions,/No change was applied/)
    d.close()
  }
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

test('every order of correction stop, commit, previous completion and local override converges',()=>{
  function* orders(events){
    if(!events.length){yield [];return}
    for(const event of events)for(const rest of orders(events.filter(e=>e!==event)))yield [event,...rest]
  }
  let checked=0
  for(const manual of [false,true]){
    const events=['stop','commit','old']
    if(manual)events.push('manual')
    for(const order of orders(events)){
      const f=streamed()
      f.start()
      f.emit()
      f.speech('speech_started','next')
      const delivered=new Set()
      for(const action of order){
        delivered.add(action)
        if(action==='old')f.complete()
        if(action==='commit')f.commit('next')
        if(action==='stop')f.speech('speech_stopped','next')
        if(action==='manual')f.driver.supersede()
        // A replay from the obsolete turn must not acquire ownership.
        f.speech('speech_started','draw')
        f.speech('speech_stopped','draw')
        f.commit('draw')
        if(!['stop','commit','old'].every(e=>delivered.has(e)))
          assert.equal(f.requests().length,1,order.join('/'))
      }
      const sent=!manual||order.at(-1)==='manual'
      assert.equal(f.requests().length,sent?2:1,order.join('/'))
      if(sent)f.done(f.latest(),'new-result')
      assert.equal(f.edits.length,manual?0:1,order.join('/'))
      assert.equal(f.released(),1)
      const receipts=f.wire.filter(m=>m.item?.call_id==='one')
      assert.equal(receipts.length,1)
      assert.equal(JSON.parse(receipts[0].item.output).error,'not-executed')
      f.driver.close()
      assert.equal(f.timers(),0)
      checked++
    }
  }
  assert.equal(checked,30)
})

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

test('a temporary loss during preflight expires the grant and releases staged work immediately',()=>{
  for(const deny of [false,'throw']){
    let permitted=true, ends=0, stored=0, edits=0
    const make=factory({now:()=>1},()=>0,()=>{},require('node:crypto').webcrypto)
    const sent=[]
    const d=make({allowed:()=>{
      if(permitted==='throw')throw Error('host offline')
      return permitted
    },finish:()=>ends++,notify(){},send:m=>sent.push(m),context:()=>({revision:5}),
      present(){edits++},preflight(){stored++;return ()=>stored--}})
    d.event({type:'input_audio_buffer.committed',item_id:'one'})
    const response={id:'turn',metadata:sent[0].response.metadata,status:'completed'}
    d.event({type:'response.created',response})
    const item={type:'function_call',name:'inbox_view',status:'completed',call_id:'change',id:'preview',
      arguments:JSON.stringify({op:'present',changes:{search:{radius:12}}})}
    d.event({type:'response.output_item.done',response_id:'turn',item})
    assert.equal(stored,1)
    permitted=deny
    d.event({type:'response.output_item.done',response_id:'turn',item})
    assert.equal(stored,0)
    assert.equal(ends,1)
    permitted=true
    d.event({type:'response.done',response:{...response,output:[item]}})
    d.event({type:'input_audio_buffer.committed',item_id:'two'})
    assert.equal(sent.length,1)
    assert.equal(d.audible(),false)
    d.close()
    assert.equal(ends,1)
    assert.equal(edits,0)
  }
})

test('unseen revisions cannot stage or apply a change, including on a secondary surface',()=>{
  for(const context of [()=>null,()=>({revision:1}),()=>{throw Error('unavailable')}]){
    const make=factory({now:()=>1},()=>0,()=>{},require('node:crypto').webcrypto)
    const sent=[],stages=[],visits=[]
    const d=make({allowed:()=>true,finish(){},notify(){},send:m=>sent.push(m),context,
      surface:{title:'fixture',description:'preview'},
      present:q=>visits.push(q),preflight:q=>stages.push(q)})
    d.event({type:'input_audio_buffer.committed',item_id:'one'})
    const response={id:'turn',metadata:sent[0].response.metadata,status:'completed'}
    d.event({type:'response.created',response})
    const item={type:'function_call',name:'surface_view',status:'completed',call_id:'change',id:'preview',
      arguments:JSON.stringify({op:'present',base:2,changes:{field:{radius:12}}})}
    d.event({type:'response.output_item.done',response_id:'turn',item})
    d.event({type:'response.done',response:{...response,output:[item]}})
    assert.deepEqual(stages,[])
    assert.deepEqual(visits,[])
    assert.equal(JSON.parse(sent[1].item.output).error,'stale')
    assert.equal(sent[2].response.tool_choice,'none')
    assert.match(sent[2].response.instructions,/No change was applied/)
    d.close()
  }
})
