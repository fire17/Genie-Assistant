// Dedicated module worker. Only this origin's OPFS is involved in pairing
// and sync. No remote SQL bridge, shared memory or cross-origin isolation.
import { t as sqliteInit } from './sqlite3.mjs'
import './wasm_exec.js'

const name = 'genie-wa-v1'
const fail = error => JSON.stringify({error})

// Go's browser runtime has no file system. Provide the two anonymous
// temporary-file families used by native upload and playback streams only.
// They are unlinked immediately by the engine, retained solely by descriptor,
// limited across transfers, and disappear when the worker exits.
function mediaScratch(fs) {
  const blockSize = 64 * 1024
  const maxBlocks = 96 * 1024 * 1024 / blockSize
  let allocated = 0, next = 3
  const handles = new Map(), paths = new Set()
  const error = code => Object.assign(new Error(code), {code})
  const writeStdout = fs.write.bind(fs)
  const resize = (file, size) => {
    const required = Math.ceil(size / blockSize)
    const extra = required - file.blocks.length
    if (!Number.isSafeInteger(size) || size < 0 || allocated + extra > maxBlocks) return false
    while (file.blocks.length < required) file.blocks.push(new Uint8Array(blockSize))
    file.blocks.length = required
    allocated += extra
    if (size < file.size && size % blockSize) file.blocks[required - 1].fill(0, size % blockSize)
    file.size = size
    return true
  }
  const transfer = write => (fd, buf, offset, length, pos, done) => {
    if (write && fd <= 2) return writeStdout(fd, buf, offset, length, pos, done)
    const file = handles.get(fd)
    if (!file) return done(error('EBADF'))
    let cursor = pos ?? file.pos
    if (write && cursor + length > file.size && !resize(file, cursor + length)) return done(error('ENOSPC'))
    let total = 0
    while (total < length && cursor < file.size) {
      const block = file.blocks[Math.floor(cursor / blockSize)]
      const start = cursor % blockSize
      const n = Math.min(length - total, blockSize - start, file.size - cursor)
      if (write) block.set(buf.subarray(offset + total, offset + total + n), start)
      else buf.set(block.subarray(start, start + n), offset + total)
      cursor += n
      total += n
    }
    if (pos === null) file.pos = cursor
    done(null, total)
  }
  Object.assign(fs, {
    open(path, flags, mode, done) {
      if (!/^\/genie-(?:listen|upload)-[0-9]+$/.test(path)) return done(error('EACCES'))
      if (paths.has(path)) return done(error('EEXIST'))
      paths.add(path)
      const fd = next++
      handles.set(fd, {blocks:[], pos:0, size:0})
      done(null,fd)
    },
    unlink(path, done) { done(paths.delete(path) ? null : error('ENOENT')) },
    close(fd, done) {
      const file = handles.get(fd)
      if (!file) return done(error('EBADF'))
      allocated -= file.blocks.length
      handles.delete(fd)
      done(null)
    },
    fstat(fd, done) {
      const file = handles.get(fd)
      if (!file) return done(error('EBADF'))
      done(null, {dev:0, ino:fd, mode:0o100600, nlink:0, uid:0, gid:0, rdev:0, size:file.size,
        blksize:blockSize, blocks:file.blocks.length, atimeMs:0, mtimeMs:0, ctimeMs:0, isDirectory:()=>false})
    },
    ftruncate(fd, size, done) {
      const file = handles.get(fd)
      if (!file) return done(error('EBADF'))
      done(resize(file, size) ? null : error('ENOSPC'))
    },
    read: transfer(false),
    write: transfer(true)
  })
}

export function database(sqlite, pool) {
  let db
  // The upstream companion uses numbered $1 parameters. SQLite's native ?1
  // syntax preserves their positions even when SQL references $2 first.
  const sql = text => text.replace(/\$([1-9][0-9]*)/g, '?$1')
  const bind = args => args?.map(v => v?.i64 !== undefined ? BigInt(v.i64) : v)
  return {
    open() {
      if (db) throw new Error('Already open')
      db = new pool.OpfsSAHPoolDb('/chat.db')
      try {
        db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY;')
      } catch (e) {
        this.close()
        throw e
      }
    },
    close() {
      db?.close()
      db = null
    },
    wipe() {
      if (db) return false
      try {
        // This pool is exclusive to one account, including rollback journals.
        for (const path of pool.getFileNames()) pool.unlink(path)
        return pool.getFileCount() === 0
      } catch { return false }
    },
    exec(text, args) {
      db.exec({sql: sql(text), bind: bind(args)})
      return {changes: db.changes(), id: String(sqlite.capi.sqlite3_last_insert_rowid(db.pointer))}
    },
    query(text, args) {
      const handle = db.prepare(sql(text))
      try {
        if (args.length !== handle.parameterCount) throw new Error('Argument count')
        if (args.length) handle.bind(bind(args))
        return {handle, columns: handle.getColumnNames()}
      } catch (e) {
        handle.finalize()
        throw e
      }
    },
    next(handle) {
      if (!handle.step()) return null
      return handle.get([]).map(v => typeof v === 'bigint' ? {i64: String(v)} : v)
    },
    finalize(handle) { handle.finalize() }
  }
}

export { name, sqliteInit }
export const wakeGate = 'genie-wa-waking-v1'

async function loadEngine(go) {
  const resp = await fetch(new URL('./engine.wasm.gz', import.meta.url))
  if (!resp.ok || !resp.body) throw new Error('Bundle unavailable')
  // Some servers mark .gz as Content-Encoding and fetch already decoded it.
  const body = resp.headers.get('Content-Encoding') === 'gzip'
    ? resp.body : resp.body.pipeThrough(new DecompressionStream('gzip'))
  return WebAssembly.instantiateStreaming(
    new Response(body, {headers: {'Content-Type': 'application/wasm'}}), go.importObject)
}

let boot, fatal
function start() {
  if (!self.isSecureContext || !navigator.storage?.getDirectory || !navigator.locks ||
      !self.FileSystemFileHandle?.prototype.createSyncAccessHandle || !self.DecompressionStream ||
      !self.WebAssembly?.instantiateStreaming || !self.WebSocket) return 'unsupported'

  return new Promise(resolve => {
    // Wait for a short background sync to finish when the user opens a
    // push. Other tabs still get the ordinary "busy" result immediately.
    navigator.locks.request(wakeGate, {mode:'shared'}, () =>
      navigator.locks.request(name, {ifAvailable:true}, async lock => {
      if (!lock) return resolve('busy')
      // Disable the optional SharedArrayBuffer-based VFS, including its proxy.
      self.sqlite3ApiConfig = {disable:{vfs:{opfs:true, 'opfs-vfs':true, 'opfs-wl':true}}}
      const sqlite = await sqliteInit()
      let pool
      try {
        pool = await sqlite.installOpfsSAHPoolVfs({name, directory:'/'+name, initialCapacity:6})
        self.genieStore = database(sqlite, pool)
      } catch { return resolve('storage') }
      try {
        mediaScratch(self.fs)
        const go = new Go()
        const {instance} = await loadEngine(go)
        self.genieReady = () => resolve(null)
        await go.run(instance)
      } finally {
        fatal = 'unavailable'
        resolve(fatal)
        self.postMessage({error:fatal})
        self.genieStore.close()
        pool.pauseVfs()
      }
    })).catch(() => resolve('unavailable'))
  })
}

if (typeof DedicatedWorkerGlobalScope !== 'undefined') self.onmessage = async ({data}) => {
  const {id, request} = data ?? {}
  if (!Number.isSafeInteger(id)) return
  const reply = response => self.postMessage({id, response})
  if (typeof request !== 'string' || request.length > 100000) return reply(fail('request'))
  try {
    const error = await (boot ??= start())
    if (error || fatal) return reply(fail(error || fatal))
    self.genieRequest(request, reply)
  } catch { reply(fail('unavailable')) }
}
