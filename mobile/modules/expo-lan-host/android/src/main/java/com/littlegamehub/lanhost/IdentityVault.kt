package com.littlegamehub.lanhost

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** No exported backup, logs or plaintext identity file. Loss of key fails closed. */
internal class IdentityVault(context: Context) {
  private val file = AtomicFile(File(context.noBackupFilesDir, "gamehub-host-identity.enc"))
  private val alias = "gamehub-host-identity-v1"
  private fun key(create: Boolean): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    check(create) { "Host identity key unavailable" }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setRandomizedEncryptionRequired(true).build())
    }.generateKey()
  }
  fun load(): JSONObject? {
    // openRead performs AtomicFile backup recovery before absence/length checks.
    val input = try { file.openRead() } catch (e: java.io.FileNotFoundException) {
      if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
      throw e
    }
    val bytes = input.use { source ->
      val output = java.io.ByteArrayOutputStream()
      val buffer = ByteArray(4096)
      while (true) {
        val count = source.read(buffer)
        if (count < 0) break
        require(output.size() + count <= 32768)
        output.write(buffer, 0, count)
      }
      output.toByteArray().also { require(it.size in 30..32768) }
    }
    require(bytes[0].toInt() == 1)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(1,13)))
    cipher.updateAAD("GameHub host identity v1".toByteArray())
    return validate(JSONObject(String(cipher.doFinal(bytes.copyOfRange(13,bytes.size)), Charsets.UTF_8)))
  }
  private fun validate(value: JSONObject): JSONObject {
    require(value.length()==4 && value.getInt("version")==1)
    require(value.getString("tlsKeyPem").length in 100..16000)
    require(value.getString("tlsCertPem").length in 100..16000)
    require(value.getString("credentialHashKeyBase64").matches(Regex("[A-Za-z0-9+/]{43}=")))
    return value
  }
  fun save(value: JSONObject) {
    val clear = validate(value).toString().toByteArray(Charsets.UTF_8)
    require(clear.size <= 32000)
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key(true)); cipher.updateAAD("GameHub host identity v1".toByteArray())
      val encrypted = byteArrayOf(1) + cipher.iv + cipher.doFinal(clear)
      val stream = file.startWrite()
      try { stream.write(encrypted); file.finishWrite(stream) }
      catch (e: Exception) { file.failWrite(stream); throw e }
    } finally { clear.fill(0) }
  }
}
