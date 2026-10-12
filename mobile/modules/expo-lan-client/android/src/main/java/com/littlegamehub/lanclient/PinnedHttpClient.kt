package com.littlegamehub.lanclient

import java.io.Closeable
import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import okhttp3.ConnectionSpec
import okhttp3.Dispatcher
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.TlsVersion

class OwnedPinnedClient(val client: OkHttpClient) : Closeable {
  override fun close() {
    client.dispatcher.executorService.shutdown()
    client.connectionPool.evictAll()
    client.cache?.close()
  }
}

/** Production and native tests share this exact no-proxy, pinned, deadline-bound core. */
object PinnedHttpClientFactory {
  @JvmStatic fun build(host: String, addressBytes: ByteArray, pin: String, absoluteTimeoutMs: Long = 15_000): OwnedPinnedClient {
    require(absoluteTimeoutMs in 1..15_000) { "Invalid absolute timeout" }
    val trustManager = PinnedTrustManager(pin, host)
    val sslContext = SSLContext.getInstance("TLS")
    sslContext.init(null, arrayOf(trustManager), SecureRandom())
    val dispatcher = Dispatcher().apply { maxRequests = 8; maxRequestsPerHost = 4 }
    val exactAddress = InetAddress.getByAddress(host, addressBytes)
    return OwnedPinnedClient(OkHttpClient.Builder()
      .proxy(Proxy.NO_PROXY)
      .dns(object : Dns { override fun lookup(requested: String): List<InetAddress> = if (requested == host) listOf(exactAddress) else throw IOException("Unexpected host") })
      .dispatcher(dispatcher)
      .sslSocketFactory(sslContext.socketFactory, trustManager)
      .connectionSpecs(listOf(ConnectionSpec.Builder(ConnectionSpec.MODERN_TLS)
        .tlsVersions(TlsVersion.TLS_1_3, TlsVersion.TLS_1_2).build()))
      .connectTimeout(5, TimeUnit.SECONDS)
      .readTimeout(10, TimeUnit.SECONDS)
      .writeTimeout(10, TimeUnit.SECONDS)
      .callTimeout(absoluteTimeoutMs, TimeUnit.MILLISECONDS)
      .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
      .build())
  }

  @JvmStatic fun request(url: String, method: String, token: String?, body: String?): Request {
    val mediaType="application/json; charset=utf-8".toMediaType()
    val requestBody=when { method=="GET"->null;body==null->ByteArray(0).toRequestBody(mediaType);else->body.toRequestBody(mediaType) }
    return Request.Builder().url(url).header("Accept","application/json").apply { if(token!=null)header("Authorization","Bearer $token") }.method(method,requestBody).build()
  }
}
