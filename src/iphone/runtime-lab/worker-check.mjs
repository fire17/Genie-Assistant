// A worker must be able to suspend from inside WebAssembly and resume.
// This check takes no provider files and does not allocate guest RAM.
async function check() {
  const wasm = globalThis.WebAssembly
  if (typeof wasm?.Suspending !== 'function' || typeof wasm?.promising !== 'function')
    return {supported: false, reason: 'JSPI unavailable in the worker'}

  // (module (import "a" "b" (func (result i32)))
  //         (func (export "run") (result i32) call 0))
  const fixture = new Uint8Array([
    0,97,115,109,1,0,0,0, 1,5,1,96,0,1,127, 2,7,1,1,97,1,98,0,0,
    3,2,1,0, 7,7,1,3,114,117,110,0,1, 10,6,1,4,0,16,0,11
  ])
  const wait = new wasm.Suspending(() => new Promise(resolve => setTimeout(resolve, 1, 17)))
  const {instance} = await wasm.instantiate(fixture, {a: {b: wait}})
  const value = await wasm.promising(instance.exports.run)()
  if (value !== 17) throw Error('Unexpected result after resuming Wasm')
  return {supported: true, workerJSPI: true}
}

check().then(result => self.postMessage(result), () => self.postMessage({error: 'Worker JSPI call failed'}))
