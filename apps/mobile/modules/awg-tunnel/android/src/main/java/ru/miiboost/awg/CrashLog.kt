package ru.miiboost.awg

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build

/**
 * The last crash of this app (Java, native — e.g. a Go panic in Xray — or ANR), read on the next launch from
 * Android's exit history plus the crashed process's own logcat, so the app can send it to support.
 * shortcut: Android 11+ only (ApplicationExitInfo); older phones report nothing.
 */
object CrashLog {
  private const val PREFS = "crash_log"
  private const val KEY_SEEN = "seen_ts"
  private const val MAX_LOG = 15_000

  fun last(context: Context): Map<String, Any>? {
    if (Build.VERSION.SDK_INT < 30) return null
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val exits = context.getSystemService(ActivityManager::class.java)
      .getHistoricalProcessExitReasons(context.packageName, 0, 10)
    val seen = prefs.getLong(KEY_SEEN, -1L)
    if (seen < 0) { // first launch of this install: the history before it is not ours to report
      ack(context, exits.maxOfOrNull { it.timestamp } ?: 0L)
      return null
    }
    val e = exits.firstOrNull { it.timestamp > seen && kind(it.reason) != null } ?: return null
    return mapOf(
      "kind" to kind(e.reason)!!,
      "description" to (e.description ?: ""),
      "timestamp" to e.timestamp.toDouble(),
      "log" to logOf(e.pid),
    )
  }

  fun ack(context: Context, timestamp: Long) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(KEY_SEEN, timestamp).apply()
  }

  private fun kind(reason: Int) = when (reason) {
    ApplicationExitInfo.REASON_CRASH -> "java"
    ApplicationExitInfo.REASON_CRASH_NATIVE -> "native"
    ApplicationExitInfo.REASON_ANR -> "anr"
    else -> null
  }

  /** An app may read its own uid's log, the dead process's lines included while the buffer still holds them. */
  private fun logOf(pid: Int): String = runCatching {
    val p = ProcessBuilder("logcat", "-d", "-v", "threadtime", "-b", "main", "-b", "system", "-b", "crash", "--pid=$pid")
      .redirectErrorStream(true).start()
    val text = p.inputStream.bufferedReader().use { it.readText() }
    p.waitFor()
    text.takeLast(MAX_LOG)
  }.getOrElse { "logcat: ${it.message}" }
}
