package ru.miiboost.awg

import android.content.Context
import android.util.Log
import org.amnezia.awg.backend.GoBackend
import org.amnezia.awg.backend.Tunnel as AwgTunnelIface
import org.amnezia.awg.config.Config
import java.io.BufferedReader
import java.io.StringReader

/**
 * One AmneziaWG tunnel for the whole process. The last config is kept in private app storage so
 * Android's "Always-on VPN" can bring the tunnel up after a reboot without opening the app.
 */
object Tunnel : AwgTunnelIface {
  private const val TAG = "Miiboost/Tunnel"
  private const val PREFS = "awg_tunnel"
  private const val KEY_CONFIG = "config"

  @Volatile private var backend: GoBackend? = null
  @Volatile var state: AwgTunnelIface.State = AwgTunnelIface.State.DOWN
    private set
  var listener: ((Boolean) -> Unit)? = null

  override fun getName() = "miiboost"

  override fun onStateChange(newState: AwgTunnelIface.State) {
    state = newState
    listener?.invoke(newState == AwgTunnelIface.State.UP)
  }

  @Synchronized
  fun backend(context: Context): GoBackend =
    backend ?: GoBackend(context.applicationContext).also { backend = it }

  fun up(context: Context, configText: String) {
    val config = Config.parse(BufferedReader(StringReader(configText)))
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_CONFIG, configText).apply()
    state = backend(context).setState(this, AwgTunnelIface.State.UP, config)
  }

  fun down(context: Context) {
    state = backend(context).setState(this, AwgTunnelIface.State.DOWN, null)
  }

  /** Forget the saved config (logout), so Always-on can't reconnect to an old account. */
  fun forget(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_CONFIG).apply()
  }

  fun upFromSaved(context: Context) {
    val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_CONFIG, null) ?: return
    try {
      up(context, saved)
    } catch (e: Exception) {
      Log.e(TAG, "always-on start failed", e)
    }
  }
}
