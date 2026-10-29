package com.littlegamehub.lanhost
import android.content.Context
import android.os.ParcelFileDescriptor
import org.json.JSONObject
import java.io.*
import java.util.concurrent.atomic.AtomicBoolean

internal class NodeRuntime(private val context: Context, private val receive: (JSONObject) -> Unit, private val failed: () -> Unit) {
  companion object { private val started = AtomicBoolean(false) }
  private var socket: ParcelFileDescriptor? = null
  private var output: OutputStream? = null
  private val closed = AtomicBoolean(false)
  private external fun socketPair(): IntArray
  private external fun runNode(arguments: Array<String>): Int
  fun start() {
    check(android.os.Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED) { "Host runtime not reviewed and enabled" }
    check(started.compareAndSet(false,true)) { "Native runtime cannot restart in this process" }
    System.loadLibrary("gamehub-host")
    val folder = File(context.noBackupFilesDir,"host-runtime-v1").apply { mkdirs() }
    var copied = 0L
    fun copy(path:String, dest:File) {
      require(dest.canonicalPath.startsWith(folder.canonicalPath + File.separator))
      val names=context.assets.list(path) ?: error("Host bundle missing")
      if(names.isNotEmpty()) { check(dest.mkdirs() || dest.isDirectory); names.forEach { require(it!=".." && !it.contains('/'));copy("$path/$it",File(dest,it)) } }
      else context.assets.open(path).use { source -> dest.outputStream().use { sink ->
        val buffer=ByteArray(65536);while(true){val n=source.read(buffer);if(n<0)break;copied+=n;check(copied<=256L*1024*1024);sink.write(buffer,0,n)}
      } }
    }
    copy("gamehub-host",File(folder,"gamehub-host"))
    val pair=socketPair();check(pair.size==2)
    socket=ParcelFileDescriptor.adoptFd(pair[0])
    output=FileOutputStream(socket!!.fileDescriptor)
    Thread({ try {
      val input=FileInputStream(socket!!.fileDescriptor)
      while(!closed.get()) receive(JSONObject(FrameCodec.read(input)))
    } catch(_:Exception) { if(!closed.get())failed() } },"GameHubControlReader").start()
    Thread({
      try { runNode(arrayOf("node",File(folder,"gamehub-host/main.cjs").absolutePath,"--control-fd=${pair[1]}","--data-dir=${File(context.noBackupFilesDir,"host-database").absolutePath}")) }
      finally { if(!closed.get())failed() }
    },"GameHubNode").start()
  }
  @Synchronized fun send(value:JSONObject) { check(!closed.get());FrameCodec.write(output ?: error("Runtime unavailable"),value.toString()) }
  fun close() { if(closed.compareAndSet(false,true)) runCatching { socket?.close() } }
}
