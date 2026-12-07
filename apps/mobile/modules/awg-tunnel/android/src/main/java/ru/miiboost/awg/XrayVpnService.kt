package ru.miiboost.awg

import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import ru.miiboost.xray.xraybridge.Xraybridge

/**
 * The VLESS fallback tunnel: a VpnService whose TUN fd goes to Xray-core (the xraybridge AAR).
 * Started by [Tunnel] when AmneziaWG gets no handshake (mobile whitelists pass only TCP to known hosts).
 */
class XrayVpnService : VpnService() {
  private var tun: ParcelFileDescriptor? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val config = intent?.getStringExtra(EXTRA_CONFIG) ?: return START_NOT_STICKY
    Thread {
      try {
        start(config)
        Tunnel.xrayStarted(applicationContext)
      } catch (e: Throwable) { // also UnsatisfiedLinkError: no Xray library for this ABI (x86)
        Log.e(TAG, "xray start failed", e)
        stopTunnel()
        Tunnel.xrayFailed(applicationContext)
      }
    }.start()
    return START_NOT_STICKY
  }

  @Synchronized
  private fun start(config: String) {
    closeTun()
    val fd = Builder()
      .setSession("Mii Boost")
      .setMtu(MTU)
      .addAddress("10.120.0.2", 30)
      .addRoute("0.0.0.0", 0)
      .addAddress("fd66:6d69:6962::2", 126)
      .addRoute("::", 0)
      .addDnsServer("1.1.1.1")
      .also { applySplit(it) }
      .establish() ?: throw IllegalStateException("VPN permission revoked")
    tun = fd
    Xraybridge.start(forAndroid(config), fd.fd.toLong())
  }

  /** Same split as the AWG tunnel; the app itself (and Xray's own sockets) always stays outside. */
  private fun applySplit(b: Builder) {
    val (mode, picked) = Tunnel.split(this)
    val others = Tunnel.usableApps(this, picked).filter { it != packageName }
    val only = mode == "only" && others.isNotEmpty()
    val list = if (only) others else listOf(packageName) + if (mode == "except") others else emptyList()
    var added = 0
    for (p in list) {
      try {
        if (only) b.addAllowedApplication(p) else b.addDisallowedApplication(p)
        added++
      } catch (e: Exception) { // uninstalled since it was picked
        Log.w(TAG, "split: no package $p")
      }
    }
    if (added == 0) b.addDisallowedApplication(packageName) // every picked app is gone: fall back to all apps via VPN
  }

  @Synchronized
  fun stopTunnel() {
    try {
      Xraybridge.stop()
    } catch (e: Throwable) {
      Log.w(TAG, "xray stop", e)
    }
    closeTun()
    stopSelf()
  }

  private fun closeTun() {
    tun?.close()
    tun = null
  }

  override fun onRevoke() { // another VPN took over, or the user switched us off in settings
    stopTunnel()
    Tunnel.xrayFailed(applicationContext)
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    super.onDestroy()
  }

  companion object {
    private const val TAG = "Miiboost/Xray"
    private const val EXTRA_CONFIG = "config"
    private const val MTU = 1500
    @Volatile var instance: XrayVpnService? = null

    fun start(context: Context, config: String) {
      context.startService(Intent(context, XrayVpnService::class.java).putExtra(EXTRA_CONFIG, config))
    }

    fun stop() {
      instance?.stopTunnel()
    }

    /** The subscription config listens on a local SOCKS port (for OneXray); the app reads the TUN instead. */
    internal fun forAndroid(config: String): String {
      val c = JSONObject(config)
      c.put("inbounds", JSONArray().put(JSONObject()
        .put("tag", "tun").put("protocol", "tun").put("port", 0)
        .put("settings", JSONObject().put("name", "xray0").put("MTU", MTU))
        .put("sniffing", JSONObject().put("enabled", true).put("destOverride", JSONArray().put("http").put("tls").put("quic")).put("routeOnly", true))))
      return c.toString()
    }
  }
}
