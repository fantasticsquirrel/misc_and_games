package com.littlegamehub.lanclient

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

private const val MAX_ACTIVE = 8
private const val MAX_REQUEST_BYTES = 64 * 1024
private const val MAX_RESPONSE_BYTES = 512 * 1024
private const val ABSOLUTE_TIMEOUT_SECONDS = 15L

class LanClientModule : Module() {
  private val states = ScopedCallRegistry(MAX_ACTIVE, TimeUnit.SECONDS.toNanos(30))

  override fun definition() = ModuleDefinition {
    Name("ExpoLanClient")

    // Local synthesis only. Respect silent/vibrate mode; never request audio focus
    // or notification permissions and never access a microphone or media files.
    Function("playTurnTone") {
      val context = appContext.reactContext
      val audio = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      if (audio?.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
        try {
          val tone = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 25)
          try {
            tone.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
          } finally {
            Handler(Looper.getMainLooper()).postDelayed({ tone.release() }, 200)
          }
        } catch (_: RuntimeException) {
          // Audio is optional; an unavailable device must not interrupt play.
        }
      }
    }

    Function("beginRequest") { requestId: String ->
      require(requestId.matches(Regex("request_[A-Za-z0-9_]{1,96}"))) { "Invalid request identifier" }
      states.begin(requestId, System.nanoTime())
    }

    AsyncFunction("requestAsync") { requestId: String, host: String, port: Int, pin: String,
      method: String, path: String, token: String?, body: String? ->
      val state = states.require(requestId)
      var ownedClient: OwnedPinnedClient? = null
      try {
        if (state.isCancelled) throw IOException("Request cancelled")
        val addressBytes = privateIpv4(host)
        require(port in 1..65535) { "Invalid server port" }
        require(path.startsWith("/v1/") && path.length <= 512 && !path.contains("\\") && !path.contains("#") && !path.contains("://")) { "Invalid request path" }
        require(method in setOf("GET", "POST", "PUT")) { "Invalid request method" }
        require(token == null || (token.length <= 256 && !token.contains('\n') && !token.contains('\r'))) { "Invalid authorization token" }
        require(body == null || body.toByteArray(Charsets.UTF_8).size <= MAX_REQUEST_BYTES) { "Request body is too large" }

        ownedClient = PinnedHttpClientFactory.build(host, addressBytes, pin, TimeUnit.SECONDS.toMillis(ABSOLUTE_TIMEOUT_SECONDS))
        val client = ownedClient.client
        val request = PinnedHttpClientFactory.request("https://$host:$port$path", method, token, body)
        val call = client.newCall(request)
        if (!state.attach { call.cancel() }) throw IOException("Request cancelled")
        call.execute().use { response ->
          if (state.isCancelled) throw IOException("Request cancelled")
          val responseBody = response.body ?: throw IOException("Missing response body")
          val contentType = responseBody.contentType()
          if (contentType?.type != "application" || contentType.subtype != "json") throw IOException("Server response is not JSON")
          if (responseBody.contentLength() > MAX_RESPONSE_BYTES) throw IOException("Server response is too large")
          val output = ByteArrayOutputStream()
          val buffer = ByteArray(8192)
          responseBody.byteStream().use { input ->
            while (true) {
              val count = input.read(buffer); if (count < 0) break
              if (output.size() + count > MAX_RESPONSE_BYTES) throw IOException("Server response is too large")
              output.write(buffer, 0, count)
            }
          }
          if (state.isCancelled) throw IOException("Request cancelled")
          mapOf("status" to response.code, "body" to output.toString(Charsets.UTF_8.name()))
        }
      } finally {
        states.finish(requestId, state)
        ownedClient?.close()
      }
    }

    Function("cancelRequest") { requestId: String ->
      states.cancel(requestId)
    }

    OnDestroy {
      states.cancelAll()
    }
  }

  companion object {
    @JvmStatic fun privateIpv4(host: String): ByteArray {
      val parts = host.split('.')
      require(parts.size == 4) { "Use a numeric private IPv4 address" }
      val values = parts.map { part -> require(part.matches(Regex("0|[1-9][0-9]{0,2}"))) { "Invalid IPv4 address" }; part.toInt().also { require(it in 0..255) } }
      require(host != "0.0.0.0" && (values[0] == 127 || values[0] == 10 || (values[0] == 172 && values[1] in 16..31) || (values[0] == 192 && values[1] == 168))) { "Address is not private" }
      return values.map(Int::toByte).toByteArray()
    }

    @JvmStatic fun normalizePin(pin: String): String {
      val normalized = if (pin.startsWith("sha256/")) pin else "sha256/$pin"
      require(normalized.matches(Regex("sha256/[A-Za-z0-9+/]{43}="))) { "Invalid certificate pin" }
      return normalized
    }
  }
}
