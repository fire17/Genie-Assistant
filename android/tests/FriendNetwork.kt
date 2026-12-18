package android.net

class Network

// Keep Android discovery and reconnects offline. The test explicitly opens
// two loopback peers with relay mode disabled.
class ConnectivityManager {
    val activeNetwork: Network? = null
    open class NetworkCallback {
        open fun onAvailable(n: Network) {}
        open fun onLost(n: Network) {}
    }
    fun registerDefaultNetworkCallback(callback: NetworkCallback) {}
    fun unregisterNetworkCallback(callback: NetworkCallback) {}
}
