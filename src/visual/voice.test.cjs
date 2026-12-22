// Offline synthetic transport. Advance the clock without opening a microphone.
const assert=require('node:assert/strict')
const {test}=require('node:test')
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'voice.js'),'utf8')
const factory=new Function('performance','setTimeout','clearTimeout','crypto',source+'\nreturn visualVoiceTurns')

function fixture(){
  let time=0,serial=0,finished=0,allowed=true
  const timers=new Map(),wire=[],edits=[],failures=[],notices=[]
  const make=factory({now:()=>time},(run,ms)=>{
    timers.set(++serial,{run,at:time+ms})
    return serial
  },id=>timers.delete(id),require('node:crypto').webcrypto)
  const driver=make({allowed:()=>allowed,finish:()=>finished++,failure:e=>failures.push(e),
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
