package io.akeyo.genie.qa

import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.SystemClock
import android.service.voice.VoiceInteractionService
import computer.iroh.IrohAndroid
import kotlinx.coroutines.*
import org.json.JSONObject

private var irohReady = false

@Synchronized internal fun installIroh(app: Application) {
    if (!irohReady) {
        IrohAndroid.installAndroidContext(app)
        irohReady = true
    }
}

// Keep the native transport independent of any Activity or WebView lifetime.
private val mainHandler by lazy { android.os.Handler(android.os.Looper.getMainLooper()) }
@Volatile private var agentCallback: Runnable? = null
fun onAgentInbound(callback: Runnable) { agentCallback = callback }
internal fun agentInbound() { agentCallback?.let { mainHandler.post(it) } }

/** Android keeps the selected assistant process bound even after its activity goes away. */
class GenieApp : Application() {
    override fun onCreate() {
        super.onCreate()
        if (android.os.Process.isIsolated()) return
        DebugStory.init(this)
        AgentInbox.start(this)
        CompanionLink.start(this)
    }
}

object CompanionLink {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var app: Application
    private val settings by lazy { app.getSharedPreferences("phone.link",Context.MODE_PRIVATE) }
    @Volatile private var listener: Presence? = null
    @Volatile private var diagnosticsUntil = 0L
    @Volatile private var health = "idle" to ""
    @Volatile private var phase = "offline"
    private var job: Job? = null
    private var network: Network? = null
    private var watchingNetwork = false

    fun start(context: Application) {
        app = context
        // A default network change can invalidate UDP sockets without ever closing them.
        val cm = app.getSystemService(ConnectivityManager::class.java)
        runCatching {
            network = cm.activeNetwork
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(n: Network) = change(n)
                override fun onLost(n: Network) { synchronized(this@CompanionLink) {
                    if (n == network) change(null)
                } }
            })
            watchingNetwork = true
        }
        reconnect()
    }
    @Synchronized private fun change(n: Network?) {
        if (network == n) return
        network = n
        reconnect()
    }
    @JvmStatic @Synchronized fun reconnect() {
        val previous = job
        previous?.cancel()
        listener = null
        phase = when {
            !settings.contains("box") -> "offline"
            settings.getBoolean("paused",false) -> "paused"
            else -> "waiting"
        }
        if (phase != "waiting") { diagnosticsUntil = 0; return }
        // Don't wake every 30 seconds while offline. The registered callback
        // restarts this same listener when Android supplies a default network.
        if (watchingNetwork && network == null) return
        job = scope.launch {
            previous?.join()
            var backoff = 1000L
            while (isActive) {
                try {
                    val pinnedAlias = settings.getString("alias",null) ?: break
                    val data = PhoneLink(app).credentials().optJSONObject("link")
                    ensureActive()
                    if (data == null) { phase = "legacy"; break }
                    val secret = data.getString("secret")
                    val owner = data.getString("owner")
                    require(secret.matches(Regex("[a-f0-9]{64}")) && owner.matches(Regex("[a-f0-9]{64}")))
                    installIroh(app)
                    val key = secret.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
                    val peer = Presence(key,owner) { requested ->
                        // Discard late callbacks from a disconnected or replaced peer.
                        require(isActive && settings.getString("alias",null) == pinnedAlias)
                        response(requested)
                    }
                    ensureActive()
                    listener = peer
                    phase = "waiting"
                    peer.listen()
                } catch (e: Exception) {
                    ensureActive()
                    phase = "retry"
                } catch (e: LinkageError) {
                    ensureActive(); phase = "unavailable"; break
                } finally {
                    if (isActive) listener = null
                }
                delay(backoff)
                backoff = minOf(30000L,backoff*2)
            }
        }
    }

    @JvmStatic fun status() = if (listener?.online()==true) "online" else phase
    @JvmStatic fun pause(value: Boolean) {
        DebugStory.pause(value)
        settings.edit().putBoolean("paused",value).apply()
        reconnect()
    }
    @JvmStatic fun share(value: Boolean) {
        diagnosticsUntil = if (value) SystemClock.elapsedRealtime()+900000L else 0
    }
    @JvmStatic fun sharing() = diagnosticsUntil > SystemClock.elapsedRealtime()
    @JvmStatic fun update(state:String, fault:String) {
        if (state in setOf("idle","connecting","listening","responding","error") &&
            fault in setOf("","mic","connection","service","pair","auth","model","configuration","unavailable","timeout"))
        {
            if (health == (state to fault)) return
            health = state to fault
            DebugStory.event(when(state) {
                "connecting" -> "call_connect"
                "listening" -> "call_listen"
                "responding" -> "call_speak"
                "error" -> "call_error"
                else -> "call_end"
            })
            if (fault.isNotEmpty() && fault != "pair") DebugStory.event(fault)
        }
    }
    private fun response(requested: Boolean): ByteArray {
        val result=JSONObject()
        if (sharing()) {
            val selected = VoiceInteractionService.isActiveService(app,ComponentName(app,app.packageName+".Assistant"))
            val (state,fault) = health
            result.put("state",state).put("fault",fault).put("assistant",selected)
        }
        runCatching { DebugStory.append(result, requested) }
        return if (result.length()==0) "online".toByteArray() else result.toString().toByteArray()
    }
}
