package ru.miiboost.awg

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** The ongoing "Подключено" notification with a "Отключить" button, shown while the tunnel is up. */
object StatusNotification {
  private const val CHANNEL = "vpn_status"
  private const val ID = 1

  fun show(context: Context, sinceMs: Long) {
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return
    val nm = context.getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "Состояние подключения", NotificationManager.IMPORTANCE_LOW).apply {
          setShowBadge(false)
        }
      )
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?.let { PendingIntent.getActivity(context, 0, it, flags) }
    val disconnect = PendingIntent.getBroadcast(context, 1, Intent(context, DisconnectReceiver::class.java), flags)
    val n = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_stat_miiboost)
      .setColor(0xFF2C8CE0.toInt())
      .setContentTitle("Mii Boost подключён")
      .setContentText("Интернет идёт через защищённый канал")
      .setWhen(sinceMs)
      .setShowWhen(true)
      .setUsesChronometer(true)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setContentIntent(open)
      .addAction(0, "Отключить", disconnect)
      .build()
    NotificationManagerCompat.from(context).notify(ID, n)
  }

  fun hide(context: Context) {
    NotificationManagerCompat.from(context).cancel(ID)
  }
}

class DisconnectReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val app = context.applicationContext
    val pending = goAsync()
    Thread {
      try {
        Tunnel.down(app)
      } finally {
        pending.finish()
      }
    }.start()
  }
}
