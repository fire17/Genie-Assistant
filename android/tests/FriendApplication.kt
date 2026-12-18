package android.app

import android.net.ConnectivityManager
import java.io.File

class Application {
    val noBackupFilesDir = File(".")
    fun getSystemService(type: Class<ConnectivityManager>) = ConnectivityManager()
}
