package io.akeyo.genie.qa

import android.app.Application
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.net.ConnectivityManager
import android.net.Network
import computer.iroh.Connection
import computer.iroh.Endpoint
import computer.iroh.EndpointAddr
import computer.iroh.EndpointId
import computer.iroh.EndpointOptions
import computer.iroh.Incoming
import computer.iroh.RecvStream
import computer.iroh.SecretKey
import computer.iroh.SendStream
import computer.iroh.presetN0
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Semaphore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.function.Consumer

/** Each authenticated bidirectional stream carries one message, never remote commands. */
internal object FriendWire {
    val alpn = "genie/chat/friend/1".toByteArray()
    val hello = byteArrayOf(1)
    val ready = byteArrayOf(2)
    const val MAX_FRAME = 32 + 65536
    private val token = Regex("[a-f0-9]{32}")

    fun encode(id: String, text: String): ByteArray {
        require(token.matches(id) && text.isNotBlank() && '\u0000' !in text)
        val bytes = text.encodeToByteArray(throwOnInvalidSequence = true)
        require(bytes.size <= MAX_FRAME - 32)
        return id.toByteArray() + bytes
    }

    fun decode(frame: ByteArray): Pair<String, String> {
        require(frame.size in 33..MAX_FRAME)
        val id = frame.decodeToString(0, 32, throwOnInvalidSequence = true)
        val text = frame.decodeToString(32, throwOnInvalidSequence = true)
        require(token.matches(id) && text.isNotBlank() && '\u0000' !in text)
        return id to text
    }

    // Bind the receipt to both the message ID and its exact contents on this pinned stream.
    fun receipt(frame: ByteArray) = byteArrayOf(3) + MessageDigest.getInstance("SHA-256").digest(frame)

    fun pin(conn: Connection, peer: String) {
        require(conn.alpn().contentEquals(alpn) && conn.remoteId().use { it.toString() } == peer)
    }

    suspend fun receive(conn: Connection, peer: String, stillAllowed: () -> Boolean,
                        media: suspend (RecvStream, SendStream, Boolean) -> Unit,
                        store: (String, String) -> Unit) {
        pin(conn, peer)
        require(stillAllowed())
        withTimeout(15000) { conn.acceptBi() }.use { stream ->
            stream.recv().use { recv ->
                stream.send().use { send ->
                    val type = withTimeout(15000) { recv.readExact(1u).single() }
                    require(stillAllowed())
                    if (type == MediaWire.HELLO || type == MediaWire.ONCE) {
                        media(recv, send, type == MediaWire.ONCE)
                    } else withTimeout(15000) {
                        require(type == hello.single())
                        send.writeAll(ready)
                        val frame = recv.readToEnd(MAX_FRAME.toUInt())
                        val (id, text) = decode(frame)
                        require(stillAllowed())
                        store(id, text)
                        send.writeAll(receipt(frame))
                        send.finish()
                        send.stopped()
                    }
                }
            }
        }
    }

    suspend fun transmit(conn: Connection, peer: String, frame: ByteArray, stillAllowed: () -> Boolean) {
        pin(conn, peer)
        require(stillAllowed())
        conn.openBi().use { stream ->
            stream.send().use { send ->
                stream.recv().use { recv ->
                    send.writeAll(hello)
                    require(recv.readExact(1u).contentEquals(ready) && stillAllowed())
                    send.writeAll(frame)
                    send.finish()
                    require(recv.readToEnd(33u).contentEquals(receipt(frame)) && stillAllowed())
                }
            }
        }
    }
}

/** The Chat owner activates one account at a time. All state and SQL run on the same serial
 * dispatcher. Network operations suspend so a slow peer never blocks a revoke or a local read. */
object FriendLink {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    private val requests = Semaphore(32)
    private val sends = Semaphore(4)
    private val incoming = Semaphore(8)
    private val peerPattern = Regex("[a-f0-9]{64}")
    private const val PAGE = 50
    private val readers = ConcurrentHashMap<String, Grant>()
    private class Grant(val peer: String, val lease: Long) {
        val access = UUID.randomUUID().toString().replace("-", "")
        val transfers = mutableSetOf<Job>()
        val drafts = mutableMapOf<String, FriendUpload>()
        fun cancel() {
            readers.remove(access)
            if (playing?.grant === this) finishPlay()
            transfers.toList().forEach { it.cancel() }
            drafts.values.forEach { it.discard() }
            drafts.clear()
        }
    }
    private class Playback(val grant: Grant, val info: MediaInfo, val file: File) {
        val token = (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "")
    }
    @Volatile private var playing: Playback? = null
    private class Account(val id: String, val secret: ByteArray, val key: String) {
        val grants = mutableMapOf<String, Grant>()
    }
    private var active: Account? = null
    private var listener: Job? = null
    private val endpoint = MutableStateFlow<Endpoint?>(null)
    private var network: Network? = null
    private var watching = false
    @Volatile private lateinit var app: Application
    @Volatile private lateinit var changed: Runnable
    private val cm by lazy { app.getSystemService(ConnectivityManager::class.java) }
    private val files by lazy {
        File(app.noBackupFilesDir, "friend-media").apply { check(isDirectory || mkdir()) }
    }
    private val staging by lazy {
        File(files, "staging").apply {
            check(isDirectory || mkdir())
            // A killed process may have left an uncommitted transfer here.
            listFiles()?.forEach { if (it.name.endsWith(".part")) it.delete() }
        }
    }
    private fun attachment(lease: Long, id: String) = File(files, "$lease-$id.bin")
    private val db: SQLiteDatabase by lazy {
        SQLiteDatabase.openOrCreateDatabase(File(app.noBackupFilesDir, "friend-link.db"), null).apply {
            execSQL("PRAGMA synchronous=FULL")
            execSQL("CREATE TABLE IF NOT EXISTS identity (account TEXT PRIMARY KEY,secret BLOB NOT NULL)")
            execSQL("""CREATE TABLE IF NOT EXISTS grants (
                lease INTEGER PRIMARY KEY AUTOINCREMENT,account TEXT NOT NULL,peer TEXT NOT NULL,
                allowed INTEGER NOT NULL DEFAULT 1,unread INTEGER NOT NULL DEFAULT 0,
                lastInbound INTEGER NOT NULL DEFAULT 0,UNIQUE(account,peer))""")
            execSQL("""CREATE TABLE IF NOT EXISTS messages (
                seq INTEGER PRIMARY KEY,lease INTEGER NOT NULL REFERENCES grants(lease),
                id TEXT NOT NULL,text TEXT NOT NULL,mine INTEGER NOT NULL,at INTEGER NOT NULL,UNIQUE(lease,id))""")
            execSQL("CREATE INDEX IF NOT EXISTS friend_thread ON messages(lease,seq DESC)")
            execSQL("""CREATE TABLE IF NOT EXISTS attachments (
                lease INTEGER NOT NULL,id TEXT NOT NULL,info TEXT NOT NULL,digest TEXT NOT NULL,
                PRIMARY KEY(lease,id))""")
            // A unique insert claims playback durably before granting any read.
            // Keep that marker after cleanup so a lost receipt cannot restore a note.
            execSQL("""CREATE TABLE IF NOT EXISTS played (
                lease INTEGER NOT NULL,id TEXT NOT NULL,pending INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY(lease,id))""")
            execSQL("CREATE INDEX IF NOT EXISTS played_cleanup ON played(pending) WHERE pending=1")
            recoverPlayed(this)
        }
    }

    private fun purge(database: SQLiteDatabase, lease: Long, id: String) {
        val file = attachment(lease, id)
        if (file.delete() || !file.exists())
            database.execSQL("UPDATE played SET pending=0 WHERE lease=? AND id=?", arrayOf<Any>(lease, id))
    }

    // A killed process loses all session tokens. Reap only interrupted claims.
    private fun recoverPlayed(database: SQLiteDatabase) {
        val stale = mutableListOf<Pair<Long, String>>()
        database.rawQuery("SELECT lease,id FROM played WHERE pending=1", emptyArray()).use { c ->
            while (c.moveToNext()) stale += c.getLong(0) to c.getString(1)
        }
        for ((lease, id) in stale) if (MediaInfo.ids.matches(id)) purge(database, lease, id)
    }

    @JvmStatic fun init(application: Application, callback: Runnable) {
        app = application
        changed = callback
        scope.launch {
            if (File(app.noBackupFilesDir, "friend-link.db").isFile) runCatching { db; staging }
        }
    }

    // Logout may finish while the WebView is suspended or already destroyed.
    // Stop the old listener even when the page cannot handle its response.
    @JvmStatic fun accountChanged(account: String) {
        scope.launch { if (active != null && active?.id != account) stop() }
    }

    @JvmStatic fun request(json: String, reply: Consumer<String>) {
        if (json.length > 400000 || !requests.tryAcquire()) {
            reply.accept("""{"error":"busy"}""")
            return
        }
        scope.launch {
            val result = try {
                handle(JSONObject(json)).toString()
            } catch (_: IOException) {
                """{"error":"storage"}"""
            } catch (_: SQLiteException) {
                """{"error":"storage"}"""
            } catch (_: LinkageError) {
                """{"error":"unavailable"}"""
            } catch (_: Exception) {
                """{"error":"invalid"}"""
            } finally { requests.release() }
            reply.accept(result)
        }
    }

    private fun key(account: String): Account {
        installIroh(app)
        val secret = db.rawQuery("SELECT secret FROM identity WHERE account=?", arrayOf(account)).use { c ->
            if (c.moveToFirst()) c.getBlob(0) else {
                val seed = SecretKey.generate().use { it.toBytes() }
                db.execSQL("INSERT INTO identity VALUES(?,?)", arrayOf(account, seed))
                seed
            }
        }
        val publicKey = SecretKey.fromBytes(secret).use { it.`public`().use { id -> id.toString() } }
        require(peerPattern.matches(publicKey))
        val owner = Account(account, secret, publicKey)
        db.rawQuery("SELECT peer,lease FROM grants WHERE account=? AND allowed=1", arrayOf(account)).use { c ->
            while (c.moveToNext()) {
                val peer = c.getString(0)
                owner.grants[peer] = Grant(peer, c.getLong(1))
            }
        }
        return owner
    }

    private fun stop() {
        active?.grants?.values?.forEach { it.cancel() }
        active = null
        refresh()
    }

    // The stable row links the history, while object identity authorizes each in-flight
    // operation. Re-authorizing the same key cannot revive an old transfer.
    private fun revoke(owner: Account, grant: Grant) {
        db.execSQL("UPDATE grants SET allowed=0 WHERE account=? AND peer=?", arrayOf(owner.id, grant.peer))
        owner.grants.remove(grant.peer)
        grant.cancel()
    }

    private fun start(account: String, request: JSONObject): JSONObject {
        if (active?.id != account) stop()
        try {
            // At startup Chat may only *reduce* native access to its locally trusted keys.
            val keep = if (!request.has("peers")) null else {
                val peers = request.getJSONArray("peers")
                (0 until peers.length()).mapTo(mutableSetOf()) {
                    (peers.get(it) as String).also { peer -> require(peerPattern.matches(peer)) }
                }
            }
            val owner = active ?: key(account)
            if (keep != null) {
                owner.grants.values.filter { it.peer !in keep }.forEach { revoke(owner, it) }
            }
            active = owner
            refresh()
            return JSONObject().put("key", owner.key)
        } catch (e: Exception) {
            stop()
            throw e
        }
    }

    private suspend fun handle(r: JSONObject): JSONObject {
        val op = r.opt("op") as String
        val account = r.opt("account") as String
        require(peerPattern.matches(account))
        val ok = JSONObject().put("ok", true)
        if (op == "stop") {
            if (active?.id == account) stop()
            return ok
        }
        if (op == "start") return start(account, r)
        val owner = active?.takeIf { it.id == account } ?: return JSONObject().put("error", "inactive")
        if (op == "list") return list(account)
        val peer = r.opt("peer") as String
        require(peerPattern.matches(peer) && peer != owner.key)
        val grant = owner.grants[peer]
        if (op == "allow") {
            if (grant == null) {
                EndpointId.fromString(peer).use { require(it.toString() == peer) }
                db.execSQL("INSERT OR IGNORE INTO grants(account,peer) VALUES(?,?)", arrayOf(account, peer))
                db.execSQL("UPDATE grants SET allowed=1 WHERE account=? AND peer=?", arrayOf(account, peer))
                val lease = android.database.DatabaseUtils.longForQuery(db,
                    "SELECT lease FROM grants WHERE account=? AND peer=?", arrayOf(account, peer))
                owner.grants[peer] = Grant(peer, lease)
                refresh()
                changed.run()
            }
            return ok
        }
        if (op == "revoke") {
            if (grant != null) {
                try { revoke(owner, grant) } catch (e: SQLiteException) {
                    stop()
                    throw e
                }
                refresh()
                changed.run()
            }
            return ok
        }
        if (grant == null) return JSONObject().put("error", "denied")
        when (op) {
            "read" -> db.compileStatement("UPDATE grants SET unread=0 WHERE lease=? AND unread>0").use {
                it.bindLong(1, grant.lease)
                if (it.executeUpdateDelete() > 0) changed.run()
            }
            "labReports" -> return reports(grant, r.optLong("after", 0), r.optString("report"))
            "thread" -> return thread(grant, r.optLong("before").takeIf { it > 0 } ?: Long.MAX_VALUE)
            "mediaStart", "mediaPart", "mediaSend", "mediaCancel" -> return upload(grant, op, r)
            "mediaPlay" -> return play(grant, r.getString("token"))
            "mediaEnd" -> {
                val current = playing
                if (current?.grant === grant && current.token == r.getString("token")) finishPlay()
            }
            "send" -> {
                val id = r.opt("id") as String
                val text = r.opt("text") as String
                val frame = FriendWire.encode(id, text)
                if (stored(grant, id, text, true)) return ok
                if (!sends.tryAcquire()) return JSONObject().put("error", "busy")
                try {
                    withTimeout(15000) {
                        val transfer = coroutineContext.job
                        grant.transfers.add(transfer)
                        try {
                            connect(grant).use { conn ->
                                FriendWire.transmit(conn, grant.peer, frame) { authorized(grant) }
                            }
                        } finally { grant.transfers.remove(transfer) }
                    }
                } catch (_: Exception) {
                    return JSONObject().put("error", "offline")
                } finally { sends.release() }
                store(grant, id, text, true)
            }
            else -> error("unsupported")
        }
        return ok
    }

    private fun authorized(grant: Grant) = active?.grants?.get(grant.peer) === grant

    private fun play(grant: Grant, token: String): JSONObject {
        fun failed(reason: String) = JSONObject().put("error", reason)
        if (!peerPattern.matches(token) || readers[token.take(32)] !== grant) return failed("denied")
        val id = token.drop(32)
        val info = db.rawQuery("""SELECT a.info,m.mine,p.id FROM attachments a
            JOIN messages m ON a.lease=m.lease AND a.id=m.id
            LEFT JOIN played p ON a.lease=p.lease AND a.id=p.id
            WHERE a.lease=? AND a.id=?""", arrayOf(grant.lease.toString(), id)).use { c ->
            if (!c.moveToFirst()) return failed("denied")
            val data = MediaInfo.parse(JSONObject(c.getString(0)))
            if (!data.once || data.id != id) return failed("denied")
            if (c.getInt(1) != 0 || !c.getString(2).isNullOrEmpty()) return failed("played")
            data
        }
        val file = attachment(grant.lease, id)
        if (file.length() != info.size) return failed("unavailable")
        db.execSQL("INSERT INTO played(lease,id) VALUES(?,?)", arrayOf<Any>(grant.lease, id))
        finishPlay()
        val current = Playback(grant, info, file)
        playing = current
        changed.run()
        return JSONObject().put("ok", true).put("token", current.token)
    }

    private fun finishPlay() {
        val current = playing ?: return
        playing = null
        // Read access ends even if the filesystem is unavailable. A pending
        // cleanup marker survives until deletion succeeds on a future start.
        runCatching { purge(db, current.grant.lease, current.info.id) }
    }

    @JvmStatic fun endPlayback() { scope.launch { finishPlay() } }

    // Called by the WebView and save workers. The opaque token is scoped to this
    // authorization, not the persisted grant row. Never resolve user-supplied paths.
    @JvmStatic fun media(token: String): FriendMedia? {
        if (!peerPattern.matches(token)) return null
        val current = playing
        if (current?.token == token) {
            val info = current.info
            return FriendMedia(current.file, info.mime, info.kind, info.filename, info.size, true) {
                playing === current && readers[current.grant.access] === current.grant
            }
        }
        val grant = readers[token.take(32)] ?: return null
        val id = token.drop(32)
        return try {
            val info = db.rawQuery("SELECT info FROM attachments WHERE lease=? AND id=?",
                arrayOf(grant.lease.toString(), id)).use { c ->
                if (!c.moveToFirst()) return null
                MediaInfo.parse(JSONObject(c.getString(0)))
            }
            val file = attachment(grant.lease, id)
            if (info.once || file.length() != info.size || readers[grant.access] !== grant) return null
            FriendMedia(file, info.mime, info.kind, info.filename, info.size, false) {
                readers[grant.access] === grant
            }
        } catch (_: Exception) { null }
    }

    private suspend fun upload(grant: Grant, op: String, r: JSONObject): JSONObject {
        val id = r.getString("id")
        require(MediaInfo.ids.matches(id))
        val ok = JSONObject().put("ok", true)
        fun failed(reason: String) = JSONObject().put("error", reason)
        if (op == "mediaCancel") {
            grant.drafts.remove(id)?.let { it.sending?.cancel(); it.discard() }
            return ok
        }
        if (op == "mediaStart") {
            if (id in grant.drafts || active!!.grants.values.sumOf { it.drafts.size } >= 4) return failed("busy")
            val info = MediaInfo.parse(r)
            if (info.size > staging.usableSpace) return failed("storage")
            val draft = FriendUpload(info, staging)
            grant.drafts[id] = draft
            draft.expiry = scope.launch {
                var last = draft.written
                while (true) {
                    delay(120000)
                    if (last == draft.written) break
                    last = draft.written
                }
                if (grant.drafts[id] === draft) {
                    grant.drafts.remove(id)
                    draft.discard()
                }
            }
            return ok
        }
        val draft = grant.drafts[id] ?: return failed("cancelled")
        if (draft.sending != null) return failed("busy")
        if (op == "mediaPart") {
            return ok.put("offset", draft.append(r.getLong("offset"), r.getString("bytes")))
        }
        if (!sends.tryAcquire()) return failed("busy")
        val transfer = currentCoroutineContext().job
        try {
            draft.sending = transfer
            grant.transfers.add(transfer)
            val hash = draft.finish()
            val text = draft.info.caption.ifEmpty { draft.info.filename }
            if (stored(grant, id, text, true, draft.info, hash)) return ok
            try {
                withTimeout(15000) { connect(grant) }.use { conn ->
                    MediaWire.transmit(conn, grant.peer, draft.info, hash, draft.file) { authorized(grant) }
                }
            } catch (_: Exception) {
                return failed(if (transfer.isActive) "offline" else "cancelled")
            }
            store(grant, id, text, true, draft.info, hash, draft.file)
            return ok
        } finally {
            grant.transfers.remove(transfer)
            if (grant.drafts[id] === draft) grant.drafts.remove(id)
            draft.discard()
            sends.release()
        }
    }

    private fun stored(grant: Grant, id: String, text: String, mine: Boolean,
                       info: MediaInfo? = null, hash: String? = null): Boolean {
        require(authorized(grant))
        db.rawQuery("""SELECT m.text,m.mine,a.info,a.digest,p.id FROM messages m
            LEFT JOIN attachments a ON a.lease=m.lease AND a.id=m.id
            LEFT JOIN played p ON p.lease=m.lease AND p.id=m.id WHERE m.lease=? AND m.id=?""",
            arrayOf(grant.lease.toString(), id)).use { c ->
            if (!c.moveToFirst()) return false
            require(c.getString(0) == text && (c.getInt(1) != 0) == mine)
            val description = c.getString(2)
            if (info == null) require(description.isNullOrEmpty())
            else require(!description.isNullOrEmpty() && MediaInfo.parse(JSONObject(description)) == info &&
                c.getString(3) == hash && ((info.once && (mine || !c.getString(4).isNullOrEmpty())) ||
                    attachment(grant.lease, id).length() == info.size))
            return true
        }
    }

    private fun store(grant: Grant, id: String, text: String, mine: Boolean,
                      info: MediaInfo? = null, hash: String? = null, temp: File? = null) {
        // A lost ACK may produce a retry. Never acknowledge a collision or count a retry twice.
        if (stored(grant, id, text, mine, info, hash)) return
        val at = System.currentTimeMillis()
        var moved: File? = null
        db.beginTransaction()
        try {
            try {
                db.execSQL("INSERT INTO messages(lease,id,text,mine,at) VALUES(?,?,?,?,?)",
                    arrayOf<Any>(grant.lease, id, text, if (mine) 1 else 0, at))
                if (info != null) {
                    db.execSQL("INSERT INTO attachments(lease,id,info,digest) VALUES(?,?,?,?)",
                        arrayOf<Any>(grant.lease, id, info.json().toString(), requireNotNull(hash)))
                    if (!mine || !info.once) {
                        val file = attachment(grant.lease, id)
                        if (temp == null || !temp.renameTo(file)) throw IOException("Unable to commit media")
                        moved = file
                    }
                }
                if (!mine) db.execSQL("UPDATE grants SET unread=unread+1,lastInbound=? WHERE lease=?",
                    arrayOf(at, grant.lease))
                db.setTransactionSuccessful()
            } finally { db.endTransaction() }
        } catch (e: Exception) {
            moved?.delete()
            throw e
        }
        changed.run()
    }

    private fun list(account: String): JSONObject {
        val peers = JSONArray()
        db.rawQuery("""SELECT g.peer,g.unread,g.lastInbound,substr(m.text,1,256),m.mine,m.at,a.info
            FROM grants g LEFT JOIN messages m ON m.seq=(
                SELECT seq FROM messages WHERE lease=g.lease ORDER BY seq DESC LIMIT 1)
            LEFT JOIN attachments a ON a.lease=m.lease AND a.id=m.id
            WHERE g.account=? AND g.allowed=1 ORDER BY m.seq DESC""", arrayOf(account)).use { c ->
            while (c.moveToNext()) {
                val row = JSONObject().put("peer", c.getString(0))
                    .put("unread", c.getLong(1)).put("lastInbound", c.getLong(2))
                    .put("text", c.getString(3) ?: "").put("mine", c.getInt(4) != 0).put("at", c.getLong(5))
                // Use the stored descriptor for old and new messages alike. A list
                // request must never issue a playback token or unseal a recording.
                val info = c.getString(6)
                if (!info.isNullOrEmpty()) {
                    val media = JSONObject(info)
                    val kind = media.getString("kind")
                    row.put("kind", kind)
                    if (kind == "audio") {
                        val fileAudio = media.optBoolean("fileAudio")
                        row.put("fileAudio", fileAudio).put("seconds", media.optLong("seconds"))
                        if (!fileAudio && media.optString("caption", "").isEmpty()) row.put("text", "")
                        if (media.optBoolean("once")) row.put("once", true)
                    }
                }
                peers.put(row)
            }
        }
        return JSONObject().put("peers", peers)
    }

    // Fetch only explicit reports on an existing grant. This never changes read state.
    private fun reports(grant: Grant, after: Long, id: String): JSONObject {
        val batch = JSONArray()
        val single = id.isNotEmpty()
        val where = if (single) "m.id=?" else "m.seq>?"
        db.rawQuery("""SELECT m.seq,m.id,m.text,m.at,a.info FROM messages m
            LEFT JOIN attachments a ON a.lease=m.lease AND a.id=m.id
            WHERE m.lease=? AND $where AND m.mine=0 AND length(m.text)<=2400
            AND m.text GLOB 'Genie Lab v1 *' ORDER BY m.seq LIMIT 16""",
            arrayOf(grant.lease.toString(), if (single) id else after.coerceAtLeast(0).toString())).use { c ->
            while (c.moveToNext()) {
                val report = JSONObject().put("seq", c.getLong(0)).put("id", c.getString(1))
                    .put("text", c.getString(2)).put("at", c.getLong(3))
                if (!c.isNull(4)) {
                    val info = JSONObject(c.getString(4))
                    report.put("media", true)
                    if (single && !info.optBoolean("once") && info.optString("mime") == "video/webm"
                        && info.optString("kind") == "video" && info.optLong("size") in 1L..12582912L) {
                        readers[grant.access] = grant
                        report.put("token", grant.access + c.getString(1))
                    }
                }
                batch.put(report)
            }
        }
        return JSONObject().put("reports", batch)
    }

    private fun thread(grant: Grant, before: Long): JSONObject {
        val result = JSONObject()
        val messages = mutableListOf<JSONObject>()
        var last = 0L
        var bytes = 0
        db.rawQuery("""SELECT m.seq,m.id,m.text,m.mine,m.at,a.info,p.id FROM messages m
            LEFT JOIN attachments a ON a.lease=m.lease AND a.id=m.id
            LEFT JOIN played p ON p.lease=m.lease AND p.id=m.id
            WHERE m.lease=? AND m.seq<? ORDER BY m.seq DESC LIMIT ?""",
            arrayOf(grant.lease.toString(), before.toString(), (PAGE+1).toString())).use { c ->
            while (c.moveToNext()) {
                if (messages.size == PAGE || bytes >= 256 * 1024) {
                    result.put("before", last)
                    break
                }
                last = c.getLong(0)
                val text = c.getString(2)
                bytes += text.length * 2
                val message = JSONObject().put("id", c.getString(1)).put("text", text)
                    .put("mine", c.getInt(3) != 0).put("at", c.getLong(4))
                val info = c.getString(5)
                if (!info.isNullOrEmpty()) {
                    bytes += info.length * 2
                    readers[grant.access] = grant
                    val media = JSONObject(info).put("token", grant.access + c.getString(1))
                    if (media.optBoolean("once")) media.put("played", c.getInt(3) != 0 || !c.getString(6).isNullOrEmpty())
                    message.put("media", media)
                }
                messages.add(message)
            }
        }
        return result.put("messages", JSONArray(messages.asReversed()))
    }

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) { scope.launch {
            if (watching && network != n) { network = n; reconnect() }
        } }
        override fun onLost(n: Network) { scope.launch {
            if (watching && network == n) { network = null; reconnect() }
        } }
    }

    private fun refresh() {
        if (active?.grants.isNullOrEmpty()) {
            if (watching) runCatching { cm.unregisterNetworkCallback(callback) }
            watching = false
            network = null
            listener?.cancel()
            endpoint.value = null
            return
        }
        if (!watching) runCatching {
            network = cm.activeNetwork
            cm.registerDefaultNetworkCallback(callback)
            watching = true
        }
        if (listener?.isActive != true) reconnect()
    }

    private fun reconnect() {
        val previous = listener
        previous?.cancel()
        endpoint.value = null
        val owner = active ?: return
        if (owner.grants.isEmpty() || (watching && network == null)) return
        listener = scope.launch {
            previous?.join()
            var backoff = 1000L
            while (isActive) {
                try {
                    listen(owner) { backoff = 1000L }
                } catch (_: Exception) {
                    ensureActive()
                } catch (_: LinkageError) {
                    break
                }
                delay(backoff)
                backoff = minOf(30000L, backoff * 2)
            }
        }
    }

    private suspend fun listen(owner: Account, online: () -> Unit) = coroutineScope {
        val ep = Endpoint.bind(EndpointOptions(preset=presetN0(), secretKey=owner.secret, alpns=listOf(FriendWire.alpn)))
        try {
            withTimeout(35000) { ep.online() }
            ensureActive()
            require(ep.id().use { it.toString() } == owner.key)
            endpoint.value = ep
            online()
            while (isActive) {
                val offer = ep.acceptNext() ?: break
                if (!incoming.tryAcquire()) { offer.close(); continue }
                launch(start = CoroutineStart.UNDISPATCHED) {
                    try { accept(owner, offer) }
                    catch (_: Exception) { /* An interrupted stream or malformed frame gets no receipt. */ }
                    finally { offer.close(); incoming.release() }
                }
            }
        } finally {
            if (endpoint.value === ep) endpoint.value = null
            withContext(NonCancellable) {
                runCatching { withTimeout(2500) { ep.shutdown() } }
                ep.close()
            }
        }
    }

    private suspend fun accept(owner: Account, offer: Incoming) {
        withTimeout(15000) {
            offer.accept().use { accepting ->
                require(accepting.alpn().contentEquals(FriendWire.alpn))
                accepting.connect()
            }
        }.use { conn ->
            val peer = conn.remoteId().use { it.toString() }
            val grant = owner.grants[peer] ?: return
            FriendWire.receive(conn, peer, { authorized(grant) }, { recv, send, once ->
                val job = currentCoroutineContext().job
                grant.transfers.add(job)
                try {
                    MediaWire.receive(recv, send, staging, once, { authorized(grant) }) { info, hash, file ->
                        store(grant, info.id, info.caption.ifEmpty { info.filename }, false, info, hash, file)
                    }
                } finally { grant.transfers.remove(job) }
            }) { id, text -> store(grant, id, text, false) }
        }
    }

    private suspend fun connect(grant: Grant): Connection {
        if (watching && network == null) error("offline")
        val ep = endpoint.filterNotNull().first()
        require(authorized(grant))
        return EndpointId.fromString(grant.peer).use { id ->
            EndpointAddr(id, null, emptyList()).use { addr -> ep.connect(addr, FriendWire.alpn) }
        }
    }
}
