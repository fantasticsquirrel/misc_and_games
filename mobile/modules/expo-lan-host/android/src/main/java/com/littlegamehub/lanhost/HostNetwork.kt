package com.littlegamehub.lanhost
import android.content.Context
import android.net.*
import java.net.Inet4Address
import org.json.JSONObject

internal class HostNetwork(context: Context, private val lost: () -> Unit) {
  internal val callbackGate=HostNetworkCallbackGate()
  private val manager = context.getSystemService(ConnectivityManager::class.java)
  private var selected: Network? = null
  private var callback: ConnectivityManager.NetworkCallback? = null
  private var address: String? = null
  fun acquire(): JSONObject {
    // Cellular may be the default when Wi-Fi has no Internet. Hosting needs the
    // local Wi-Fi transport, not the process default route or VALIDATED bit.
    val candidates = manager.allNetworks.mapNotNull { n ->
      val caps = manager.getNetworkCapabilities(n) ?: return@mapNotNull null
      if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return@mapNotNull null
      val props = manager.getLinkProperties(n) ?: return@mapNotNull null
      val links = props.linkAddresses.filter { it.address is Inet4Address && isPrivate(it.address.address) }
      if (links.size != 1) return@mapNotNull null
      Triple(n, props, links.single())
    }
    require(candidates.size == 1) { "Join one unambiguous private IPv4 Wi-Fi network before hosting" }
    val (network, props, link) = candidates.single()
    require(link.prefixLength in 8..30)
    val bytes = link.address.address
    val raw = bytes.fold(0L) { acc, byte -> (acc shl 8) or (byte.toLong() and 255) }
    val mask = (0xffffffffL shl (32-link.prefixLength)) and 0xffffffffL
    val subnet = raw and mask
    require(raw != subnet && raw != (subnet or (mask xor 0xffffffffL)))
    val subnetBytes = byteArrayOf((subnet shr 24).toByte(),(subnet shr 16).toByte(),(subnet shr 8).toByte(),subnet.toByte())
    require(isPrivate(subnetBytes))
    val subnetText = subnetBytes.joinToString(".") { (it.toInt() and 255).toString() }
    selected = network; address = link.address.hostAddress
    val cb = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(n: Network) { callbackGate.dispatch { if(n != selected) lost() } }
      override fun onCapabilitiesChanged(n: Network, caps: NetworkCapabilities) {
        callbackGate.dispatch { if(n == selected && (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN))) lost() }
      }
      override fun onLost(n: Network) { callbackGate.dispatch { if(n == selected) lost() } }
      override fun onLinkPropertiesChanged(n: Network, lp: LinkProperties) {
        callbackGate.dispatch { if(n==selected && lp.linkAddresses.none { it.address.hostAddress == address && it.prefixLength == link.prefixLength }) lost() }
      }
      override fun onUnavailable() { callbackGate.dispatch { lost() } }
    }
    callback = cb
    // Requesting the Wi-Fi transport makes CHANGE_NETWORK_STATE meaningful,
    // and preserves the selected transport while actively hosting.
    manager.requestNetwork(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), cb)
    return JSONObject().put("interfaceName",props.interfaceName ?: error("Wi-Fi interface unavailable"))
      .put("bindAddress",address).put("allowedSubnet","$subnetText/${link.prefixLength}")
  }
  fun close() { callbackGate.close(); callback?.let { runCatching { manager.unregisterNetworkCallback(it) } }; callback=null; selected=null }
  private fun isPrivate(b: ByteArray): Boolean { val a=b[0].toInt() and 255;val c=b[1].toInt() and 255;return a==10 || a==172 && c in 16..31 || a==192 && c==168 }
}
