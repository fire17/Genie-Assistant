// A real WebKit service worker with every app client closed. Synthetic
// subscription, profile and push only. Block the network before either
// instance of the shipped Go client can dial any provider.
const assert = require('node:assert/strict')
const {createServer} = require('node:http')
const {once} = require('node:events')
const {tmpdir} = require('node:os')
const {mkdtempSync, rmSync, readFileSync} = require('node:fs')
const {join} = require('node:path')
const {chromium, webkit} = require('playwright-core')

const apple = process.env.GENIE_TEST_WEBKIT === '1'
const docs = join(__dirname, '../docs')
const workerURL = '/iphone/wa-push-sw.js'
const offline = `
let fixtureDials = 0, fixtureStalled = false, fixtureClose = 0
self.WebSocket = class extends EventTarget {
  constructor() {
    super()
    fixtureDials++
    if (!fixtureStalled) throw Error('Offline test')
    setTimeout(() => this.dispatchEvent(new Event('open')), 1)
  }
  send() {} // Connection opened but the network stops responding.
  close(code) {
    if (code !== 1000) throw Error('Bad browser close')
    fixtureClose++
  }
}
`
// Only the loopback server has this test entry point. event.waitUntil
// keeps the fixture alive while the initiating window is being closed.
const fixture = offline + readFileSync(join(docs, workerURL), 'utf8')
  .replaceAll('self.registration.', 'fixtureRegistration.') + `
const fixtureFetch = self.fetch
let fixtureDownloads = 0
self.fetch = (input, init) => {
  if (/\\.wasm(?:\\.gz)?$/.test(String(input))) fixtureDownloads++
  return fixtureFetch.call(self, input, init)
}
const fixtureSub = {options:{applicationServerKey:new Uint8Array(65).fill(1)}}
const fixtureCards = []
const fixtureRegistration = {
  scope:self.registration.scope,
  pushManager:{getSubscription:async()=>fixtureSub},
  async showNotification(title, options) { fixtureCards.push({title, options}) }
}
self.addEventListener('message', e => {
  e.waitUntil((async () => {
    const {account, mode} = e.data
    const response = {}
    try {
      if (account) {
        await genieWaReceipt(mode === 'private' ? 'hide' : 'allow')
        await genieWaReceipt('arm')
        await genieWaReceipt('bind', {key:await genieWaProvider(fixtureSub),
          locale:'en', account:await genieWaAccount(account)})
      }
      e.ports[0].postMessage('ready')
      for (let n = 0; n < 100; n++) {
        response.windows = (await self.clients.matchAll({type:'window',includeUncontrolled:true})).length
        if (!response.windows || mode === 'busy') break
        await new Promise(resolve => setTimeout(resolve, 30))
      }
      fixtureStalled = mode === 'timeout'
      fixtureDownloads = 0
      response.cold = !engineModule && !pool && !sqlite
      const start = fixtureDials
      const started = Date.now()
      await display({isTrusted:true,data:mode === 'timeout' ? {json:()=>({notification:{title:'WhatsApp',body:'New message'}})} : null})
      response.elapsed = Date.now() - started
      response.compiled = !!(sqlite || engineModule)
      response.closed = fixtureClose
      response.released = !self.genieStore && !self.genieWake
      response.dials = fixtureDials - start
      response.downloads = fixtureDownloads
      response.cards = fixtureCards.splice(0)
      response.wake = await genieWaReceipt('wake')
      response.lastAlert = await genieWaReceipt('lastAlert')
    } catch (err) {
      response.error = String(err)
      e.ports[0].postMessage(response.error)
    }
    await fetch('/result', {method:'POST', body:JSON.stringify(response)})
  })())
})
`

const server = createServer(async (req, res) => {
  if (req.url === '/result' && req.method === 'POST') {
    let result = ''
    for await (const data of req) result += data
    res.end('ok')
    server.emit('result', JSON.parse(result))
    return
  }
  if (req.url === '/control') {
    res.writeHead(200, {'Content-Type':'text/html'})
    return res.end('<!doctype html><link rel="icon" href="data:,"><title>Cold wake QA</title>')
  }
  if (req.url !== workerURL && !/^\/iphone\/wa\/(worker\.js|wasm_exec\.js|sqlite3\.mjs|sqlite3\.wasm|engine\.wasm\.gz)$/.test(req.url)) {
    return res.writeHead(404).end()
  }
  res.writeHead(200, {
    'Cache-Control':'no-store',
    'Content-Type':req.url.endsWith('js') ? 'text/javascript' :
      req.url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream',
    'Content-Security-Policy':"connect-src 'self'"
  })
  if (req.url === workerURL) return res.end(fixture)
  if (req.url === '/iphone/wa/worker.js') res.write(offline)
  res.end(readFileSync(join(docs, req.url)))
})

async function state(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const worker = window.owner = new Worker('/iphone/wa/worker.js', {type:'module'})
    const timer = setTimeout(() => reject(Error('Foreground engine timed out')), 15000)
    worker.onerror = () => reject(Error('Foreground engine failed'))
    worker.onmessage = ({data}) => {
      clearTimeout(timer)
      resolve(JSON.parse(data.response))
    }
    worker.postMessage({id:1, request:'{"op":"state"}'})
  }))
}

// Never send a real push. The test tab only starts an event on the
// installed worker. The result returns via loopback after all tabs close.
async function wake(page, mode, account, {reboot, downloads = 0} = {}) {
  const result = once(server, 'result', {signal:AbortSignal.timeout(20000)})
  const ack = await page.evaluate(async ({url, account, mode}) => {
    const reg = mode === 'busy'
      ? await navigator.serviceWorker.register(url, {type:'module', scope:'/iphone/wa-alerts/'})
      : await navigator.serviceWorker.getRegistration('/iphone/wa-alerts/')
    if (!reg) throw Error('Stored registration missing')
    const sw = reg.installing || reg.waiting || reg.active
    return new Promise((resolve, reject) => {
      const ports = new MessageChannel()
      const timer = setTimeout(() => reject(Error('Cold wake timed out')), 10000)
      ports.port1.onmessage = e => {clearTimeout(timer); ports.port1.close(); resolve(e.data)}
      function check() {
        if (sw.state === 'redundant') return reject(Error('Push worker install failed'))
        if (sw.state === 'activated') sw.postMessage({account, mode}, [ports.port2])
      }
      sw.onstatechange = check
      check()
    })
  }, {url:workerURL, account, mode})
  assert.equal(ack, 'ready')
  if (mode !== 'busy') await page.close()
  const [reply] = await result
  assert.equal(reply.error, undefined)
  if (mode !== 'busy') assert.equal(reply.windows, 0)
  if (reboot) assert.equal(reply.cold, true, 'Start without loaded modules')
  if (mode === 'busy' && apple) assert.equal(reply.compiled, false, 'Do not load the engine when the database is already in use')
  assert.equal(reply.downloads, downloads, 'Fetch public modules only after eviction')
  assert.equal(reply.cards.length, 1)
  const [{title, options}] = reply.cards
  assert.equal(title, 'Genie')
  assert.equal(options.body, 'New WhatsApp message')
  assert.equal(options.data, undefined)
  assert.equal(reply.lastAlert, mode === 'private' ? 'private' : 'unavailable')
  assert.equal(reply.wake, mode === 'private' ? null : apple ? mode : 'unsupported')
  if (mode === 'timeout' && apple) {
    assert.equal(reply.closed, 1)
    assert.equal(reply.dials, 1)
    assert.equal(reply.released, true)
    assert(reply.elapsed < 7500)
  } else if (mode === 'offline' && apple) {
    assert(reply.dials > 0, 'WebKit must try the on-device WhatsApp connection (' + reply.wake + ')')
  } else assert.equal(reply.dials, 0)
}

async function run() {
  const profile = mkdtempSync(join(tmpdir(), 'genie-cold-'))
  const launch = () => (apple ? webkit : chromium).launchPersistentContext(profile, {
    ...(!apple && {channel:'chrome'}), isMobile:true, hasTouch:true, locale:'en-US'
  })
  let context
  const origin = 'http://127.0.0.1:' + server.address().port
  const open = async () => {
    const page = await context.newPage()
    await page.goto(origin + '/control')
    return page
  }
  try {
    context = await launch()
    const page = await open()
    assert.equal((await state(page)).phase, 'idle')
    // Nonfunctional synthetic credentials and a pre-existing unread alert
    // which must never be mistaken for the newly arriving push.
    await page.workers()[0].evaluate(() => self.genieStore.exec(`
      INSERT INTO whatsmeow_device(jid,registration_id,noise_key,identity_key,signed_pre_key,
        signed_pre_key_id,signed_pre_key_sig,adv_key,adv_details,adv_account_sig,adv_account_sig_key,adv_device_sig)
        VALUES('15550100101:2@s.whatsapp.net',1,zeroblob(32),zeroblob(32),zeroblob(32),1,
        zeroblob(64),zeroblob(32),zeroblob(32),zeroblob(64),zeroblob(32),zeroblob(64));
      INSERT INTO conversations(jid,name,ts,unread) VALUES ('15550100001@s.whatsapp.net','Old contact',unixepoch(),1);
      INSERT INTO messages VALUES('15550100001@s.whatsapp.net','m',unixepoch(),0,'','Old body','text',NULL);
      INSERT INTO chat_alerts VALUES('15550100001@s.whatsapp.net',lower(hex(randomblob(16))),
        lower(hex(randomblob(16))),'m');
    `))
    await page.reload()
    const {linked, account} = await state(page)
    assert.equal(linked, true)
    assert.match(account, /^[a-f0-9]{64}$/)
    // Install the exact public bytes using the root shell's WebKit
    // IndexedDB fallback. The push worker must not re-download them.
    await page.evaluate(async () => {
      const open = indexedDB.open('genie-root-offline-shell', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('files')
      const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      try {
        for (const path of ['iphone/wa/sqlite3.wasm', 'iphone/wa/engine.wasm.gz']) {
          const url = location.origin + '/' + path
          const bytes = await (await fetch(url)).arrayBuffer()
          const hash = await crypto.subtle.digest('SHA-256', bytes)
          const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
          const tx = db.transaction('files', 'readwrite')
          tx.objectStore('files').put({bytes}, ['modules-genie-root-' + path + ':' + digest, url])
          await new Promise((resolve, reject) => {
            tx.oncomplete = resolve
            tx.onabort = () => reject(tx.error)
          })
        }
      } finally { db.close() }
    })
    // /control is outside the inbox and holds the real foreground lock.
    await wake(page, 'busy', account)
    let current = page
    const rounds = apple ? ['cached', 'evicted', 'recovered', 'damaged'] : ['cached', 'warm']
    for (const round of rounds) {
      const body = round === 'cached' ? 'Old body' : 'Edited while open'
      // Preserve the registration, consent, binding and SQLite profile through
      // a full WebKit restart. On the second restart only public assets are gone.
      const evict = round === 'evicted'
      if (evict) await current.evaluate(() => new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase('genie-root-offline-shell')
        req.onsuccess = () => resolve()
        req.onerror = req.onblocked = () => reject(Error('Public cache eviction failed'))
      }))
      if (round === 'damaged') await current.evaluate(async () => {
        const url = location.origin + '/iphone/wa/sqlite3.wasm'
        const bytes = await (await fetch(url)).arrayBuffer()
        const hash = await crypto.subtle.digest('SHA-256', bytes)
        const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
        const name = 'modules-genie-root-iphone/wa/sqlite3.wasm:' + digest
        const cache = await caches.open(name)
        await cache.put(url, new Response('damaged'))
        const request = indexedDB.open('genie-root-offline-shell', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('files')
        const db = await new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        const tx = db.transaction('files', 'readwrite')
        tx.objectStore('files').put({bytes:new ArrayBuffer(4)}, [name, url])
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve
          tx.onabort = () => reject(tx.error)
        })
        db.close()
      })
      if (apple) {
        await context.close()
        context = await launch()
        current = await open()
      }
      await wake(current, 'offline', undefined, {reboot:apple, downloads:evict ? 2 : round === 'damaged' ? 1 : 0})
      current = await open()
      const reopened = await state(current)
      assert.equal(reopened.account, account)
      const row = await current.workers()[0].evaluate(() => {
        const db = self.genieStore
        const {handle} = db.query('SELECT m.body,c.unread FROM messages m JOIN conversations c USING(jid) JOIN chat_alerts a USING(jid,id)', [])
        const saved = db.next(handle)
        db.finalize(handle)
        if (saved?.[0] === 'Old body') db.exec("UPDATE messages SET body='Edited while open'")
        return saved
      })
      assert.deepEqual(row, [body, 1])
    }
    // The local installation is still linked. A stale account binding
    // and an explicitly private setting both prevent network access.
    if (apple) {
      await wake(current, 'timeout')
      current = await open()
      assert.equal((await state(current)).account, account)
    }
    await wake(current, 'unlinked', 'a'.repeat(64))
    await wake(await open(), 'private', account)
    console.log(apple ? 'WebKit with restart and cache eviction' : 'Chrome', 'closed-window wake, offline privacy, account, lock and database handoff passed')
  } finally {
    await context?.close()
    rmSync(profile, {recursive:true, force:true})
  }
}

;(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try { await run() } finally { server.close(); server.closeAllConnections() }
})().catch(error => { console.error(error); process.exitCode = 1 })
