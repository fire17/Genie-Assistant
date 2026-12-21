// Isolated lab only. No login, network device, persistent disk or access to chats.
const requireOk = (ok, message) => { if (!ok) throw Error(message) }

// The SDK's shell and the Linux worker run in different JS realms.
export async function preflight() {
  if (typeof globalThis.WebAssembly?.Suspending !== 'function' || typeof globalThis.WebAssembly?.promising !== 'function')
    return {supported: false, reason: 'JSPI unavailable in the page'}
  if (typeof Worker !== 'function') return {supported: false, reason: 'No Worker'}
  const worker = new Worker('/worker-check.mjs', {type: 'module'})
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data)
      worker.onerror = () => reject(Error('Worker preflight failed'))
    })
  } finally {
    worker.terminate()
  }
}

// The separate lab server verifies every byte against a pinned digest.
// A Blob lets the browser back the executable with a file. Read only the
// slices requested by the guest, avoiding another 225 MiB copy in tmpfs.
async function mountExecutable(vm) {
  const response = await fetch('/harness')
  requireOk(response.ok, 'Missing provider runtime')
  const binary = await response.blob()
  const checkPath = path => {
    if (path !== '/harness') throw Object.assign(Error('No such file'), {code: 'ENOENT'})
  }
  await vm.mount('/opt/bin', {
    getattr(path) {
      if (path === '/') return {type: 'dir'}
      checkPath(path)
      return {type: 'file', size: binary.size, mode: 0o555, version: 1}
    },
    readdir: () => [{name: 'harness', type: 'file'}],
    open(path) {
      checkPath(path)
      return {async read(start, length) {
        return new Uint8Array(await binary.slice(start, start + length).arrayBuffer())
      }}
    }
  }, {readOnly: true})
}

// Read one correlated reply per request. Preserve bytes beyond each line,
// bound buffering and skip a bounded number of asynchronous notifications.
function protocol(server) {
  const input = server.stdin.getWriter()
  const output = server.stdout.pipeThrough(new TextDecoderStream()).getReader()
  const send = request => input.write(JSON.stringify(request) + '\n')
  let buffer = ''
  async function call(request) {
    await send(request)
    for (let n = 0; n < 48; n++) {
      while (!buffer.includes('\n')) {
        const {value, done} = await output.read()
        if (done) {
          const end = await server.ended
          throw Error('Server closed during ' + request.method + ' (' + end.type + ' ' + (end.signal ?? end.code) + ')')
        }
        buffer += value
        requireOk(buffer.length < 131072, 'Unexpectedly large server reply')
      }
      const newline = buffer.indexOf('\n')
      const reply = JSON.parse(buffer.slice(0, newline))
      buffer = buffer.slice(newline + 1)
      if (reply.id == null && reply.method) continue
      requireOk(reply.id === request.id && reply.result, 'Failed ' + request.method)
      return reply
    }
    throw Error('Too many server events')
  }
  return {send, call, close: () => input.close()}
}

async function checkCodex(vm, rpc) {
  await rpc.send({method: 'initialized', params: {}})
  const auth = await rpc.call({id: 2, method: 'account/read', params: {refreshToken: false}})
  requireOk(auth.result.account === null && auth.result.requiresOpenaiAuth === true, 'Expected a signed-out app server')
  const models = await rpc.call({id: 3, method: 'model/list', params: {limit: 20, includeHidden: false}})
  const choices = models.result.data.filter(model => model.id && model.supportedReasoningEfforts?.length)
  requireOk(choices.length, 'Missing offline model and effort choices')

  // Test the same absolute path interface as a user-selected attachment
  // with a synthetic binary. No file picker or persistent storage is used.
  const fixture = Uint8Array.of(0, 1, 127, 128, 255)
  await vm.mount('/opt/selected', {'sample.bin': fixture}, {readOnly: true})
  const file = await rpc.call({id: 4, method: 'fs/readFile', params: {path: '/opt/selected/sample.bin'}})
  requireOk(file.result.dataBase64 === btoa(String.fromCharCode(...fixture)), 'Attachment mismatch')
  return {signedOut: true, offlineModelsWithEffort: choices.length, attachmentRead: true}
}

async function initialize(vm, provider) {
  const codex = provider === 'codex'
  await mountExecutable(vm)
  const server = await vm.spawn('/opt/bin/harness', codex ? [
    '--listen', 'stdio://', '-c', 'forced_login_method="chatgpt"',
    '-c', 'analytics.enabled=false', '-c', 'check_for_update_on_startup=false',
    '-c', 'web_search="disabled"', '-c', 'sandbox_mode="read-only"'
  ] : ['acp', '--sandbox', '--include-default-customizations=false', '--disable-telemetry', '--log-file', '/dev/null'], {pty: false})
  try {
    await server.stderr.cancel()
    const rpc = protocol(server)
    const clientInfo = {name: 'genie_chat', title: 'Genie Chat', version: '1.0'}
    const request = {id: 1, method: 'initialize', params: {clientInfo}}
    if (!codex) {
      request.jsonrpc = '2.0'
      request.params = {protocolVersion: 1, clientCapabilities: {}, clientInfo: {name: 'Genie Chat', version: '1.0'}}
    }
    const reply = await rpc.call(request)
    let checks
    if (codex) {
      requireOk(typeof reply.result.userAgent === 'string', 'Missing Codex agent')
      checks = await checkCodex(vm, rpc)
    } else {
      const {protocolVersion, agentInfo, agentCapabilities, authMethods} = reply.result
      requireOk(reply.jsonrpc === '2.0' && protocolVersion === 1 && agentInfo?.name === 'Antigravity ACP Server' &&
        agentCapabilities?._meta?.antigravity?.tier === true && authMethods?.some(m => m.id === 'oauth-personal'),
        'Unexpected Antigravity capabilities')
    }
    await rpc.close()
    return checks
  } finally {
    await server.close()
  }
}

export async function probe(provider) {
  const worker = await preflight()
  if (!worker.supported) return worker
  const {createKernel, checkSupport} = await import('/web.mjs')
  const support = await checkSupport()
  requireOk(support.ok, 'Missing Linux features ' + support.problems?.join(', '))
  const memoryMiB = provider === 'antigravity' ? 640 : 160
  const vm = await createKernel({worker: true, distro: new URL('/alpine.erofs', location.href).href,
    memoryMiB, memoryFallbackMiB: [], cpus: 1})
  try {
    const shell = await vm.exec('sh', ['-c', 'uname -m && ls /sys/class/net'])
    requireOk(shell.exitCode === 0 && /^aarch64\s+lo$/.test(shell.stdout.trim()), 'Expected ARM64 with loopback only')
    const checks = provider && await initialize(vm, provider)
    return {supported: true, shell: 'aarch64', network: 'loopback', memoryMiB: vm.memoryMiB,
      initialized: provider ?? null, ...checks}
  } finally {
    await vm.stop()
  }
}
