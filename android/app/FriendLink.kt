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
import computer.iroh.SecretKey
import computer.iroh.presetN0
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Semaphore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.function.Consumer

/** One text per authenticated bidirectional stream. No remote commands, names or account data. */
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

    private fun pin(conn: Connection, peer: String) {
        require(conn.alpn().contentEquals(alpn) && conn.remoteId().use { it.toString() } == peer)
    }

    suspend fun receive(conn: Connection, peer: String, stillAllowed: () -> Boolean,
                        store: (String, String) -> Unit) {
        pin(conn, peer)
        require(stillAllowed())
        conn.acceptBi().use { stream ->
            stream.recv().use { recv ->
                stream.send().use { send ->
                    require(recv.readExact(1u).contentEquals(hello) && stillAllowed())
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
    private class Grant(val peer: String, val lease: Long) {
        val transfers = mutableSetOf<Job>()
        fun cancel() = transfers.toList().forEach { it.cancel() }
    }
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
    private val db by lazy {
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
        }
    }

    @JvmStatic fun init(application: Application, callback: Runnable) {
        app = application
        changed = callback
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
            "thread" -> return thread(grant, r.optLong("before").takeIf { it > 0 } ?: Long.MAX_VALUE)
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
                        try { deliver(grant, frame) } finally { grant.transfers.remove(transfer) }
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

    private fun stored(grant: Grant, id: String, text: String, mine: Boolean): Boolean {
        require(authorized(grant))
        db.rawQuery("SELECT text,mine FROM messages WHERE lease=? AND id=?",
            arrayOf(grant.lease.toString(), id)).use { c ->
            if (!c.moveToFirst()) return false
            require(c.getString(0) == text && (c.getInt(1) != 0) == mine)
            return true
        }
    }

    private fun store(grant: Grant, id: String, text: String, mine: Boolean) {
        // A lost ACK may produce a retry. Never acknowledge a collision or count a retry twice.
        if (stored(grant, id, text, mine)) return
        val at = System.currentTimeMillis()
        db.beginTransaction()
        try {
            db.execSQL("INSERT INTO messages(lease,id,text,mine,at) VALUES(?,?,?,?,?)",
                arrayOf<Any>(grant.lease, id, text, if (mine) 1 else 0, at))
            if (!mine) db.execSQL("UPDATE grants SET unread=unread+1,lastInbound=? WHERE lease=?",
                arrayOf(at, grant.lease))
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
        changed.run()
    }

    private fun list(account: String): JSONObject {
        val peers = JSONArray()
        db.rawQuery("""SELECT g.peer,g.unread,g.lastInbound,substr(m.text,1,256),m.mine,m.at
            FROM grants g LEFT JOIN messages m ON m.seq=(
                SELECT seq FROM messages WHERE lease=g.lease ORDER BY seq DESC LIMIT 1)
            WHERE g.account=? AND g.allowed=1 ORDER BY m.seq DESC""", arrayOf(account)).use { c ->
            while (c.moveToNext()) peers.put(JSONObject().put("peer", c.getString(0))
                .put("unread", c.getLong(1)).put("lastInbound", c.getLong(2))
                .put("text", c.getString(3) ?: "").put("mine", c.getInt(4) != 0).put("at", c.getLong(5)))
        }
        return JSONObject().put("peers", peers)
    }

    private fun thread(grant: Grant, before: Long): JSONObject {
        val result = JSONObject()
        val messages = mutableListOf<JSONObject>()
        var last = 0L
        var bytes = 0
        db.rawQuery("SELECT seq,id,text,mine,at FROM messages WHERE lease=? AND seq<? ORDER BY seq DESC LIMIT ?",
            arrayOf(grant.lease.toString(), before.toString(), (PAGE+1).toString())).use { c ->
            while (c.moveToNext()) {
                if (messages.size == PAGE || bytes >= 256 * 1024) {
                    result.put("before", last)
                    break
                }
                last = c.getLong(0)
                val text = c.getString(2)
                bytes += text.length * 2
                messages.add(JSONObject().put("id", c.getString(1)).put("text", text)
                    .put("mine", c.getInt(3) != 0).put("at", c.getLong(4)))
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
                    try { withTimeout(15000) { accept(owner, offer) } }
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
        offer.accept().use { accepting ->
            require(accepting.alpn().contentEquals(FriendWire.alpn))
            accepting.connect()
        }.use { conn ->
            val peer = conn.remoteId().use { it.toString() }
            val grant = owner.grants[peer] ?: return
            FriendWire.receive(conn, peer, { authorized(grant) }) { id, text ->
                store(grant, id, text, false)
            }
        }
    }

    private suspend fun deliver(grant: Grant, frame: ByteArray) {
        if (watching && network == null) error("offline")
        val ep = endpoint.filterNotNull().first()
        require(authorized(grant))
        EndpointId.fromString(grant.peer).use { id ->
            EndpointAddr(id, null, emptyList()).use { addr -> ep.connect(addr, FriendWire.alpn) }
        }.use { conn ->
            FriendWire.transmit(conn, grant.peer, frame) { authorized(grant) }
        }
    }
}
