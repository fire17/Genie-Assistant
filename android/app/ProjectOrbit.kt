package io.akeyo.genie.qa

import computer.iroh.Connection
import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import java.util.zip.GZIPInputStream
import android.os.SystemClock
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONObject

/** A separate, read-only stream from the already pinned Genie Link peer.
 * No project identifier, user input or control action can travel upstream. */
internal object ProjectOrbit {
    private const val LIMIT = 122880
    private class Feed(val valid: () -> Boolean) {
        val requests = Channel<Unit>(Channel.CONFLATED)
        var page: JSONObject? = null
        var received = 0L
        var requested = 0L
        var watching = false
    }
    private var feed: Feed? = null
    private var revision = 0

    @JvmStatic @Synchronized fun hide() {
        feed?.apply { watching=false; page=null; received=0 }
    }

    @JvmStatic @Synchronized fun view(open: Boolean, known: Int): String {
        val f = feed
        if (f == null || !f.valid()) {
            hide()
            return "{}"
        }
        if (!open) {
            hide()
            return "{\"available\":true}"
        }
        f.watching = true
        val now = SystemClock.elapsedRealtime()
        if (f.requested == 0L || now - f.requested >= 900) {
            f.requested = now
            f.requests.trySend(Unit)
        }
        val result = JSONObject().put("available",true)
        if (f.page != null && now-f.received < 10000) {
            result.put("revision", revision)
            if (known != revision) result.put("snapshot",f.page)
        }
        return result.toString()
    }

    private fun unpack(data: ByteArray): JSONObject {
        val bytes = ByteArray(LIMIT+1)
        var count=0
        GZIPInputStream(ByteArrayInputStream(data)).use { input ->
            while (true) {
                val n=input.read(bytes,count,bytes.size-count)
                if (n<0) break
                require(n>0)
                count+=n
                require(count<=LIMIT)
            }
        }
        val doc=JSONObject(bytes.decodeToString(0,count,throwOnInvalidSequence=true))
        require(doc.getInt("v")==1 && doc.getString("project")=="Genie Chat")
        require(doc.getJSONArray("rows").length() in 1..640)
        return doc
    }

    suspend fun listen(conn: Connection, valid: () -> Boolean) {
        while (currentCoroutineContext().isActive && valid()) {
            conn.acceptBi().use { wire ->
                val f=Feed(valid)
                try {
                    wire.send().use { send -> wire.recv().use { recv ->
                        suspend fun write(text: String) {
                            val bytes=text.encodeToByteArray()
                            withTimeout(4000) {
                                send.writeAll(ByteBuffer.allocate(bytes.size+4).putInt(bytes.size).put(bytes).array())
                            }
                        }
                        suspend fun read(): ByteArray {
                            val n=ByteBuffer.wrap(recv.readExact(4u)).int
                            require(n in 1..196608)
                            return withTimeout(4000) { recv.readExact(n.toUInt()) }
                        }
                        require(withTimeout(5000) { read() }.decodeToString()=="genie/project-orbit/1" && valid())
                        write("ready")
                        synchronized(this@ProjectOrbit) { feed=f }
                        coroutineScope {
                            val answers=Channel<ByteArray>(1)
                            val reader=launch {
                                try { while (isActive) answers.send(read()) }
                                finally { answers.close() }
                            }
                            reader.invokeOnCompletion { f.requests.close() }
                            try {
                                for (signal in f.requests) {
                                    val start=synchronized(this@ProjectOrbit) {
                                        if (feed!==f || !f.watching || !valid()) null
                                        else if (f.page==null) "fresh" else "view"
                                    } ?: continue
                                    write(start)
                                    val data=withTimeout(18000) { answers.receive() }
                                    val next=if (data.contentEquals("same".encodeToByteArray())) null else unpack(data)
                                    synchronized(this@ProjectOrbit) {
                                        if (feed===f && f.watching && valid()) {
                                            if (next!=null) { f.page=next; revision++ }
                                            f.received=SystemClock.elapsedRealtime()
                                        }
                                    }
                                }
                            } finally { reader.cancel() }
                        }
                    } }
                } catch (_: Exception) { currentCoroutineContext().ensureActive() }
                finally {
                    synchronized(this@ProjectOrbit) { if (feed===f) feed=null }
                    f.requests.close()
                }
            }
        }
    }
}
