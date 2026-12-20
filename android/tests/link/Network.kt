package android.net

class Network

class ConnectivityManager {
    var activeNetwork: Network? = Network()
    var callback: NetworkCallback? = null
    var registrations = 0
    var removals = 0
    open class NetworkCallback {
        open fun onAvailable(n: Network) {}
        open fun onLost(n: Network) {}
    }
    fun registerDefaultNetworkCallback(value: NetworkCallback) {
        check(callback == null)
        registrations++
        callback = value
    }
    fun unregisterNetworkCallback(value: NetworkCallback) {
        check(callback === value)
        removals++
        callback = null
    }
}
