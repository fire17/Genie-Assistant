package io.akeyo.genie.qa

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.Network
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONObject

// No Android device, credentials, clocks, sockets, voice session or Iroh.
object AgentInbox { fun start(app: GenieApp) {} }
object DebugStory {
    var paused = false
    fun pause(value: Boolean) { paused = value }
    fun init(app: GenieApp) {}
    fun append(result: JSONObject, requested: Boolean) {}
    fun event(name: String) {}
}
object ChatShortcut { @JvmStatic fun intent(context: Context) = Intent(context, GenieApp::class.java) }
class PhoneLink(app: Context) {
    companion object { val reads = AtomicInteger() }
    fun credentials(): JSONObject {
        reads.incrementAndGet()
        return JSONObject()
    }
}

class Presence(key: ByteArray, owner: String, current: () -> Boolean, val reply: (Boolean) -> ByteArray) {
    companion object {
        val starts = Channel<Presence>(Channel.UNLIMITED)
        val live = AtomicInteger()
        val peak = AtomicInteger()
    }
    val closing = CompletableDeferred<Unit>()
    val closed = CompletableDeferred<Unit>()
    var hold: CompletableDeferred<Unit>? = null
    fun online() = !closing.isCompleted
    suspend fun listen() {
        peak.accumulateAndGet(live.incrementAndGet(), ::maxOf)
        try {
            starts.send(this)
            awaitCancellation()
        } finally {
            closing.complete(Unit)
            withContext(NonCancellable) { hold?.await() }
            live.decrementAndGet()
            closed.complete(Unit)
        }
    }
}

private suspend fun opened(): Presence = Presence.starts.receive().also {
    check(CompanionLink.status() == "online")
    check(it.reply(false).decodeToString() == "online")
}

fun main(args: Array<String>) = runBlocking {
    withTimeout(8000) {
        val app = GenieApp()
        val prefs = Context.prefs.values
        val net = Context.network
        val service = GenieLinkService()
        val restore = GenieLinkService.Restore()
        val boot = Intent(app, service.javaClass).setAction(Intent.ACTION_BOOT_COMPLETED)
        // Start each restored preference case in its own JVM so no listener,
        // visibility or preferences can survive from the other cases.
        val start = args.single()
        if (start != "fresh") {
            prefs["alias"] = "fixture"
            prefs["box"] = "paired"
            if (start == "paused") prefs["paused"] = true
            if (start == "opt-out") prefs["keepConnected"] = false
            app.onCreate()
            restore.onReceive(app, boot)
            if (start == "enabled") {
                val restored = opened()
                check(net.registrations == 1 && Context.starts == 1)
                CompanionLink.pause(true)
                restored.closed.await()
            } else {
                check(net.registrations == 0 && Context.starts == 0 && PhoneLink.reads.get() == 0)
                check(CompanionLink.status() == if (start == "paused") "paused" else "offline")
            }
            println("Link process restore passed: $start")
            return@withTimeout
        }
        app.onCreate()
        restore.onReceive(app, boot)
        check(net.registrations == 0 && Context.starts == 0)

        // A fresh QA pairing enables background connectivity. No key reads
        // while offline. Boot and automatic service restart keep that choice.
        net.activeNetwork = null
        prefs["alias"] = "fixture"
        prefs["box"] = "paired"
        CompanionLink.reconnect()
        restore.onReceive(app, boot)
        check(net.registrations == 1 && Context.starts == 1 && PhoneLink.reads.get() == 0)
        check(service.onStartCommand(null, 0, 1) == Service.START_STICKY)
        check(GenieLinkService.state(app) == "on")
        val initial = checkNotNull(net.callback)
        val wifi = Network()
        net.activeNetwork = wifi
        initial.onAvailable(wifi)
        val first = opened()
        CompanionLink.visible(1, true)
        CompanionLink.visible(1, false)
        initial.onAvailable(wifi)
        initial.onLost(Network())
        check(!first.closing.isCompleted && net.registrations == 1)

        // Actual notification action with Genie in the background.
        check(service.onStartCommand(PendingIntent.stop, 0, 2) == Service.START_NOT_STICKY)
        first.closed.await()
        service.onDestroy()
        check(Context.stops == 1 && net.callback == null && net.removals == 1)
        check(prefs["keepConnected"] == false && prefs["box"] == "paired" && !DebugStory.paused)
        restore.onReceive(app, boot)
        CompanionLink.reconnect()
        initial.onAvailable(Network())
        check(Context.starts == 1 && net.callback == null && CompanionLink.status() == "offline")
        check(runCatching { first.reply(false) }.isFailure)

        // Chat and an active assistant window overlap. Leaving only one of
        // them must preserve connectivity, and an old callback cannot rebind.
        CompanionLink.visible(1, true)
        val visible = opened()
        val current = checkNotNull(net.callback)
        check(current !== initial)
        initial.onLost(wifi)
        initial.onAvailable(Network())
        CompanionLink.visible(2, true)
        CompanionLink.visible(1, false)
        GenieLinkService.choose(app, true)
        check(service.onStartCommand(null, 0, 3) == Service.START_STICKY)
        GenieLinkService.choose(app, false)
        service.onDestroy()
        check(!visible.closing.isCompleted && CompanionLink.status() == "online")
        CompanionLink.visible(2, false)
        visible.closed.await()
        check(net.callback == null && CompanionLink.status() == "offline")

        // Pause takes priority over either setting. Preserve the background
        // preference and allow the existing pairing to resume without a code.
        CompanionLink.visible(1, true)
        val active = opened()
        GenieLinkService.choose(app, true)
        CompanionLink.pause(true)
        active.closed.await()
        check(net.callback == null && CompanionLink.status() == "paused")
        check(GenieLinkService.state(app) == "paused" && DebugStory.paused)
        CompanionLink.visible(1, false)
        CompanionLink.pause(false)
        val original = opened()

        // Simulate a slow endpoint shutdown. B is superseded by C before A
        // exits. Neither B nor C may bind or re-read credentials during cleanup.
        val callback = checkNotNull(net.callback)
        val release = CompletableDeferred<Unit>()
        original.hold = release
        callback.onAvailable(Network())
        original.closing.await()
        callback.onAvailable(Network())
        check(withTimeoutOrNull(150) { Presence.starts.receive() } == null)
        check(PhoneLink.reads.get() == 4)
        release.complete(Unit)
        val latest = opened()
        check(Presence.peak.get() == 1)
        callback.onLost(wifi)
        check(!latest.closing.isCompleted)
        val cellular = Network()
        callback.onAvailable(cellular)
        latest.closed.await()
        val connected = opened()
        callback.onLost(cellular)
        connected.closed.await()
        check(CompanionLink.status() == "waiting" && net.callback === callback)
        callback.onAvailable(wifi)
        val restored = opened()

        prefs.clear()
        CompanionLink.reconnect()
        restored.closed.await()
        callback.onAvailable(Network())
        check(net.callback == null && net.registrations == net.removals)
        check(Presence.live.get() == 0 && CompanionLink.status() == "offline")
        check(PhoneLink.reads.get() == 7 && Presence.starts.tryReceive().isFailure)
        println("Link lifecycle passed: QA defaults, offline, opt-out, overlapping windows, pause, handoffs, unlink")
    }
}
