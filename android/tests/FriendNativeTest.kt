package io.akeyo.genie.qa

import android.app.Application
import android.database.sqlite.SQLiteDatabase
import computer.iroh.Connection
import computer.iroh.Endpoint
import computer.iroh.EndpointAddr
import computer.iroh.EndpointOptions
import computer.iroh.Incoming
import computer.iroh.RelayMode
import computer.iroh.presetMinimal
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.intrinsics.suspendCoroutineUninterceptedOrReturn

// The desktop Iroh runtime is already loaded by JNA.
internal fun installIroh(app: Application) {}

private val account = "a".repeat(64)
private val other = "b".repeat(64)
private val id = "0".repeat(32)
private val text = "Hello, שלום, مرحبًا 🌊"
private val changes = AtomicInteger()

private suspend fun ask(op: String, peer: String? = null, owner: String = account,
                        data: JSONObject = JSONObject(), error: String = ""): JSONObject {
    val done = CompletableDeferred<String>()
    data.put("op", op).put("account", owner).put("peer", peer)
    FriendLink.request(data.toString()) { done.complete(it) }
    val reply = JSONObject(withTimeout(4000) { done.await() })
    check(reply.optString("error") == error) { "Unexpected $op result: " + reply.optString("error") }
    return reply
}

private fun wireCases() {
    val frame = FriendWire.encode(id, text)
    check(FriendWire.decode(frame) == id to text)
    check(!FriendWire.receipt(frame).contentEquals(FriendWire.receipt(FriendWire.encode(id, "$text!"))))
    check(!FriendWire.receipt(frame).contentEquals(FriendWire.receipt(FriendWire.encode("1".repeat(32), text))))
    val max = "🌊".repeat(16384)
    check(FriendWire.encode(id, max).size == FriendWire.MAX_FRAME)
    for (bad in listOf("", " ", "\u0000", "\ud800", max + "x")) {
        check(runCatching { FriendWire.encode(id, bad) }.isFailure)
    }
    for (bad in listOf(ByteArray(32), ByteArray(FriendWire.MAX_FRAME + 1),
            id.toByteArray() + 0xff.toByte(), ("?".repeat(32) + text).toByteArray())) {
        check(runCatching { FriendWire.decode(bad) }.isFailure)
    }
}

private suspend fun localEndpoint(secret: ByteArray? = null) = Endpoint.bind(EndpointOptions(
    preset = presetMinimal(), relayMode = RelayMode.disabled(), bindAddr = "127.0.0.1:0",
    secretKey = secret, alpns = listOf(FriendWire.alpn)))

// Enter the same authenticated offer handler as the Android listener. Only
// address discovery is replaced. No test-only entry point ships in the APK.
private suspend fun receive(offer: Incoming): Unit = suspendCoroutineUninterceptedOrReturn { continuation ->
    val type = FriendLink::class.java
    val owner = type.getDeclaredField("active").apply { isAccessible = true }.get(FriendLink)
    type.declaredMethods.single { it.name == "accept" }.apply { isAccessible = true }
        .invoke(FriendLink, owner, offer, continuation)
}

private suspend fun exchange(sender: Endpoint, receiver: Endpoint,
                             transmit: suspend (Connection, String) -> Unit): Boolean = coroutineScope {
    val delivery = async {
        checkNotNull(receiver.acceptNext()).use { offer -> runCatching { receive(offer) } }
    }
    val senderResult = receiver.id().use { destination ->
        val address = receiver.boundSockets().single { it.startsWith("127.0.0.1:") }
        EndpointAddr(destination, null, listOf(address)).use { target ->
            sender.connect(target, FriendWire.alpn).use { conn ->
                runCatching { transmit(conn, destination.toString()) }
            }
        }
    }
    val received = delivery.await()
    if (senderResult.isSuccess) received.getOrThrow()
    senderResult.isSuccess
}

private suspend fun deliver(sender: Endpoint, receiver: Endpoint, message: String = text,
                            messageId: String = id) = exchange(sender, receiver) { conn, peer ->
    FriendWire.transmit(conn, peer, FriendWire.encode(messageId, message)) { true }
}

private suspend fun revokeInFlight(sender: Endpoint, receiver: Endpoint, peer: String) {
    var renewed = false
    val acknowledged = exchange(sender, receiver) { conn, _ ->
        conn.openBi().use { stream ->
            stream.send().use { send ->
                stream.recv().use { recv ->
                    send.writeAll(FriendWire.hello)
                    check(recv.readExact(1u).contentEquals(FriendWire.ready))
                    ask("revoke", peer)
                    ask("allow", peer) // same key and history, different live permission
                    renewed = true
                    val frame = FriendWire.encode("3".repeat(32), "stale")
                    send.writeAll(frame)
                    send.finish()
                    check(recv.readToEnd(33u).contentEquals(FriendWire.receipt(frame)))
                }
            }
        }
    }
    check(renewed && !acknowledged)
}

private suspend fun exercise(sender: Endpoint, receiver: Endpoint) {
    val peer = sender.id().use { it.toString() }
    val self = receiver.id().use { it.toString() }
    check(ask("start", data = JSONObject().put("peers", JSONArray().put(peer))).getString("key") == self)
    // The browser's startup list can drop stale grants, never mint new ones.
    ask("allow", self, error = "invalid")
    ask("allow", "invalid", error = "invalid")
    ask("allow", peer, owner = other, error = "inactive")
    ask("thread", peer, error = "denied")
    ask("send", peer, error = "denied")
    check(!deliver(sender, receiver))
    check(changes.get() == 0)
    ask("allow", peer)
    ask("allow", peer)
    check(changes.get() == 1)
    // Simulate a dropped receipt by delivering the same ID and payload twice.
    // Both must get receipts, but the database and UI change only once.
    check(deliver(sender, receiver))
    check(deliver(sender, receiver))
    check(!deliver(sender, receiver, "other text"))
    ask("send", peer, data = JSONObject().put("id", id).put("text", text), error = "invalid")
    check(changes.get() == 2)
    suspend fun row() = ask("list").getJSONArray("peers").getJSONObject(0)
    suspend fun messages() = ask("thread", peer).getJSONArray("messages")
    check(row().getInt("unread") == 1 && row().getLong("lastInbound") > 0)
    check(messages().length() == 1 && messages().getJSONObject(0).getString("text") == text)
    ask("read", peer)
    ask("read", peer)
    check(row().getInt("unread") == 0 && changes.get() == 3)

    // A write failure after INSERT must roll back, never acknowledge or notify.
    val db = SQLiteDatabase.current
    db.execSQL("CREATE TEMP TRIGGER fail BEFORE UPDATE OF unread ON grants BEGIN SELECT RAISE(ABORT,'fixture'); END")
    val next = "1".repeat(32)
    check(!deliver(sender, receiver, "retry", next))
    check(messages().length() == 1 && row().getInt("unread") == 0 && changes.get() == 3)
    db.execSQL("DROP TRIGGER fail")
    check(deliver(sender, receiver, "retry", next))
    check(messages().length() == 2 && row().getInt("unread") == 1)
    ask("send", peer, data = JSONObject().put("id", "2".repeat(32)).put("text", text), error = "offline")
    check(messages().length() == 2)

    ask("revoke", peer)
    check(!deliver(sender, receiver, "blocked", "2".repeat(32)))
    ask("thread", peer, error = "denied")
    check(ask("list").getJSONArray("peers").length() == 0)
    ask("allow", peer)
    revokeInFlight(sender, receiver, peer)
    check(messages().length() == 2)
    check(ask("start", owner = other).getString("key") != self)
    ask("thread", peer, error = "inactive")
    ask("thread", peer, owner = other, error = "denied")
    ask("allow", peer, owner = other)
    check(ask("thread", peer, owner = other).getJSONArray("messages").length() == 0)
    check(ask("start").getString("key") == self && messages().length() == 2)

    // Force the cursor over a full page and verify exact order at the boundary.
    val ids = (1..49).map { it.toString(16).padStart(32, '0') }
    for (key in ids) check(deliver(sender, receiver, "paging", key))
    val recent = ask("thread", peer)
    val older = ask("thread", peer, data = JSONObject().put("before", recent.getLong("before")))
    fun keys(page: JSONObject) = page.getJSONArray("messages").let { rows ->
        (0 until rows.length()).map { rows.getJSONObject(it).getString("id") }
    }
    check(!older.has("before") && keys(older) + keys(recent) == listOf(id, next) + ids)
    ask("start", data = JSONObject().put("peers", JSONArray()))
    ask("stop")
    ask("start")
    ask("thread", peer, error = "denied")
    ask("stop")
    ask("list", error = "inactive")
}

fun main(args: Array<String>) = runBlocking {
    SQLiteDatabase.command = args
    FriendLink.init(Application()) { changes.incrementAndGet() }
    wireCases()
    ask("start")
    val db = SQLiteDatabase.current
    val seed = db.rawQuery("SELECT secret FROM identity WHERE account=?", arrayOf(account)).use {
        check(it.moveToFirst()); it.getBlob(0)
    }
    try { withTimeout(25000) {
        localEndpoint().use { sender ->
            localEndpoint(seed).use { receiver ->
                try { exercise(sender, receiver) }
                finally { receiver.shutdown(); sender.shutdown() }
            }
        }
    } } finally { db.close() }
    println("FriendLink Iroh loopback, receipts, rollback, retries, grants and SQLite account isolation passed")
}
