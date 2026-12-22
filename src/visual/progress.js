// Adapters supply a fast proposal and optionally spend more computation after
// the first frame. Only the local host grades each complete proposal. A score
// from a model, packet, or remote peer never grants authority to replace a view.
function progressiveViews(session, signal, review) {
  let active = null, disposed = false
  function stop() {
    const previous = active
    active = null
    previous?.abort()
  }
  signal.addEventListener('abort',stop,{once:true})
  function run(first, improve, {budget=1800, attempts=2}={}) {
    stop()
    const controller = new AbortController()
    const initial = session.call('{"op":"catalog"}')
    if (disposed || initial.error || signal.aborted) return Promise.resolve({error:'expired'})
    active = controller
    let revision = initial.revision, rank = -Infinity, committed = 0
    let best, timer, frame
    const result = reason=>({revision,committed,reason})
    const invoke = (op,args={})=>session.call(JSON.stringify({op,base:revision,...args}))
    const current = ()=>{
      if(disposed || signal.aborted || active!==controller || controller.signal.aborted || document.hidden)return false
      const state=invoke('catalog')
      return !state.error && state.revision===revision
    }
    const limit = Number.isInteger(attempts)?Math.max(0,Math.min(attempts,3)):0
    const abort = new Promise(resolve=>{
      controller.signal.addEventListener('abort',()=>resolve(result('stopped')),{once:true})
    })
    // Keep a frame available for the accepted view before more generation.
    function painted() {
      return new Promise(resolve=>{
        frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(resolve)})
      })
    }
    async function generate() {
      for(let i=0;i<=limit;i++) {
        if(!current())return result('superseded')
        const generate=i===0?first:improve
        if(!generate)return result('complete')
        const packet=await generate({revision,signal:controller.signal,previous:best,pass:i})
        if(!current())return result('superseded')
        if(typeof packet!=='string'||packet.length>8192)return result('invalid')
        if(packet===best)return result('unchanged')
        const prepared=invoke('prepare',{changes:JSON.parse(packet)})
        if(!prepared.candidate)return result(prepared.error)
        const grade=await review(JSON.parse(packet),controller.signal)
        if(!current())return result('superseded')
        if(!grade?.ready || !Number.isFinite(grade.score) || grade.score<=rank)return result('kept')
        const applied=invoke('apply',{candidate:prepared.candidate})
        if(!applied.applied)return result(applied.error)
        revision=applied.revision
        committed++
        rank=grade.score
        best=packet
        if(!grade.needsMore || !improve || i===limit)return result('complete')
        await painted()
      }
    }
    timer=setTimeout(()=>controller.abort(),Number.isFinite(budget)?Math.max(1,Math.min(budget,5000)):1800)
    return Promise.race([generate(),abort]).catch(()=>result('invalid')).finally(()=>{
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      if(active===controller)active=null
      controller.abort()
    })
  }
  return {run,stop,dispose(){disposed=true;signal.removeEventListener('abort',stop);stop()}}
}
