package com.littlegamehub.lanhost
import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.*
import android.os.Process
import org.json.JSONObject
import java.util.concurrent.Executors

/** Dedicated private process: no externally reachable admin listener or intent. */
class HostService : Service() {
  companion object { const val REQUEST=1; const val RESPONSE=2; const val STOP="com.littlegamehub.lanhost.STOP"; const val CHANNEL="gamehub-host" }
  private val main=Handler(Looper.getMainLooper())
  private val io=Executors.newSingleThreadExecutor()
  private val pending=mutableMapOf<String,Messenger>()
  private val pendingOps=mutableMapOf<String,String>()
  private var runtime:NodeRuntime?=null
  private var network:HostNetwork?=null
  private var wake:PowerManager.WakeLock?=null
  private var active=false
  private var starting=false
  private var notificationStopping=false
  private val vault by lazy { IdentityVault(this) }
  private val messenger=Messenger(object:Handler(Looper.getMainLooper()) {
    override fun handleMessage(message:Message) {
      if(message.what!=REQUEST || message.sendingUid!=applicationInfo.uid) return
      val reply=message.replyTo ?: return
      val text=message.data.getString("json") ?: return
      if(text.toByteArray().size>FrameCodec.MAX_BYTES)return
      try { command(JSONObject(text),reply) } catch(_:Exception){ reply(reply,JSONObject().put("id",runCatching{JSONObject(text).optString("id")}.getOrDefault("")).put("ok",false).put("error",JSONObject().put("code","host-command-invalid").put("message","Invalid host command"))); if(starting) failClosed("Host startup failed") }
    }
  })
  override fun onBind(intent:Intent?):IBinder=messenger.binder
  override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
    if(intent?.action==STOP){
      notificationStopping=true
      if(runtime==null)failClosed("Hosting stopped") else try {
        command(JSONObject().put("id","notification_stop_${SystemClock.elapsedRealtime()}").put("op","stop").put("payload",JSONObject()),messenger)
      }catch(_:Exception){failClosed("Hosting stopped")}
    }
    else if((Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED)) {
      foreground()
      main.postDelayed({
        // A failed UI bind must not strand an idle foreground service, nor
        // stop a host already running when another UI attaches.
        if(!active && !starting){releaseHosting();stopSelf()}
      },10_000)
    }
    else stopSelf()
    return START_NOT_STICKY
  }
  private fun reply(target:Messenger,value:JSONObject){runCatching{target.send(Message.obtain(null,RESPONSE).apply { data=Bundle().apply { putString("json",value.toString()) } })}}
  private fun result(id:String,target:Messenger,value:JSONObject){reply(target,JSONObject().put("id",id).put("ok",true).put("result",value))}
  private fun command(value:JSONObject,target:Messenger){
    val id=value.getString("id");require(id.matches(Regex("[A-Za-z0-9_-]{1,80}")))
    val op=value.getString("op");require(op in setOf("start","stop","status","pairing-list","approve","reject","local-pair"))
    require(!pending.containsKey(id) && pending.size<16)
    if(!(Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED)){result(id,target,JSONObject().put("state","unavailable").put("available",false).put("message","Android hosting requires Android 8 or newer and an enabled reviewed runtime"));return}
    if(runtime==null && (op=="status" || op=="stop")){result(id,target,JSONObject().put("state","stopped").put("available",true));return}
    var launch=false
    if(op=="start"){
      check(!active && !starting);starting=true
      foreground()
      lateinit var selected:HostNetwork
      selected=HostNetwork(this){main.post{
        // A callback can already be queued when a previous network is closed.
        // It must not stop a subsequently started host or an already stopped one.
        if(selected.callbackGate.mayStop(network?.callbackGate,active,starting))
          failClosed("Wi-Fi changed; hosting stopped")
      }}
      network=selected
      val payload=value.getJSONObject("payload")
      val name=payload.optString("serverName","Game Hub");require(name.length in 1..80)
      payload.put("network",selected.acquire()).put("identity",vault.load() ?: JSONObject.NULL)
      if(runtime==null){runtime=NodeRuntime(this,{ frame->main.post{received(frame)} },{main.post{failClosed("Host runtime stopped")}});launch=true}
    }
    val node=runtime ?: error("Host not running")
    pending[id]=target;pendingOps[id]=op
    value.put("op", mapOf("status" to "getStatus", "pairing-list" to "listPairingRequests", "approve" to "approvePairing", "reject" to "rejectPairing", "local-pair" to "issueLocalPairing")[op] ?: op)
    io.execute { try {if(launch)node.start();node.send(value)}catch(_:Exception){main.post{failClosed("Host control failed")}} }
    main.postDelayed({if(pending.containsKey(id))failClosed("Host command timed out")},30_000)
  }
  private fun received(frame:JSONObject){
    if(frame.optString("event")=="saveIdentity"){
      val id=frame.optString("id");if(!id.matches(Regex("[A-Za-z0-9_-]{1,80}"))){failClosed("Invalid identity event");return}
      io.execute {try {vault.save(frame.getJSONObject("identity"));runtime?.send(JSONObject().put("id",id).put("op","identitySaved").put("payload",JSONObject().put("ok",true)))}catch(_:Exception){main.post{failClosed("Host identity could not be saved")}}}
      return
    }
    val id=frame.optString("id");val target=pending.remove(id) ?: return
    val operation=pendingOps.remove(id)
    val state=frame.optJSONObject("result")?.optString("state")
    if(state=="hosting"){active=true;starting=false;acquireWake()}
    if(state=="stopped"){active=false;starting=false;releaseHosting();stopSelf();if(notificationStopping)terminateHostProcess()}
    if(!frame.optBoolean("ok",false) && (operation=="start" || operation=="stop")){
      reply(target,frame);failClosed("Host startup or shutdown failed");return
    }
    reply(target,frame)
  }
  private val renew=object:Runnable{override fun run(){if(active){wake?.acquire(300_000);main.postDelayed(this,240_000)}}}
  private fun acquireWake(){if(wake==null)wake=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"GameHub:Host").apply{setReferenceCounted(false)};main.removeCallbacks(renew);renew.run()}
  private fun foreground(){
    val manager=getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL,"Game Hub hosting",NotificationManager.IMPORTANCE_LOW))
    val stop=PendingIntent.getService(this,0,Intent(this,HostService::class.java).setAction(STOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notification=Notification.Builder(this,CHANNEL).setContentTitle("Game Hub hosting")
      .setContentText("Players depend on this device. Stop disconnects them.").setSmallIcon(android.R.drawable.stat_notify_sync)
      .setOngoing(true).addAction(Notification.Action.Builder(null,"Stop hosting",stop).build()).build()
    if(Build.VERSION.SDK_INT>=29)startForeground(8443,notification,ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) else startForeground(8443,notification)
  }
  private fun releaseHosting(){main.removeCallbacks(renew);wake?.let{if(it.isHeld)it.release()};wake=null;network?.close();network=null;stopForeground(STOP_FOREGROUND_REMOVE)}
  private fun failClosed(reason:String){
    active=false;starting=false;releaseHosting();runtime?.close()
    pending.forEach{(id,target)->reply(target,JSONObject().put("id",id).put("ok",false).put("error",JSONObject().put("code","host-stopped").put("message",reason)))};pending.clear();pendingOps.clear()
    stopSelf();terminateHostProcess()
  }
  private fun terminateHostProcess(){
    // Never terminate UI process even if a manifest integration mistake occurs.
    val name=if(Build.VERSION.SDK_INT>=28)Application.getProcessName() else getSystemService(ActivityManager::class.java).runningAppProcesses?.firstOrNull{it.pid==Process.myPid()}?.processName
    if(name=="$packageName:gamehub_host")main.postDelayed({Process.killProcess(Process.myPid())},100)
  }
  override fun onDestroy(){releaseHosting();runtime?.close();io.shutdownNow();terminateHostProcess();super.onDestroy()}
}
