package io.akeyo.genie.qa

import android.app.Application
import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import android.net.ConnectivityManager
import android.net.Network
import android.util.JsonReader
import android.util.JsonToken
import computer.iroh.Endpoint
import computer.iroh.EndpointOptions
import computer.iroh.Incoming
import computer.iroh.presetN0
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import java.io.File
import java.io.StringReader
import java.nio.ByteBuffer
import java.security.SecureRandom

/** Receive-only mailbox. Only an already paired agent may be granted access by the chat task. */
object AgentInbox {
    private val protocol = "genie/chat/inbox/1".toByteArray()
    private val peerId = Regex("[a-f0-9]{64}")
    private val eventId = Regex("[a-f0-9]{32}")
    private val statuses = setOf("stored","queued","accepted","monitor","delivered","read","no-space","unknown")
    private const val FRAME = 512 * 1024
    private const val LIMIT = 8 * 1024 * 1024
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var app: Application
    private val file get() = File(app.noBackupFilesDir, "agent-inbox.db")
    private val db by lazy {
        SQLiteDatabase.openOrCreateDatabase(file, null).apply {
            execSQL("CREATE TABLE IF NOT EXISTS identity (slot INTEGER PRIMARY KEY, secret BLOB NOT NULL)")
            execSQL("CREATE TABLE IF NOT EXISTS grants (lease INTEGER PRIMARY KEY AUTOINCREMENT, peer TEXT UNIQUE)")
            execSQL("CREATE TABLE IF NOT EXISTS packets (seq INTEGER PRIMARY KEY, peer TEXT, token TEXT, body TEXT, bytes INTEGER, UNIQUE(peer,token))")
        }
    }
    private var listener: Job? = null
    private var address = ""
    private var network: Network? = null
    private var watching = false
    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(n: Network) = change(n)
        override fun onLost(n: Network) {
            synchronized(this@AgentInbox) { if (network == n) change(null) }
        }
    }

    // Use the object monitor even for static entry points so revoke and enqueue serialize.
    @JvmStatic fun start(app: Application) {
        synchronized(this) {
            this.app = app
            if (file.exists()) scope.launch {
                synchronized(this@AgentInbox) { runCatching { refresh() } }
            }
        }
    }

    private fun count(sql: String, vararg args: String) =
        DatabaseUtils.longForQuery(db, sql, arrayOf(*args))

    @Synchronized private fun lease(peer: String) =
        count("SELECT COALESCE(MAX(lease),0) FROM grants WHERE peer=?", peer)

    private fun transaction(work: () -> Unit) {
        db.beginTransaction()
        try {
            work()
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    @JvmStatic fun allow(peer: String): String = synchronized(this) {
        runCatching {
            require(peerId.matches(peer))
            if (lease(peer) == 0L) db.execSQL("INSERT INTO grants(peer) VALUES(?)", arrayOf(peer))
            refresh()
            address
        }.getOrDefault("")
    }

    private fun remove(peer: String) {
        db.delete("packets", "peer=?", arrayOf(peer))
        db.delete("grants", "peer=?", arrayOf(peer))
    }

    @JvmStatic fun revoke(peer: String): Boolean = synchronized(this) {
        runCatching {
            require(peerId.matches(peer))
            if (file.exists()) {
                transaction { remove(peer) }
                refresh()
            }
            true
        }.getOrDefault(false)
    }

    // Reconciliation can only reduce authority. Reject the entire input on any malformed key.
    @JvmStatic fun keep(peers: String) {
        synchronized(this) {
            if (!file.exists()) return
            runCatching {
                val allowed = mutableSetOf<String>()
                JsonReader(StringReader(peers)).use { r ->
                    r.beginArray()
                    while (r.hasNext()) {
                        require(r.peek() == JsonToken.STRING)
                        allowed.add(r.nextString().also { require(peerId.matches(it)) })
                    }
                    r.endArray()
                    require(r.peek() == JsonToken.END_DOCUMENT)
                }
                val obsolete = mutableListOf<String>()
                db.rawQuery("SELECT peer FROM grants", null).use { c ->
                    while (c.moveToNext()) if (c.getString(0) !in allowed) obsolete.add(c.getString(0))
                }
                if (obsolete.isNotEmpty()) transaction { obsolete.forEach { remove(it) } }
                refresh()
            }
        }
    }

    @JvmStatic fun next(peer: String): String = synchronized(this) {
        runCatching {
            require(peerId.matches(peer) && file.exists() && lease(peer) > 0)
            db.rawQuery("SELECT body FROM packets WHERE peer=? AND body IS NOT NULL ORDER BY seq LIMIT 1",
                arrayOf(peer)).use { c -> if (c.moveToFirst()) c.getString(0) else "" }
        }.getOrDefault("")
    }

    @JvmStatic fun confirm(peer: String, token: String): Boolean = synchronized(this) {
        runCatching {
            require(peerId.matches(peer) && eventId.matches(token) && file.exists() && lease(peer) > 0)
            transaction {
                // Erase the payload. Retain only recent IDs to absorb a lost remote ACK.
                db.execSQL("UPDATE packets SET body=NULL,bytes=0 WHERE peer=? AND token=?", arrayOf(peer,token))
                db.execSQL("DELETE FROM packets WHERE seq IN (SELECT seq FROM packets WHERE peer=? AND body IS NULL ORDER BY seq DESC LIMIT -1 OFFSET 256)", arrayOf(peer))
            }
            true
        }.getOrDefault(false)
    }

    @Synchronized private fun enqueue(peer: String, grant: Long, token: String, body: String, size: Int) {
        require(lease(peer) == grant)
        if (count("SELECT COUNT(*) FROM packets WHERE peer=? AND token=?", peer, token) > 0) return
        require(count("SELECT COALESCE(SUM(bytes),0) FROM packets") + size <= LIMIT)
        // All writers hold the same monitor. The insert commits before any ACK.
        db.execSQL("INSERT INTO packets(peer,token,body,bytes) VALUES(?,?,?,?)", arrayOf<Any>(peer,token,body,size))
    }

    @Synchronized private fun secret(): ByteArray {
        db.rawQuery("SELECT secret FROM identity WHERE slot=1", null).use { c ->
            if (c.moveToFirst()) return c.getBlob(0)
        }
        val key = ByteArray(32).also { SecureRandom().nextBytes(it) }
        db.execSQL("INSERT INTO identity VALUES(1,?)", arrayOf(key))
        return key
    }

    private fun refresh() {
        val cm = app.getSystemService(ConnectivityManager::class.java)
        if (count("SELECT COUNT(*) FROM grants") == 0L) {
            listener?.cancel()
            address = ""
            if (watching) runCatching { cm.unregisterNetworkCallback(callback) }
            watching = false
            network = null
            return
        }
        if (!watching) runCatching {
            network = cm.activeNetwork
            cm.registerDefaultNetworkCallback(callback)
            watching = true
        }
        if (listener?.isActive != true) reconnect()
    }

    @Synchronized private fun change(n: Network?) {
        if (!watching || n == network) return
        network = n
        reconnect()
    }

    private fun reconnect() {
        val previous = listener
        previous?.cancel()
        address = ""
        listener = scope.launch {
            previous?.join()
            var backoff = 1000L
            while (isActive) {
                try {
                    installIroh(app)
                    listen(secret()) { backoff = 1000L }
                } catch (_: Exception) {
                    ensureActive()
                } catch (_: LinkageError) {
                    break
                } finally {
                    synchronized(this@AgentInbox) { if (isActive) address = "" }
                }
                delay(backoff)
                backoff = minOf(30000L, backoff * 2)
            }
        }
    }

    private suspend fun listen(key: ByteArray, online: () -> Unit) = coroutineScope {
        val ep = Endpoint.bind(EndpointOptions(preset=presetN0(), secretKey=key, alpns=listOf(protocol)))
        val slots = Semaphore(8)
        try {
            withTimeout(35000) { ep.online() }
            synchronized(this@AgentInbox) {
                ensureActive()
                address = ep.id().toString().also { require(peerId.matches(it)) }
            }
            online()
            while (isActive) {
                val offer = ep.acceptNext() ?: break
                if (!slots.tryAcquire()) { offer.close(); continue }
                launch {
                    try { serve(offer) }
                    catch (_: Exception) { /* A bad or interrupted stream only loses this session. */ }
                    finally { offer.close(); slots.release() }
                }
            }
        } finally {
            withContext(NonCancellable) {
                runCatching { withTimeout(2500) { ep.shutdown() } }
                ep.close()
            }
        }
    }

    // Strictly flat, typed frames. Never forward arbitrary nested data to a WebView.
    private fun fields(body: String): Map<String,String> {
        val values = mutableMapOf<String,String>()
        JsonReader(StringReader(body)).use { r ->
            r.beginObject()
            while (r.hasNext()) {
                val name = r.nextName()
                require(values.size < 4 && name !in values)
                require(r.peek() == if (name == "v") JsonToken.NUMBER else JsonToken.STRING)
                values[name] = r.nextString()
            }
            r.endObject()
            require(r.peek() == JsonToken.END_DOCUMENT)
        }
        return values
    }

    private fun token(m: Map<String,String>): String {
        val id = m.getValue("id")
        require(eventId.matches(id))
        when (m["kind"]) {
            "text" -> {
                val text = m.getValue("text")
                require(m.size == 3 && text.codePointCount(0,text.length) in 1..65536)
            }
            "reaction" -> {
                val emoji = m.getValue("emoji")
                require(eventId.matches(m.getValue("target")) && emoji.codePointCount(0,emoji.length) <= 32)
            }
            "receipt" -> {
                require(m.getValue("status") in statuses)
                return m.getValue("token").also { require(eventId.matches(it)) }
            }
            else -> error("unsupported")
        }
        return id
    }

    private suspend fun serve(offer: Incoming) {
        val connection = withTimeout(10000) {
            offer.accept().use { accepting ->
                require(accepting.alpn().contentEquals(protocol))
                accepting.connect()
            }
        }
        connection.use { conn ->
            val peer = conn.remoteId().toString()
            val grant = lease(peer)
            require(grant > 0)
            withTimeout(10000) { conn.acceptBi() }.use { stream ->
                val recv = stream.recv()
                val send = stream.send()
                var greeted = false
                while (currentCoroutineContext().isActive) {
                    val data = withTimeout(if (greeted) 55000L else 10000L) {
                        val size = ByteBuffer.wrap(recv.readExact(4u)).int
                        require(size in 1..FRAME)
                        recv.readExact(size.toUInt())
                    }
                    require(lease(peer) == grant)
                    val body = data.decodeToString(throwOnInvalidSequence=true)
                    val m = fields(body)
                    val reply = when {
                        !greeted -> {
                            require(m.size == 2 && m["kind"] == "inbox" && m["v"] == "1")
                            greeted = true
                            """{"kind":"welcome","v":1}"""
                        }
                        m["kind"] == "ping" -> {
                            require(m.size == 1)
                            """{"kind":"pong"}"""
                        }
                        else -> {
                            val token = token(m)
                            enqueue(peer, grant, token, body, data.size)
                            runCatching { agentInbound() }
                            """{"kind":"received","id":"$token"}"""
                        }
                    }.toByteArray()
                    withTimeout(7000) {
                        send.writeAll(ByteBuffer.allocate(reply.size+4).putInt(reply.size).put(reply).array())
                    }
                }
            }
        }
    }
}
