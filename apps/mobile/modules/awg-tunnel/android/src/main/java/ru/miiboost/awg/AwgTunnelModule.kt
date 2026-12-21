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
        // Xray's sockets to the server belong to this app, so the app's own traffic counters are the tunnel's
        // (plus the app's few API calls). The screen only shows the speed from the deltas.
        val uid = android.os.Process.myUid()
        val rx = android.net.TrafficStats.getUidRxBytes(uid).coerceAtLeast(0L)
        val tx = android.net.TrafficStats.getUidTxBytes(uid).coerceAtLeast(0L)
        return@AsyncFunction mapOf("connected" to (Tunnel.state == State.UP), "rxBytes" to rx, "txBytes" to tx,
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
      val apps = mutableMapOf<String, Map<String, String>>()
      for (cat in listOf(Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_LEANBACK_LAUNCHER)) {
        for (ri in pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(cat), 0)) {
          val pkg = ri.activityInfo.packageName
          // shared system uids (Settings and the like run as uid 1000) can't be split per app
          if (pkg != context.packageName && ri.activityInfo.applicationInfo.uid >= android.os.Process.FIRST_APPLICATION_UID) {
            apps.getOrPut(pkg) { mapOf("pkg" to pkg, "label" to ri.loadLabel(pm).toString(), "icon" to iconUri(ri.activityInfo.applicationInfo.loadIcon(pm))) }
          }
        }
      }
      apps.values.sortedBy { it["label"]!!.lowercase() }
    }

    AsyncFunction("getSplit") {
      val (mode, apps) = Tunnel.split(context)
      mapOf("mode" to mode, "apps" to apps)
    }

    AsyncFunction("setSplit") { mode: String, apps: List<String> ->
      require(mode in setOf("off", "only", "except")) { "bad split mode" }
      Tunnel.setSplit(context, mode, apps)
    }

    AsyncFunction("getSites") {
      val (mode, sites) = Tunnel.sites(context)
      mapOf("mode" to mode, "sites" to sites)
    }

    AsyncFunction("setSites") { mode: String, sites: List<String> ->
      require(mode in setOf("off", "only", "except")) { "bad split mode" }
      Tunnel.setSites(context, mode, sites)
    }

    // Opens the system VPN settings, where "Always-on VPN" and "Block connections without VPN" live.
    // "permission": the user must allow installs from this app first (settings opened), then tap again;
    // "started": the system installer is open
    AsyncFunction("installUpdate") { url: String ->
      require(url.startsWith("https://")) { "bad update url" }
      val ctx = context
      if (android.os.Build.VERSION.SDK_INT >= 26 && !ctx.packageManager.canRequestPackageInstalls()) {
        ctx.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:" + ctx.packageName))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return@AsyncFunction "permission"
      }
      val dir = java.io.File(ctx.cacheDir, "update").apply { mkdirs() }
      val apk = java.io.File(dir, "miiboost.apk")
      val part = java.io.File(dir, "miiboost.apk.part")
      val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
      conn.connectTimeout = 20_000
      conn.readTimeout = 60_000
      try {
        if (conn.responseCode != 200) throw IllegalStateException("update download: HTTP ${conn.responseCode}")
        conn.inputStream.use { input -> part.outputStream().use { input.copyTo(it) } }
      } finally {
        conn.disconnect()
      }
      if (!part.renameTo(apk)) throw IllegalStateException("update: can't save the file")
      val uri = androidx.core.content.FileProvider.getUriForFile(ctx, ctx.packageName + ".update", apk)
      ctx.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
      "started"
    }

    // The last crash not yet sent to support (null if none); ackCrash(timestamp) marks it sent.
    AsyncFunction("lastCrash") {
      CrashLog.last(context)
    }

    AsyncFunction("ackCrash") { timestamp: Double ->
      CrashLog.ack(context, timestamp.toLong())
    }

    Function("openVpnSettings") {
      appContext.throwingActivity.startActivity(Intent(Settings.ACTION_VPN_SETTINGS))
    }
  }

  /** A small PNG data URI of the app icon for the split-tunnel list; "" if it can't be drawn. */
  private fun iconUri(d: android.graphics.drawable.Drawable): String = runCatching {
    val size = 64
    val bmp = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
    d.setBounds(0, 0, size, size)
    d.draw(android.graphics.Canvas(bmp))
    val out = java.io.ByteArrayOutputStream()
    bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
    bmp.recycle()
    "data:image/png;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
  }.getOrDefault("")
}
