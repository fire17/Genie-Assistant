package io.akeyo.genie.qa

import computer.iroh.Connection
import java.io.ByteArrayInputStream
import java.nio.ByteBuffer
import java.util.zip.GZIPInputStream
import android.os.SystemClock
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONObject

/** V1 is metadata only. V2 needs a second explicit per-peer grant from the Mac.
 * The dispatcher serializes reads and never retries a user action. */
internal object ProjectOrbit {
    private const val LIMIT = 122880
    fun interface Gesture { fun consume():Boolean }
    fun interface Callback { fun complete(result:String) }
    private class Query(val epoch:Long, val raw:String, val done:Callback)
    private class Feed(val valid: () -> Boolean) {
        var desk=false
        var epoch=0L
        var seq=0
        var query:Query?=null
        val requests = Channel<Unit>(Channel.CONFLATED)
        var page: JSONObject? = null
        var received = 0L
        var requested = 0L
        var watching = false
    }
    private var feed: Feed? = null
    private var revision = 0

    @JvmStatic @Synchronized fun hide() {
        feed?.apply { watching=false; page=null; received=0; epoch++; query=null }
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
            result.put("revision", revision).put("desk",f.desk)
            if (known != revision) result.put("snapshot",f.page)
        }
        return result.toString()
    }

    @JvmStatic @Synchronized fun issue(raw:String, gesture:Gesture, done:Callback) {
        val f=feed
        if(f==null || !f.watching || !f.valid() || !f.desk || f.page==null ||
            SystemClock.elapsedRealtime()-f.received>10000 || f.query!=null) {
            done.complete("{\"error\":\"unavailable\"}");return
        }
        val request=runCatching { JSONObject(raw) }.getOrNull()
        if(request==null || raw.encodeToByteArray().size>32768 ||
            (request.optString("op")!="read" && !gesture.consume())) {
            done.complete("{\"error\":\"denied\"}");return
        }
        f.query=Query(f.epoch,raw,done)
        f.requests.trySend(Unit)
    }

    private fun unpack(data: ByteArray, desk:Boolean=false): JSONObject {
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
        if(desk)return doc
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
                        val hello=withTimeout(5000) { read() }.decodeToString()
                        f.desk=hello=="genie/project-orbit/2"
                        require((f.desk || hello=="genie/project-orbit/1") && valid())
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
                                    val job=synchronized(this@ProjectOrbit) {
                                        f.query.also { f.query=null }?.takeIf {
                                            feed===f && f.watching && valid() && it.epoch==f.epoch
                                        }
                                    }
                                    if(job!=null) {
                                        val seq=++f.seq
                                        write(JSONObject().put("seq",seq).put("request",JSONObject(job.raw)).toString())
                                        val reply=unpack(withTimeout(18000) { answers.receive() },true)
                                        require(reply.getInt("seq")==seq)
                                        synchronized(this@ProjectOrbit) {
                                            if(feed===f && f.watching && valid() && job.epoch==f.epoch)
                                                job.done.complete(reply.getJSONObject("data").toString())
                                        }
                                    }
                                    val epoch=synchronized(this@ProjectOrbit){ f.epoch }
                                    val start=synchronized(this@ProjectOrbit) {
                                        if (feed!==f || !f.watching || !valid()) null
                                        else if (f.page==null) "fresh" else "view"
                                    } ?: continue
                                    write(start)
                                    val data=withTimeout(18000) { answers.receive() }
                                    val next=if (data.contentEquals("same".encodeToByteArray())) null else unpack(data)
                                    synchronized(this@ProjectOrbit) {
                                        if (feed===f && f.watching && valid() && epoch==f.epoch) {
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
