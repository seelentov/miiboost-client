package ru.miiboost.awg

import android.content.Context
import android.util.Log
import org.amnezia.awg.backend.GoBackend
import org.amnezia.awg.backend.Tunnel as AwgTunnelIface
import org.amnezia.awg.config.Config
import ru.miiboost.xray.xraybridge.Xraybridge
import java.io.BufferedReader
import java.io.StringReader
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * One tunnel for the whole process: AmneziaWG, or the VLESS fallback ([XrayVpnService]) when AWG gets no
 * handshake (mobile whitelists let only TCP to known hosts through). The last config is kept in private app storage so
 * Android's "Always-on VPN" can bring the tunnel up after a reboot without opening the app.
 */
object Tunnel : AwgTunnelIface {
  private const val AWG_SERVICE = "org.amnezia.awg.backend.GoBackend\$VpnService"
  private const val TAG = "Miiboost/Tunnel"
  private const val PREFS = "awg_tunnel"
  private const val KEY_CONFIG = "config"
  private const val KEY_VLESS = "vless"
  private const val KEY_SPLIT_MODE = "split_mode"
  private const val KEY_SPLIT_APPS = "split_apps"
  private const val KEY_SITES_MODE = "sites_mode"
  private const val KEY_SITES = "sites"
  private const val NO_HANDSHAKE_MS = 15_000L
  private const val STALE_HANDSHAKE_MS = 200_000L // PersistentKeepalive 25 s re-handshakes every 2 min
  private const val PROBE_EVERY_MS = 15_000L
  private const val PROBE_URL = "https://www.gstatic.com/generate_204"

  enum class Via { AWG, VLESS }
  @Volatile var via = Via.AWG
    private set
  /** VLESS mode: the last time a request through the tunnel went through (stands in for the AWG handshake). */
  @Volatile var lastProbeOkMs = 0L
    private set
  private val watchdog = Executors.newSingleThreadScheduledExecutor()
  @Volatile private var awgUpAt = 0L
  @Volatile private var lastProbeAt = 0L

  @Volatile private var backend: GoBackend? = null
  @Volatile var state: AwgTunnelIface.State = AwgTunnelIface.State.DOWN
    private set
  var listener: ((Boolean) -> Unit)? = null
  @Volatile private var appContext: Context? = null
  private var upSince = 0L

  override fun getName() = "miiboost"

  override fun onStateChange(newState: AwgTunnelIface.State) {
    if (via == Via.VLESS) return // AWG going down after the switch is not a disconnect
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

  /** [vless] = the slot's Xray config for the fallback; empty keeps the saved one (the server was unreachable). */
  @Synchronized
  fun up(context: Context, configText: String, vless: String = "") {
    val (mode, picked) = split(context)
    val apps = usableApps(context, picked)
    val (sitesMode, sites) = sites(context)
    val hosts = if (sitesMode == "off") emptyList() else Sites.resolve(sites)
    val conf = Sites.apply(withSplit(withoutDeadIpv6(configText), context.packageName, mode, apps), sitesMode, hosts)
    val config = Config.parse(BufferedReader(StringReader(conf)))
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_CONFIG, configText)
    if (vless.isNotEmpty()) prefs.putString(KEY_VLESS, vless)
    prefs.apply()
    if (via == Via.VLESS) XrayVpnService.stop()
    else if (state == AwgTunnelIface.State.UP) restartGap(context)
    via = Via.AWG
    awgUpAt = System.currentTimeMillis()
    state = backend(context).setState(this, AwgTunnelIface.State.UP, config)
    syncNotification(context.applicationContext)
    startWatchdog(context.applicationContext)
  }

  /**
   * GoBackend brings a running tunnel UP again by going DOWN (stopSelf on its VpnService) and reusing that same
   * service at once; the service's late onDestroy then turns the new tunnel off. Go down and let it die first.
   */
  private fun restartGap(context: Context) {
    state = backend(context).setState(this, AwgTunnelIface.State.DOWN, null)
    val am = context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
    val until = System.currentTimeMillis() + 3_000
    @Suppress("DEPRECATION") // still lists the caller's own services
    while (System.currentTimeMillis() < until &&
      am.getRunningServices(100).any { it.service.packageName == context.packageName && it.service.className == AWG_SERVICE }
    ) Thread.sleep(50)
  }

  @Synchronized
  fun down(context: Context) {
    awgUpAt = 0L
    if (via == Via.VLESS) {
      XrayVpnService.stop()
      via = Via.AWG
      state = AwgTunnelIface.State.DOWN
      listener?.invoke(false)
    } else {
      state = backend(context).setState(this, AwgTunnelIface.State.DOWN, null)
    }
    syncNotification(context.applicationContext)
  }

  fun awgHandshakeMs(context: Context): Long {
    val stats = backend(context).getStatistics(this)
    return stats.peers().maxOfOrNull { stats.peer(it)?.latestHandshakeEpochMillis() ?: 0L } ?: 0L
  }

  private var watching = false

  @Synchronized
  private fun startWatchdog(context: Context) {
    if (watching) return
    watching = true
    watchdog.scheduleWithFixedDelay({ tick(context) }, 5, 5, TimeUnit.SECONDS)
  }

  private fun tick(context: Context) {
    try {
      val now = System.currentTimeMillis()
      if (via == Via.VLESS) {
        if (state == AwgTunnelIface.State.UP && now - lastProbeAt >= PROBE_EVERY_MS) {
          lastProbeAt = now
          if (runCatching { XrayVpnService.onXray { Xraybridge.check(PROBE_URL, 10_000) } }.isSuccess) lastProbeOkMs = System.currentTimeMillis()
        }
        return
      }
      if (state != AwgTunnelIface.State.UP || awgUpAt == 0L) return
      val hs = awgHandshakeMs(context)
      val dead = if (hs == 0L) now - awgUpAt > NO_HANDSHAKE_MS else now - hs > STALE_HANDSHAKE_MS
      if (dead) switchToVless(context)
    } catch (e: Exception) {
      Log.e(TAG, "watchdog", e)
    }
  }

  // shortcut: stays on VLESS until the next connect (no switching back to AWG), fine while whitelists are rare
  @Synchronized
  private fun switchToVless(context: Context) {
    val vless = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_VLESS, null) ?: return
    Log.i(TAG, "no AWG handshake, switching to VLESS")
    via = Via.VLESS
    lastProbeOkMs = 0L
    lastProbeAt = 0L
    // Xray's VpnService takes over the interface first (the app is still "foreground" while AWG's is bound)
    XrayVpnService.start(context, vless)
  }

  internal fun xrayStarted(context: Context) {
    runCatching { backend(context).setState(this, AwgTunnelIface.State.DOWN, null) }
    state = AwgTunnelIface.State.UP
    syncNotification(context)
    listener?.invoke(true)
  }

  internal fun xrayFailed(context: Context) {
    if (via != Via.VLESS) return
    via = Via.AWG
    awgUpAt = 0L
    state = AwgTunnelIface.State.DOWN
    syncNotification(context)
    listener?.invoke(false)
  }

  /** Forget the saved config (logout), so Always-on can't reconnect to an old account. */
  fun forget(context: Context) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_CONFIG).remove(KEY_VLESS).apply()
  }

  fun upFromSaved(context: Context) {
    val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_CONFIG, null) ?: return
    try {
      up(context, saved)
    } catch (e: Exception) {
      Log.e(TAG, "always-on start failed", e)
    }
  }

  /** Split tunneling by app (like AmneziaVPN): "off", "except" (these apps bypass the VPN) or "only" (only these use it). */
  fun split(context: Context): Pair<String, List<String>> {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val apps = p.getString(KEY_SPLIT_APPS, "").orEmpty().split(',').filter { it.isNotBlank() }
    return (p.getString(KEY_SPLIT_MODE, "off") ?: "off") to apps
  }

  /**
   * Picked apps Android accepts per app: still installed, and with their own uid. System apps such as
   * «Настройки» share uid 1000 (system_server); an "only" list with it kills the tunnel right after it comes up.
   */
  fun usableApps(context: Context, picked: List<String>): List<String> = picked.filter {
    runCatching { context.packageManager.getApplicationInfo(it, 0).uid >= android.os.Process.FIRST_APPLICATION_UID }.getOrDefault(false)
  }

  /** Split tunneling by site: "off", "except" (these sites bypass the VPN) or "only" (only these use it). */
  fun sites(context: Context): Pair<String, List<String>> {
    val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val sites = p.getString(KEY_SITES, "").orEmpty().split(',').filter { it.isNotBlank() }
    return (p.getString(KEY_SITES_MODE, "off") ?: "off") to sites
  }

  fun setSites(context: Context, mode: String, sites: List<String>) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_SITES_MODE, mode).putString(KEY_SITES, sites.joinToString(",")).apply()
    if (state == AwgTunnelIface.State.UP) upFromSaved(context)
  }

  /** Saves the choice; a running tunnel is brought up again with it (a second or two without VPN). */
  fun setSplit(context: Context, mode: String, apps: List<String>) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_SPLIT_MODE, mode).putString(KEY_SPLIT_APPS, apps.joinToString(",")).apply()
    if (state == AwgTunnelIface.State.UP) upFromSaved(context)
  }

  /**
   * The app's own requests (login, subscription, support) always bypass the tunnel, so the app can still
   * reach miiboost.ru and explain the problem when the tunnel is up but gets no handshake. A config that
   * already names apps (a VIP's own .conf) is left as it is.
   */
  internal fun withSplit(conf: String, pkg: String, mode: String, apps: List<String>): String {
    if (conf.lines().any { it.trim().startsWith("ExcludedApplications", ignoreCase = true) || it.trim().startsWith("IncludedApplications", ignoreCase = true) }) return conf
    val others = apps.filter { it != pkg }
    // "only" leaves our app out simply by not listing it; WireGuard can't take both lists at once
    val line = if (mode == "only" && others.isNotEmpty()) "IncludedApplications = " + others.joinToString(", ")
    else "ExcludedApplications = " + (listOf(pkg) + if (mode == "except") others else emptyList()).joinToString(", ")
    return conf.replaceFirst(Regex("(?im)^\\[Interface\\]\\s*$"), "[Interface]\n" + line)
  }

  /**
   * Our configs route ::/0 into the tunnel but give it no IPv6 address, so IPv6 packets die inside and apps
   * wait for a timeout. Without the v6 routes Android blocks IPv6 for a full-tunnel VPN instead: connects fail
   * at once and apps fall back to IPv4, with nothing leaking past the tunnel.
   */
  internal fun withoutDeadIpv6(conf: String): String {
    val hasV6Address = conf.lines().any { it.trim().startsWith("Address", ignoreCase = true) && it.contains(':') }
    if (hasV6Address) return conf
    return conf.lines().joinToString("\n") { line ->
      val eq = line.indexOf('=')
      if (eq < 0 || !line.substring(0, eq).trim().equals("AllowedIPs", ignoreCase = true)) return@joinToString line
      val v4 = line.substring(eq + 1).split(',').map { it.trim() }.filter { it.isNotEmpty() && !it.contains(':') }
      if (v4.isEmpty()) line else "AllowedIPs = " + v4.joinToString(", ")
    }
  }
}
