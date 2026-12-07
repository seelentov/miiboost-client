package ru.miiboost.awg

import android.util.Log
import java.net.IDN
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Split tunneling by site. AmneziaWG routes by IP, so the sites are resolved at connect: "except" leaves
 * their addresses out of AllowedIPs, "only" puts just them in. The VLESS fallback routes by name (Xray rules).
 * shortcut: sites behind big CDNs change addresses; a reconnect picks up new ones.
 */
object Sites {
  private const val TAG = "Miiboost/Sites"
  private const val MAX = 50

  fun ascii(site: String): String? = runCatching { IDN.toASCII(site.trim().lowercase()) }.getOrNull()?.takeIf { it.contains('.') }

  /** IPv4 addresses of the sites and their www. names; slow or failing names are skipped. */
  fun resolve(sites: List<String>): List<Long> {
    val names = sites.take(MAX).mapNotNull { ascii(it) }.flatMap { listOf(it, "www.$it") }
    if (names.isEmpty()) return emptyList()
    val pool = Executors.newFixedThreadPool(minOf(names.size, 16))
    try {
      val tasks = names.map { n -> java.util.concurrent.Callable { runCatching { InetAddress.getAllByName(n).toList() }.getOrDefault(emptyList()) } }
      return pool.invokeAll(tasks, 5, TimeUnit.SECONDS)
        .flatMap { f -> runCatching { f.get() }.getOrDefault(emptyList()) }
        .filterIsInstance<Inet4Address>()
        .map { a -> a.address.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xff) } }
        .distinct().sorted()
    } finally {
      pool.shutdownNow()
    }
  }

  /** The AllowedIPs line rewritten for the mode; the conf as it is when nothing resolved. */
  fun apply(conf: String, mode: String, hosts: List<Long>): String {
    if (mode != "except" && mode != "only" || hosts.isEmpty()) return conf
    return conf.lines().joinToString("\n") { line ->
      val eq = line.indexOf('=')
      if (eq < 0 || !line.substring(0, eq).trim().equals("AllowedIPs", ignoreCase = true)) return@joinToString line
      val all = line.substring(eq + 1).split(',').map { it.trim() }.filter { it.isNotEmpty() }
      val v6 = all.filter { it.contains(':') }
      val v4 = if (mode == "only") hosts.map { cidr(it, 32) }
      else all.filter { !it.contains(':') }.flatMap { p -> subtract(parse(p), hosts) }.map { (a, bits) -> cidr(a, bits) }
      Log.i(TAG, "$mode: ${hosts.size} addresses, ${v4.size} prefixes")
      "AllowedIPs = " + (v4 + if (mode == "only") emptyList() else v6).joinToString(", ")
    }
  }

  private fun parse(p: String): Pair<Long, Int> {
    val (ip, bits) = p.split('/').let { it[0] to (it.getOrNull(1)?.toInt() ?: 32) }
    val a = ip.split('.').fold(0L) { acc, o -> (acc shl 8) or o.toLong() }
    val mask = if (bits == 0) 0L else (0xffffffffL shl (32 - bits)) and 0xffffffffL
    return (a and mask) to bits
  }

  private fun cidr(a: Long, bits: Int) = "${a shr 24 and 0xff}.${a shr 16 and 0xff}.${a shr 8 and 0xff}.${a and 0xff}/$bits"

  /** The largest prefixes of [p] that contain none of the [hosts]. */
  internal fun subtract(p: Pair<Long, Int>, hosts: List<Long>): List<Pair<Long, Int>> {
    val (a, bits) = p
    val size = 1L shl (32 - bits)
    if (hosts.none { it >= a && it < a + size }) return listOf(p)
    if (bits == 32) return emptyList()
    return subtract(a to bits + 1, hosts) + subtract(a + size / 2 to bits + 1, hosts)
  }
}
