package ru.miiboost.awg

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import org.amnezia.awg.backend.GoBackend

// Registers the Always-on VPN callback at process start: when Android starts our VpnService
// itself (after a reboot, or "Always-on VPN" switched on in settings), connect with the saved config.
class AwgTunnelPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        GoBackend.setAlwaysOnCallback {
          Thread { Tunnel.upFromSaved(application) }.start()
        }
      }
    })
}
