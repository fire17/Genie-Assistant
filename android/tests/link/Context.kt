package android.content

import android.app.NotificationManager
import android.net.ConnectivityManager
import java.util.concurrent.ConcurrentHashMap

class ComponentName(context: Context, name: String)
class Intent(context: Context, type: Class<*>) {
    companion object {
        const val ACTION_BOOT_COMPLETED = "boot"
        const val ACTION_MY_PACKAGE_REPLACED = "replace"
    }
    private var action = ""
    fun getAction() = action
    fun setAction(name: String) = apply { action = name }
}
abstract class BroadcastReceiver { abstract fun onReceive(context: Context, intent: Intent) }

class SharedPreferences {
    val values = ConcurrentHashMap<String, Any>()
    fun contains(key: String) = key in values.keys
    fun getString(key: String, default: String?) = values[key] as? String ?: default
    fun getBoolean(key: String, default: Boolean) = values[key] as? Boolean ?: default
    fun edit() = this
    fun putBoolean(key: String, value: Boolean) = apply { values[key] = value }
    fun apply() {}
}

open class Context {
    companion object {
        const val MODE_PRIVATE = 0
        val prefs = SharedPreferences()
        val network = ConnectivityManager()
        var starts = 0
        var stops = 0
    }
    val applicationContext get() = this
    val packageName = "io.akeyo.genie.qa"
    fun getSharedPreferences(name: String, mode: Int): SharedPreferences {
        check(name == "phone.link")
        return prefs
    }
    fun <T> getSystemService(type: Class<T>): T =
        type.cast(if (type == ConnectivityManager::class.java) network else NotificationManager())
    fun startForegroundService(intent: Intent) { starts++ }
    fun stopService(intent: Intent) { stops++ }
}
