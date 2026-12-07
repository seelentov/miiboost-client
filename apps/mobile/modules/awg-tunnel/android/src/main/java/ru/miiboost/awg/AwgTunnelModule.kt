package ru.miiboost.awg

import android.app.Activity
import android.content.Intent
import android.net.VpnService
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.amnezia.awg.backend.Tunnel.State

private const val VPN_PERMISSION_REQUEST = 4242

class AwgTunnelModule : Module() {
  private var permissionPromise: Promise? = null

  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AwgTunnel")

    Events("onStateChange")

    OnCreate {
      Tunnel.listener = { up -> sendEvent("onStateChange", mapOf("connected" to up)) }
    }

    OnDestroy {
      Tunnel.listener = null
    }

    // Asks Android for the VPN permission (the system "Connection request" dialog) if not granted yet.
    AsyncFunction("prepare") { promise: Promise ->
      val intent = VpnService.prepare(context)
      if (intent == null) {
        promise.resolve(true)
        return@AsyncFunction
      }
      permissionPromise?.resolve(false)
      permissionPromise = promise
      appContext.throwingActivity.startActivityForResult(intent, VPN_PERMISSION_REQUEST)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == VPN_PERMISSION_REQUEST) {
        permissionPromise?.resolve(payload.resultCode == Activity.RESULT_OK)
        permissionPromise = null
      }
    }

    AsyncFunction("connect") { config: String, vless: String? ->
      Tunnel.up(context, config, vless ?: "")
    }

    AsyncFunction("disconnect") {
      Tunnel.down(context)
    }

    AsyncFunction("forget") {
      Tunnel.down(context)
      Tunnel.forget(context)
    }

    AsyncFunction("status") {
      if (Tunnel.via == Tunnel.Via.VLESS) {
        // shortcut: no byte counters on VLESS (would need Xray's stats API), the speed shows 0
        return@AsyncFunction mapOf("connected" to (Tunnel.state == State.UP), "rxBytes" to 0L, "txBytes" to 0L,
          "lastHandshakeMs" to Tunnel.lastProbeOkMs, "via" to "vless")
      }
      val backend = Tunnel.backend(context)
      val up = backend.getState(Tunnel) == State.UP
      var rx = 0L
      var tx = 0L
      var handshake = 0L
      if (up) {
        val stats = backend.getStatistics(Tunnel)
        rx = stats.totalRx()
        tx = stats.totalTx()
        handshake = Tunnel.awgHandshakeMs(context)
      }
      mapOf("connected" to up, "rxBytes" to rx, "txBytes" to tx, "lastHandshakeMs" to handshake, "via" to "awg")
    }

    // Apps the user can pick for split tunneling: everything with a launcher icon (phone or TV), but us.
    AsyncFunction("listApps") {
      val pm = context.packageManager
      val apps = mutableMapOf<String, String>()
      for (cat in listOf(Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_LEANBACK_LAUNCHER)) {
        for (ri in pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(cat), 0)) {
          val pkg = ri.activityInfo.packageName
          // shared system uids (Settings and the like run as uid 1000) can't be split per app
          if (pkg != context.packageName && ri.activityInfo.applicationInfo.uid >= android.os.Process.FIRST_APPLICATION_UID) {
            apps.getOrPut(pkg) { ri.loadLabel(pm).toString() }
          }
        }
      }
      apps.entries.sortedBy { it.value.lowercase() }.map { mapOf("pkg" to it.key, "label" to it.value) }
    }

    AsyncFunction("getSplit") {
      val (mode, apps) = Tunnel.split(context)
      mapOf("mode" to mode, "apps" to apps)
    }

    AsyncFunction("setSplit") { mode: String, apps: List<String> ->
      require(mode in setOf("off", "only", "except")) { "bad split mode" }
      Tunnel.setSplit(context, mode, apps)
    }

    // Opens the system VPN settings, where "Always-on VPN" and "Block connections without VPN" live.
    Function("openVpnSettings") {
      appContext.throwingActivity.startActivity(Intent(Settings.ACTION_VPN_SETTINGS))
    }
  }
}
