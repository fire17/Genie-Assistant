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

/** Android keeps the selected assistant process bound even after its activity goes away. */
class GenieApp : Application() {
    override fun onCreate() {
        super.onCreate()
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
    private var installed = false
    private var network: Network? = null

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
        job = scope.launch {
            previous?.join()
            var backoff = 1000L
            while (isActive) {
                try {
                    val data = PhoneLink(app).credentials().optJSONObject("link")
                    ensureActive()
                    if (data == null) { phase = "legacy"; break }
                    val secret = data.getString("secret")
                    val owner = data.getString("owner")
                    require(secret.matches(Regex("[a-f0-9]{64}")) && owner.matches(Regex("[a-f0-9]{64}")))
                    if (!installed) {
                        IrohAndroid.installAndroidContext(app)
                        installed = true
                    }
                    val key = secret.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
                    val peer = Presence(key,owner,::response)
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
            health = state to fault
    }
    private fun response(): ByteArray {
        if (!sharing()) return "online".toByteArray()
        val selected = VoiceInteractionService.isActiveService(app,ComponentName(app,app.packageName+".Assistant"))
        val (state,fault) = health
        return JSONObject().put("state",state).put("fault",fault).put("assistant",selected).toString().toByteArray()
    }
}
