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

  private val IP = Regex("""^\d{1,3}(\.\d{1,3}){3}(/\d{1,2})?$""")
  fun isIp(site: String) = IP.matches(site.trim())

  fun ascii(site: String): String? = runCatching { IDN.toASCII(site.trim().lowercase()) }.getOrNull()?.takeIf { it.contains('.') }

  /** IPv4 networks: the addresses of the sites and their www. names as /32s, IPv4 entries as they are; slow or failing names are skipped. */
  fun resolve(sites: List<String>): List<Pair<Long, Int>> {
    val ips = sites.take(MAX).filter { isIp(it) }.mapNotNull { runCatching { parse(it.trim()) }.getOrNull() }
    val names = sites.take(MAX).filterNot { isIp(it) }.mapNotNull { ascii(it) }.flatMap { listOf(it, "www.$it") }
    if (names.isEmpty()) return ips.distinct()
    val pool = Executors.newFixedThreadPool(minOf(names.size, 16))
    try {
      val tasks = names.map { n -> java.util.concurrent.Callable { runCatching { InetAddress.getAllByName(n).toList() }.getOrDefault(emptyList()) } }
      return pool.invokeAll(tasks, 5, TimeUnit.SECONDS)
        .flatMap { f -> runCatching { f.get() }.getOrDefault(emptyList()) }
        .filterIsInstance<Inet4Address>()
        .map { a -> a.address.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xff) } to 32 }
        .plus(ips).distinct().sortedBy { it.first }
    } finally {
      pool.shutdownNow()
    }
  }

  /** The AllowedIPs line rewritten for the mode; the conf as it is when nothing resolved. */
  fun apply(conf: String, mode: String, hosts: List<Pair<Long, Int>>): String {
    if (mode != "except" && mode != "only" || hosts.isEmpty()) return conf
    return conf.lines().joinToString("\n") { line ->
      val eq = line.indexOf('=')
      if (eq < 0 || !line.substring(0, eq).trim().equals("AllowedIPs", ignoreCase = true)) return@joinToString line
      val all = line.substring(eq + 1).split(',').map { it.trim() }.filter { it.isNotEmpty() }
      val v6 = all.filter { it.contains(':') }
      val v4 = if (mode == "only") hosts.map { (a, bits) -> cidr(a, bits) }
      else all.filter { !it.contains(':') }.flatMap { p -> subtract(parse(p), hosts) }.map { (a, bits) -> cidr(a, bits) }
      Log.i(TAG, "$mode: ${hosts.size} networks, ${v4.size} prefixes")
      "AllowedIPs = " + (v4 + if (mode == "only") emptyList() else v6).joinToString(", ")
    }
  }

  internal fun parse(p: String): Pair<Long, Int> {
    val (ip, bits) = p.split('/').let { it[0] to (it.getOrNull(1)?.toInt() ?: 32) }
    val a = ip.split('.').fold(0L) { acc, o -> (acc shl 8) or o.toLong() }
    val mask = if (bits == 0) 0L else (0xffffffffL shl (32 - bits)) and 0xffffffffL
    return (a and mask) to bits
  }

  private fun cidr(a: Long, bits: Int) = "${a shr 24 and 0xff}.${a shr 16 and 0xff}.${a shr 8 and 0xff}.${a and 0xff}/$bits"

  private fun mask(bits: Int) = if (bits == 0) 0L else (0xffffffffL shl (32 - bits)) and 0xffffffffL

  /** The largest prefixes of [p] that overlap none of the [holes] (masked networks). */
  internal fun subtract(p: Pair<Long, Int>, holes: List<Pair<Long, Int>>): List<Pair<Long, Int>> {
    val (a, bits) = p
    if (holes.any { (h, hb) -> hb <= bits && (a and mask(hb)) == h }) return emptyList() // p lies inside a hole
    if (holes.none { (h, hb) -> hb > bits && (h and mask(bits)) == a }) return listOf(p)
    val size = 1L shl (32 - bits)
    return subtract(a to bits + 1, holes) + subtract(a + size / 2 to bits + 1, holes)
  }
}
