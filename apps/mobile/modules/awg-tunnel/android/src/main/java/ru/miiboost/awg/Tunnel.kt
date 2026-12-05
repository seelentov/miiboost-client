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
  @Volatile private var appContext: Context? = null
  private var upSince = 0L

  override fun getName() = "miiboost"

  override fun onStateChange(newState: AwgTunnelIface.State) {
    state = newState
    appContext?.let { syncNotification(it) }
    listener?.invoke(newState == AwgTunnelIface.State.UP)
  }

  private fun syncNotification(context: Context) {
    if (state == AwgTunnelIface.State.UP) {
      if (upSince == 0L) upSince = System.currentTimeMillis()
      StatusNotification.show(context, upSince)
    } else {
      upSince = 0L
      StatusNotification.hide(context)
    }
  }

  @Synchronized
  fun backend(context: Context): GoBackend {
    appContext = context.applicationContext
    return backend ?: GoBackend(context.applicationContext).also { backend = it }
  }

  fun up(context: Context, configText: String) {
    val config = Config.parse(BufferedReader(StringReader(withOwnAppExcluded(configText, context.packageName))))
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_CONFIG, configText).apply()
    state = backend(context).setState(this, AwgTunnelIface.State.UP, config)
    syncNotification(context.applicationContext)
  }

  fun down(context: Context) {
    state = backend(context).setState(this, AwgTunnelIface.State.DOWN, null)
    syncNotification(context.applicationContext)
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

  /**
   * The app's own requests (login, subscription, support) bypass the tunnel, so the app can still
   * reach miiboost.ru and explain the problem when the tunnel is up but gets no handshake.
   */
  internal fun withOwnAppExcluded(conf: String, pkg: String): String =
    if (conf.lines().any { it.trim().startsWith("ExcludedApplications", ignoreCase = true) || it.trim().startsWith("IncludedApplications", ignoreCase = true) }) conf
    else conf.replaceFirst(Regex("(?im)^\\[Interface\\]\\s*$"), "[Interface]\nExcludedApplications = $pkg")
}
