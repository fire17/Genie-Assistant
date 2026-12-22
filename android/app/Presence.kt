package io.akeyo.genie.qa

import computer.iroh.Endpoint
import computer.iroh.EndpointOptions
import computer.iroh.Incoming
import computer.iroh.presetN0
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import org.json.JSONObject
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicLong

/** Fixed status, QA timing and signed-feed wake requests from the pinned owner. */
internal class Presence(
    private val secret: ByteArray,
    private val owner: String,
    private val current: () -> Boolean,
    private val reply: (Boolean) -> ByteArray
) {
    private val protocol = "genie/presence/1".toByteArray()
    private val incoming = Semaphore(4)
    private val lastPing = AtomicLong(0)
    fun online(): Boolean {
        val last = lastPing.get()
        return last != 0L && System.nanoTime() - last < 38_000_000_000L
    }

    suspend fun listen() = coroutineScope {
        val ep = Endpoint.bind(EndpointOptions(preset=presetN0(), secretKey=secret, alpns=listOf(protocol)))
        try {
            withTimeout(35000) { ep.online() }
            while (isActive) {
                val offer = ep.acceptNext() ?: break
                if (!incoming.tryAcquire()) { offer.close(); continue }
                launch {
                    try { serve(offer) }
                    catch (_: Exception) { /* One failed handshake must not kill the listener. */ }
                    finally { offer.close(); incoming.release() }
                }
            }
        } finally {
            withContext(NonCancellable) {
                runCatching { withTimeout(2500) { ep.shutdown() } }
                ep.close()
            }
        }
    }

    private suspend fun serve(offer: Incoming) {
        val connection = withTimeout(10000) {
            offer.accept().use { accepting ->
                require(accepting.alpn().contentEquals(protocol))
                accepting.connect()
            }
        }
        connection.use { conn ->
            require(conn.remoteId().toString() == owner)
            withTimeout(10000) { conn.acceptBi() }.use { stream ->
                val recv = stream.recv()
                val send = stream.send()
                val ping = byteArrayOf(0,0,0,4,112,105,110,103)
                val timing = byteArrayOf(0,0,0,4,116,105,109,101)
                val wake = byteArrayOf(0,0,0,4,119,97,107,101) // wake, never a URL or artifact
                var greeted = false
                coroutineScope {
                    var development: Job?=null
                    var project: Job?=null
                    try {
                        while (currentCoroutineContext().isActive) {
                            val request = withTimeout(55000) { recv.readExact(8u) }
                            val requested = greeted && request.contentEquals(timing)
                            val hint = greeted && request.contentEquals(wake)
                            require(requested || hint || request.contentEquals(ping))
                            val data = if (!hint) reply(requested) else {
                                // Validate current pairing again after the dispatcher hop.
                                withContext(Dispatchers.Main.immediate) {
                                    val base = reply(false)
                                    runCatching {
                                        val fields = JSONObject(base.decodeToString())
                                        if (!fields.optBoolean("updateWake")) base
                                        else fields.put("updateCheck", DebugStory.updateWake()).toString().encodeToByteArray()
                                    }.getOrDefault(base)
                                }
                            }
                            if(!greeted)development=launch(Dispatchers.IO) {
                                // A development fault never closes the original status channel.
                                try { DeviceDevStream.listen(conn) }
                                catch(_:Exception){ currentCoroutineContext().ensureActive() }
                            }
                            if (!greeted) project=launch(Dispatchers.IO) {
                                try { ProjectOrbit.listen(conn,current) }
                                catch (_: Exception) { currentCoroutineContext().ensureActive() }
                            }
                            greeted = true
                            require(data.size in 1..16384)
                            withTimeout(7000) {
                                send.writeAll(ByteBuffer.allocate(data.size+4).putInt(data.size).put(data).array())
                            }
                            lastPing.set(System.nanoTime())
                        }
                    } finally { project?.cancel(); development?.cancelAndJoin(); project?.join() }
                }
            }
        }
    }
}
