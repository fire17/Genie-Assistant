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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
        // The remote login page never shares the assistant, chats or link service.
        if (Application.getProcessName().endsWith(":meta_login")) return
        DebugStory.init(this)
        AgentInbox.start(this)
        CompanionLink.start(this)
    }
}

object CompanionLink {
    private const val BACKGROUND = "keepConnected"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var app: Application
    private val settings by lazy { app.getSharedPreferences("phone.link",Context.MODE_PRIVATE) }
    @Volatile private var listener: Presence? = null
    @Volatile private var diagnosticsUntil = 0L
    @Volatile private var health = "idle" to ""
    @Volatile private var phase = "offline"
    private val visibleHosts = mutableSetOf<Int>()
    private val transport = Mutex()
    private var job: Job? = null
    private var network: Network? = null
    private var watcher: ConnectivityManager.NetworkCallback? = null
    private val connectivity by lazy { app.getSystemService(ConnectivityManager::class.java) }

    fun start(context: Application) {
        app = context
        reconnect()
    }

    @JvmStatic fun backgroundEnabled() =
        settings.getBoolean(BACKGROUND, StoryClock.testBuild(app.packageName))

    // Share one monitor across Java entry points, Android callbacks and the
    // worker publishing a new listener. No socket/Keystore I/O under it.
    @JvmStatic fun background(on: Boolean) = synchronized(this) {
        settings.edit().putBoolean(BACKGROUND,on).apply()
        refresh()
    }

    // Chat, assistant and tool windows can overlap. A bound assistant service
    // by itself is not a visible surface or consent to a background connection.
    @JvmStatic fun visible(host: Int, shown: Boolean) = synchronized(this) {
        val wasEmpty = visibleHosts.isEmpty()
        if (shown) visibleHosts.add(host) else visibleHosts.remove(host)
        if (wasEmpty != visibleHosts.isEmpty()) refresh()
    }

    private fun watch() {
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) = change(this,n)
            override fun onLost(n: Network) { synchronized(this@CompanionLink) {
                if (network == n) change(this,null)
            } }
        }
        // Register first so a network disappearing during setup cannot leave
        // an obsolete default network retrying indefinitely while offline.
        runCatching { connectivity.registerDefaultNetworkCallback(callback) }.onSuccess {
            watcher = callback
            network = runCatching { connectivity.activeNetwork }.getOrNull()
        }
    }

    @Synchronized private fun change(source: ConnectivityManager.NetworkCallback, n: Network?) {
        if (watcher !== source || network == n) return
        network = n
        refresh(force = true)
    }

    @JvmStatic fun reconnect() = synchronized(this) { refresh(force = true) }

    private fun refresh(force: Boolean = false) {
        val paired = settings.contains("box") && !settings.getString("alias",null).isNullOrEmpty()
        val paused = paired && settings.getBoolean("paused",false)
        if (!paired || paused || (visibleHosts.isEmpty() && !backgroundEnabled())) {
            val previous = watcher
            watcher = null
            network = null
            job?.cancel()
            job = null
            listener = null
            phase = if (paused) "paused" else "offline"
            if (!paired || paused) diagnosticsUntil = 0
            if (previous != null) runCatching { connectivity.unregisterNetworkCallback(previous) }
            return
        }
        if (!force && job != null) return
        if (watcher == null) watch()
        job?.cancel()
        job = null
        listener = null
        phase = "waiting"
        // Don't wake every 30 seconds while offline. The registered callback
        // restarts this same listener when Android supplies a default network.
        if (watcher != null && network == null) return
        job = scope.launch {
            // A second network change can cancel a job still waiting on its
            // predecessor. Hold the gate through Presence's full shutdown.
            transport.withLock { listen() }
        }
    }

    private fun CoroutineScope.publish(state: String, peer: Presence? = null) =
        synchronized(this@CompanionLink) {
            ensureActive()
            listener = peer
            phase = state
        }

    private suspend fun CoroutineScope.listen() {
        var backoff = 1000L
        while (isActive) {
            try {
                val pinnedAlias = settings.getString("alias",null) ?: break
                val data = PhoneLink(app).credentials().optJSONObject("link")
                ensureActive()
                if (data == null) { publish("legacy"); break }
                val secret = data.getString("secret")
                val owner = data.getString("owner")
                require(secret.matches(Regex("[a-f0-9]{64}")) && owner.matches(Regex("[a-f0-9]{64}")))
                installIroh(app)
                val key = secret.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
                val peer = Presence(key,owner,{
                    isActive && settings.getString("alias",null)==pinnedAlias && !settings.getBoolean("paused",false)
                }) { requested ->
                    // Discard late callbacks from a disconnected or replaced peer.
                    require(isActive && settings.getString("alias",null) == pinnedAlias)
                    response(requested)
                }
                publish("waiting",peer)
                peer.listen()
            } catch (e: Exception) {
                publish("retry")
            } catch (e: LinkageError) {
                publish("unavailable"); break
            } finally {
                if (isActive) listener = null
            }
            delay(backoff)
            backoff = minOf(30000L,backoff*2)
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
