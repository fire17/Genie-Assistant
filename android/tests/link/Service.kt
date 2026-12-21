package android.app

import android.content.Context
import android.content.Intent
import android.os.IBinder

open class Application : Context() {
    companion object { fun getProcessName() = "io.akeyo.genie.qa" }
    open fun onCreate() {}
}

abstract class Service : Context() {
    companion object {
        const val START_NOT_STICKY = 2
        const val START_STICKY = 1
        const val STOP_FOREGROUND_REMOVE = 1
    }
    abstract fun onBind(intent: Intent): IBinder?
    abstract fun onStartCommand(intent: Intent?, flags: Int, id: Int): Int
    open fun onDestroy() {}
    fun stopSelf() {}
    fun startForeground(id: Int, notification: Notification, kind: Int) {}
    fun stopForeground(flags: Int) {}
}

class NotificationManager {
    companion object { const val IMPORTANCE_LOW = 2 }
    fun createNotificationChannel(channel: NotificationChannel) {}
}
class NotificationChannel(id: String, title: String, priority: Int)
class PendingIntent {
    companion object {
        const val FLAG_IMMUTABLE = 1
        lateinit var stop: Intent
        @JvmStatic fun getService(c: Context, id: Int, intent: Intent, flags: Int): PendingIntent {
            stop = intent
            return PendingIntent()
        }
        @JvmStatic fun getActivity(c: Context, id: Int, intent: Intent, flags: Int) = PendingIntent()
    }
}
class Notification {
    companion object { const val CATEGORY_SERVICE = "service" }
    class Action { class Builder(icon: Int, text: String, intent: PendingIntent) { fun build() = Action() } }
    class Builder(c: Context, channel: String) {
        fun setSmallIcon(icon: Int) = this
        fun setContentTitle(s: String) = this
        fun setContentText(s: String) = this
        fun setContentIntent(intent: PendingIntent) = this
        fun setCategory(s: String) = this
        fun setLocalOnly(v: Boolean) = this
        fun setOngoing(v: Boolean) = this
        fun setShowWhen(v: Boolean) = this
        fun setOnlyAlertOnce(v: Boolean) = this
        fun addAction(action: Action) = this
        fun build() = Notification()
    }
}
