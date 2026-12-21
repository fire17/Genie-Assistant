// Run after build.sh. Uses fresh persistent profiles for OPFS, never opens a
// WhatsApp connection, and serves only the local companion bundle.
const assert = require('node:assert/strict')
const {once} = require('node:events')
const {createServer} = require('node:http')
const {createReadStream} = require('node:fs')
const {join} = require('node:path')
const pw = require('playwright-core')

const root = join(__dirname, '../../../docs/iphone/wa')
const server = createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    res.end('<!doctype html><link rel="icon" href="data:,"><title>Local worker QA</title>')
  } else if (/^\/(worker\.js|wasm_exec\.js|sqlite3\.mjs|sqlite3\.wasm|engine\.wasm\.gz)$/.test(req.url)) {
    res.setHeader('Content-Type', req.url.endsWith('js') ? 'text/javascript' :
      req.url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
    createReadStream(join(root, req.url)).on('error', () => res.destroy()).pipe(res)
  } else { res.writeHead(404).end() }
})

async function command(page, op, slot = 'active') {
  return page.evaluate(({op, slot}) => new Promise((resolve, reject) => {
    const worker = window[slot] ??= new Worker('worker.js', {type:'module'})
    const timeout = setTimeout(() => reject(new Error('Worker timed out')), 20000)
    worker.onerror = () => reject(new Error('Worker failed'))
    worker.onmessage = ({data}) => {
      clearTimeout(timeout)
      resolve(JSON.parse(data.response))
    }
    worker.postMessage({id:1, request: JSON.stringify({op})})
  }), {op, slot})
}

async function run(kind) {
  const options = kind === 'chromium' && process.env.CHROME_CHANNEL ? {channel: process.env.CHROME_CHANNEL} : {}
  const context = await pw[kind].launchPersistentContext('', options)
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    const page = await context.newPage()
    const external = []
    await context.route('**/*', r => {
      if (new URL(r.request().url()).origin === origin) return r.continue()
      external.push('external request')
      return r.abort()
    })
    await page.goto(origin)
    assert.equal((await command(page, 'state')).phase, 'idle')
    assert.equal((await command(page, 'qrImage')).error, 'qrImage')
    assert.equal((await command(page, 'send')).error, 'send')
    assert.equal((await command(page, 'dial')).error, 'unsupported')
    const [worker] = page.workers()
    assert.equal((await command(page, 'state', 'other')).error, 'busy')
    const scratch = await worker.evaluate(async () => {
      const invoke = (op,...args) => new Promise((resolve,reject) =>
        self.fs[op](...args, (err,data) => err ? reject(err.code) : resolve(data)))
      const path = '/genie-listen-123'
      const fd = await invoke('open',path,0,0)
      await invoke('unlink',path)
      const bytes = new Uint8Array([7,8,9,10])
      await invoke('write',fd,bytes,0,bytes.length,65534)
      await invoke('ftruncate',fd,65537)
      await invoke('ftruncate',fd,65538)
      const read = new Uint8Array(5)
      await invoke('read',fd,read,0,5,65533)
      const oversized = await invoke('ftruncate',fd,1024**3).catch(code => code)
      await invoke('close',fd)
      const closed = await invoke('fstat',fd).catch(code => code)
      const denied = await invoke('open','/chat.db',0,0).catch(code => code)
      return [[...read], oversized, closed, denied]
    })
    assert.deepEqual(scratch, [[0,7,8,9,0], 'ENOSPC', 'EBADF','EACCES'])
    // Playwright inspects the worker here. No debug operation or backdoor
    // is shipped in the worker's public request protocol.
    await worker.evaluate(() => {
      const store = self.genieStore
      store.exec('CREATE TABLE profile_test (v INTEGER PRIMARY KEY, label TEXT, data BLOB)')
      store.exec('INSERT INTO profile_test VALUES ($2, $1, $3)', ['hello', {i64:'9007199254740997'}, new Uint8Array([1,2,3])])
      store.exec('BEGIN')
      store.exec('DELETE FROM profile_test')
      store.exec('ROLLBACK')
    })
    await page.reload()
    assert.equal((await command(page, 'state')).phase, 'idle')
    const [reopened] = page.workers()
    const persisted = await reopened.evaluate(() => {
      const store = self.genieStore
      const {handle} = store.query('SELECT v,label,data FROM profile_test', [])
      const [v,label,data] = store.next(handle)
      store.finalize(handle)
      return [v.i64,label,[...data]]
    })
    assert.deepEqual(persisted, ['9007199254740997','hello',[1,2,3]])
    assert.equal((await command(page, 'cancel')).phase, 'idle')
    assert.equal((await command(page, 'logout')).phase, 'idle')
    assert.equal((await command(page, 'state')).phase, 'idle')
    const cleared = await reopened.evaluate(() => {
      const store = self.genieStore
      const {handle} = store.query("SELECT name FROM sqlite_schema WHERE name='profile_test'", [])
      const row = store.next(handle)
      store.finalize(handle)
      return !row
    })
    assert.equal(cleared, true)
    assert.deepEqual(external, [])
    console.log(kind, 'worker startup, isolation, rollback, restart and logout passed')
  } finally { await context.close() }
}

;(async () => {
  server.listen(0,'127.0.0.1')
  await once(server, 'listening')
  const browsers = process.argv.slice(2)
  try {
    for (const kind of browsers.length ? browsers : ['chromium','webkit']) await run(kind)
  } finally { server.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
