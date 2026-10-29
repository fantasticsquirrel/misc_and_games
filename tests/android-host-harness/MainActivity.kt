package com.littlegamehub.lanhost
import android.app.Activity
import android.os.*
import android.content.*
import org.json.JSONObject
import java.io.File
class MainActivity: Activity() {
 private var remote:Messenger?=null
 private var firstPin:String?=null
 private var firstServerId:String?=null
 private val handler=Handler(Looper.getMainLooper())
 private val reply=Messenger(object:Handler(Looper.getMainLooper()) {
  override fun handleMessage(msg:Message) {
   try {
    val response=JSONObject(msg.data.getString("json")!!)
    val id=response.optString("id");val ok=response.optBoolean("ok")
    val result=response.optJSONObject("result")
    report("response $id ok=$ok state=${result?.optString("state")}")
    if(!ok){report("ERROR "+response.optJSONObject("error")?.optString("message"));return}
    when(id) {
     "start1" -> {check(result?.optString("state")=="hosting");firstPin=result!!.getJSONObject("connection").getString("certificatePin");firstServerId=result.getString("serverId");check(firstPin!!.startsWith("sha256/") && firstServerId!!.isNotBlank());send("status1","status")}
     "status1" -> {check(result?.getString("state")=="hosting");send("list1","pairing-list")}
     "list1" -> {check(result?.getInt("schemaVersion")==1);check(result!!.getJSONArray("requests").length()==0);check(result.getString("observedAt").isNotBlank());send("stop1","stop")}
     "stop1" -> {check(result?.getString("state")=="stopped");startForegroundService(Intent(this@MainActivity,HostService::class.java));send("start2","start",JSONObject().put("serverName","Isolated host restart"))}
     "start2" -> {check(result?.getString("state")=="hosting");check(result!!.getJSONObject("connection").getString("certificatePin")==firstPin);check(result.getString("serverId")==firstServerId);send("stop2","stop")}
     "stop2" -> {check(result?.getString("state")=="stopped");report("PASS native service start/status/list/stop/restart/stop");finish()}
    }
   }catch(e:Exception){report("ERROR ${e.javaClass.simpleName}: ${e.message}")}
  }
 })
 private val connection=object:ServiceConnection {
  override fun onServiceConnected(n:ComponentName,b:IBinder){remote=Messenger(b);send("start1","start",JSONObject().put("serverName","Isolated host test"))}
  override fun onServiceDisconnected(n:ComponentName){report("DISCONNECTED")}
 }
 override fun onCreate(state:Bundle?){super.onCreate(state);File(filesDir,"result.txt").writeText("");report("START api=${Build.VERSION.SDK_INT}");testVaultRecovery();window.addFlags(128);handler.postDelayed({try{startForegroundService(Intent(this,HostService::class.java));check(bindService(Intent(this,HostService::class.java),connection,Context.BIND_AUTO_CREATE))}catch(e:Exception){report("ERROR startup ${e.message}")}},1000)}
 private fun testVaultRecovery() {
  val dir=File(noBackupFilesDir,"recovery-test").apply{mkdirs()}
  val scoped=object:ContextWrapper(this){override fun getNoBackupFilesDir():File=dir}
  val vault=IdentityVault(scoped)
  val identity=JSONObject().put("version",1).put("tlsKeyPem","k".repeat(120)).put("tlsCertPem","c".repeat(120)).put("credentialHashKeyBase64","A".repeat(43)+"=")
  vault.save(identity)
  val base=File(dir,"gamehub-host-identity.enc");val backup=File(base.path+".bak")
  check(base.renameTo(backup));check(vault.load()!!.toString()==identity.toString())
  base.copyTo(backup,true);base.writeBytes(byteArrayOf(0));check(vault.load()!!.toString()==identity.toString())
  report("PASS AtomicFile missing/truncated base backup recovery")
 }
 private fun send(id:String,op:String,payload:JSONObject=JSONObject()){val json=JSONObject().put("id",id).put("op",op).put("payload",payload);remote!!.send(Message.obtain(null,HostService.REQUEST).apply{replyTo=reply;data=Bundle().apply{putString("json",json.toString())}})}
 private fun report(text:String){File(filesDir,"result.txt").appendText(text+"\n");android.util.Log.i("LGH_NATIVE_TEST",text)}
 override fun onDestroy(){runCatching{unbindService(connection)};super.onDestroy()}
}
