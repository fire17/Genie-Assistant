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
    // Exercise a synthetic already-linked profile entirely offline.
    if(req.url==='/worker.js')res.write("globalThis.WebSocket=class {constructor(){throw Error('offline fixture')}};\n")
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
    worker.postMessage({id:1, request: JSON.stringify(typeof op==='string'?{op}:op)})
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
    await reopened.evaluate(()=>{
      const db=self.genieStore
      db.exec(`INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
VALUES('15550100101:2@s.whatsapp.net',1,zeroblob(32),zeroblob(32),zeroblob(32),1,zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64));
INSERT INTO conversations(jid,name,ts) VALUES ('7001@lid','7001',4),('15550100001@s.whatsapp.net','',3);
INSERT INTO whatsmeow_lid_map VALUES ('7001','15550100001');
INSERT INTO messages VALUES('7001@lid','m',3,0,'','older','text',NULL),('15550100001@s.whatsapp.net','n',4,0,'','newer','text',NULL);`)
    })
    await page.reload()
    assert.equal((await command(page,'state')).linked,true)
    const [linkedWorker]=page.workers()
    await linkedWorker.evaluate(()=>self.genieStore.exec("INSERT INTO whatsmeow_contacts (our_jid,their_jid,full_name) VALUES ('15550100101:2@s.whatsapp.net','7001@lid','בדיקה 🌷')"))
    const before=await command(page,'list')
    assert.deepEqual(before.chats?.map(row=>row.name),['בדיקה 🌷'])
    assert.equal((await command(page,'browserPushKey')).error,'unavailable')
    // A tap can land before the recipient appears in the visible page.
    // Resolve the current saved name at tap time, without putting it in push data.
    const notify=phase=>command(page,{op:'browserAlert',phase})
    const ticket='ab'.repeat(16),version='cd'.repeat(16)
    assert.deepEqual((await notify('start')).alerts,[])
    await linkedWorker.evaluate(({ticket,version})=>self.genieStore.exec("UPDATE conversations SET unread=1;INSERT INTO chat_alerts VALUES ('15550100001@s.whatsapp.net', $1, $2, 'n');",[ticket,version]),{ticket,version})
    const received=await notify('start')
    assert.equal(received.alerts.length,1)
    assert.equal(received.alerts[0].ticket,ticket)
    assert.equal(received.alerts[0].name,undefined)
    const preview={op:'browserAlertPreview',ticket,version}
    assert.deepEqual(await command(page,preview),{name:before.chats[0].name,group:false,sender:'',text:'newer',kind:'text',time:4000})
    assert.deepEqual(await command(page,{...preview,version:'ef'.repeat(16)}),{})
    assert.deepEqual(await command(page,{...preview,action:'read'}),{})
    const target=await notify(ticket)
    assert.equal(target.jid,'15550100001@s.whatsapp.net')
    assert.equal(target.name,before.chats[0].name)
    await notify('disable')
    assert.deepEqual(await command(page,preview),{})
    assert.equal((await notify(ticket)).jid,undefined)
    assert.deepEqual((await notify('start')).alerts,[])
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
