// Isolated lab only. No login, network device, persistent disk or access to chats.
const requireOk = (ok, message) => { if (!ok) throw Error(message) }

async function initialize(vm, provider) {
  const codex = provider === 'codex'
  // Keep the provider executable byte-for-byte identical. Stream to guest storage
  // so that loading a large ARM64 executable does not require a second full copy.
  const response = await fetch('/harness')
  requireOk(response.ok, 'Missing provider runtime')
  const copy = await vm.spawn('sh', ['-c', 'cat > /tmp/harness && chmod 700 /tmp/harness'], {pty: false})
  await Promise.all([copy.stdout.cancel(), copy.stderr.cancel(), response.body.pipeTo(copy.stdin)])
  requireOk((await copy.ended).code === 0, 'Guest copy failed')
  const server = await vm.spawn('/tmp/harness', codex ? [
    '--listen', 'stdio://', '-c', 'forced_login_method="chatgpt"',
    '-c', 'analytics.enabled=false', '-c', 'check_for_update_on_startup=false',
    '-c', 'web_search="disabled"', '-c', 'sandbox_mode="read-only"'
  ] : ['acp', '--sandbox', '--include-default-customizations=false', '--disable-telemetry', '--log-file', '/dev/null'], {pty: false})
  try {
    await server.stderr.cancel()
    const input = server.stdin.getWriter()
    const output = server.stdout.pipeThrough(new TextDecoderStream()).getReader()
    const clientInfo = {name: 'genie_chat', title: 'Genie Chat', version: '1.0'}
    const request = {id: 1, method: 'initialize', params: {clientInfo}}
    if (!codex) {
      request.jsonrpc = '2.0'
      request.params = {protocolVersion: 1, clientCapabilities: {}, clientInfo: {name: 'Genie Chat', version: '1.0'}}
    }
    await input.write(JSON.stringify(request) + '\n')
    let buffer = ''
    while (!buffer.includes('\n')) {
      const {value, done} = await output.read()
      if (done) {
        const end = await server.ended
        throw Error('Server closed before initialize: ' + end.type + ' ' + (end.signal ?? end.code))
      }
      buffer += value
      requireOk(buffer.length < 65536, 'Unexpectedly large server reply')
    }
    const reply = JSON.parse(buffer.split('\n', 1)[0])
    requireOk(reply.id === 1 && reply.result, 'Server did not initialize')
    if (codex) {
      requireOk(typeof reply.result.userAgent === 'string', 'Missing Codex agent')
      await input.write('{"method":"initialized","params":{}}\n')
    } else {
      const {protocolVersion, agentInfo, agentCapabilities, authMethods} = reply.result
      requireOk(reply.jsonrpc === '2.0' && protocolVersion === 1 && agentInfo?.name === 'Antigravity ACP Server' &&
        agentCapabilities?._meta?.antigravity?.tier === true && authMethods?.some(m => m.id === 'oauth-personal'),
        'Unexpected Antigravity capabilities')
    }
    await input.close()
  } finally {
    await server.close()
  }
}

export async function probe(provider) {
  if (typeof globalThis.WebAssembly?.Suspending !== 'function' || typeof globalThis.WebAssembly?.promising !== 'function')
    return {supported: false, reason: 'JSPI'}
  const {createKernel, checkSupport} = await import('/web.mjs')
  const support = await checkSupport()
  requireOk(support.ok, 'Missing Linux features: ' + support.problems?.join(', '))
  // The guest's tmpfs can hold at most half its RAM. Antigravity is over 300 MiB.
  const memoryMiB = provider === 'antigravity' ? 640 : provider ? 512 : 160
  const vm = await createKernel({worker: true, distro: new URL('/alpine.erofs', location.href).href,
    memoryMiB, memoryFallbackMiB: [], cpus: 1})
  try {
    const shell = await vm.exec('sh', ['-c', 'uname -m && ls /sys/class/net'])
    requireOk(shell.exitCode === 0 && /^aarch64\s+lo$/.test(shell.stdout.trim()), 'Expected ARM64 with loopback only')
    if (provider) await initialize(vm, provider)
    return {supported: true, shell: 'aarch64', network: 'loopback', memoryMiB: vm.memoryMiB, initialized: provider ?? null}
  } finally {
    await vm.stop()
  }
}
