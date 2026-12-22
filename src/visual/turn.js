// One foreground session, one writer, no implicit provider or background delegation.
// next() continues the same model's tool turn. The adapter owns input, audio and
// provider handles. Only this driver can bind model calls to the current view.
function visualTurns(session, signal) {
  let running = false
  return async function run(next) {
    if (running) return {error:'busy'}
    running = true
    let timer, stop
    const controller = new AbortController()
    const interrupted = new Promise(resolve => {
      stop = () => {controller.abort(); resolve(null)}
      timer = setTimeout(stop,15000)
      signal.addEventListener('abort',stop,{once:true})
    })
    try {
      let result = session.call('{"op":"catalog"}')
      if (result.error) return result
      let revision = result.revision
      for (let step=0;step<12;step++) {
        if (signal.aborted) return {error:'expired'}
        const command = await Promise.race([next(result,controller.signal),interrupted])
        if (signal.aborted || controller.signal.aborted) return {error:'expired'}
        const state = session.call('{"op":"catalog"}')
        if (state.error) return state
        if (state.revision !== revision) return {error:'stale',revision:state.revision}
        if (command===null) return {revision,done:true}
        result = session.call(command)
        if (result.error==='expired'||result.error==='stale') return result
        revision = result.revision
      }
      return {error:'step-limit',revision}
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      controller.abort()
      running = false
    }
  }
}
