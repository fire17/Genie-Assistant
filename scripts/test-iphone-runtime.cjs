// Offline browser Linux smoke test. See src/iphone/runtime-lab/README.md.
const {createServer} = require('node:http')
const {createHash} = require('node:crypto')
const {createReadStream, statSync} = require('node:fs')
const {join} = require('node:path')
const {chromium, webkit} = require('playwright-core')
const [dist, distro, provider, serverPath] = process.argv.slice(2)
const checkOnly = dist === '--check' && process.argv.length === 3
const routes = new Map(['probe.mjs', 'worker-check.mjs'].map(name => [
  '/' + name, join(__dirname, '../src/iphone/runtime-lab', name)
]))

// Serve only known assets, including the SDK's worker imports. No filesystem root.
async function pin(name, file, digest) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  if (hash.digest('hex') !== digest) throw Error('Unexpected SHA256 for ' + name)
  routes.set('/' + name, file)
}

async function pinInputs() {
  const providers = {
    codex: '36ad23715f073b10e8f94a232cf2f87209ed561e8900e9107b2887026961ff12',
    antigravity: 'a5bafbcdf5752594200a98f71f9c68eadcd9a9b7b925ab57d620898f95a8765f'
  }
  if (!dist || !distro || (provider && (!Object.hasOwn(providers, provider) || !serverPath)))
    throw Error('Expected SDK dist directory, alpine.erofs and optional [codex|antigravity binary]')
  for (const [name, digest] of Object.entries({
    'unkernel.wasm': 'afc466ff6a95373c20806ca3f78def37481f80556c396cddfec0cf6cd9e80fae',
    'web.mjs': 'aa68156463de6b3194b1372832d2265bd064e8767d5bd80c14e2a57e953d47c7',
    '_chunks/core.mjs': '5d9a5b391998d89c77cd65808dc8c90e96b67d45bfd657e7bd1e6bccbc11a8dc',
    '_chunks/client.mjs': 'c9cc231ed46a169b6a5dadf040dd5e19ecde25152bb0b09ad1ead1425c44075b'
  })) await pin(name, join(dist, name), digest)
  await pin('alpine.erofs', distro, '2826402c876e22d1ac0fa07d9324eb66273234aaaf8e81b8b8521db517e3c395')
  if (provider) await pin('harness', serverPath, providers[provider])
}

async function test() {
  if (!checkOnly) await pinInputs()
  const server = createServer((req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'")
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/') return res.writeHead(200, {'Content-Type': 'text/html'}).end('<!doctype html><title>Runtime probe</title>')
    const url = req.url.split('?')[0], file = routes.get(url)
    if (!file) return res.writeHead(404).end()
    res.setHeader('Content-Type', url.endsWith('.mjs') ? 'text/javascript' : url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
    const size = statSync(file).size
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
    const start = range ? Number(range[1]) : 0
    const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (start > end) return res.writeHead(416).end()
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Content-Length', end - start + 1)
    if (range) res.writeHead(206, {'Content-Range': `bytes ${start}-${end}/${size}`})
    if (req.method === 'HEAD') return res.end()
    const stream = createReadStream(file, {start, end})
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  })
  await new Promise((resolve, reject) => server.on('error', reject).listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  let browser, timer
  try {
    const isWebKit = process.env.GENIE_TEST_WEBKIT === '1'
    browser = isWebKit ? await webkit.launch() : await chromium.launch({channel: 'chrome'})
    const page = await browser.newPage({serviceWorkers: 'block'})
    await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort())
    await page.routeWebSocket('**/*', ws => ws.close())
    await page.goto(origin)
    const result = await Promise.race([
      page.evaluate(async ({runtime, checkOnly}) => {
        const lab = await import('/probe.mjs')
        return checkOnly ? lab.preflight() : lab.probe(runtime)
      }, {runtime: provider, checkOnly}),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Probe timeout')), checkOnly ? 10000 : 120000) })
    ])
    console.log(browser.browserType().name(), browser.version(), result)
    if (!result.supported) process.exitCode = 77
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
    await browser?.close()
  }
}
test().catch(error => {console.error(error); process.exitCode = 1})
