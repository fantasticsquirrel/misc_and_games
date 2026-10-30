package com.littlegamehub.lanhost
import android.Manifest
import android.content.*
import android.content.pm.PackageManager
import android.os.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

class LanHostModule : Module() {
  private val main=Handler(Looper.getMainLooper())
  private var remote:Messenger?=null
  private var bound=false
  private var permissionPending:Promise?=null
  private var disposed=false
  private var permissionResumeCleanup:(() -> Unit)?=null
  private val pending=mutableMapOf<String,Promise>()
  private val queued=mutableListOf<String>()
  private val replies=Messenger(object:Handler(Looper.getMainLooper()){
    override fun handleMessage(message:Message){
      if(message.what!=HostService.RESPONSE || message.sendingUid!=appContext.reactContext?.applicationInfo?.uid)return
      val json=message.data.getString("json") ?: return
      if(json.toByteArray().size>FrameCodec.MAX_BYTES){disconnect("Host response exceeded limit");return}
      runCatching {
        val response=JSONObject(json)
        val context=appContext.reactContext
        if(response.optJSONObject("result")?.optString("state")=="hosting" && Build.VERSION.SDK_INT>=33 && context?.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
          response.getJSONObject("result").put("message","Notifications are off. Stop hosting in Game Hub or Android Active apps.")
        pending.remove(response.getString("id"))?.resolve(response.toString())
      }
    }
  })
  private val connection=object:ServiceConnection{
    override fun onServiceConnected(name:ComponentName,binder:IBinder){remote=Messenger(binder);val copy=queued.toList();queued.clear();copy.forEach{send(it)}}
    override fun onServiceDisconnected(name:ComponentName){disconnect("Host service disconnected")}
    override fun onBindingDied(name:ComponentName){disconnect("Host service binding ended")}
    override fun onNullBinding(name:ComponentName){disconnect("Host service unavailable")}
  }
  override fun definition()=ModuleDefinition {
    Name("ExpoLanHost")
    Function("capability") { mapOf("available" to (Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED),"reason" to if((Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED)) "" else "Android hosting requires Android 8 or newer and an enabled reviewed runtime") }
    AsyncFunction("request") { id:String,op:String,payload:String,promise:Promise ->
      main.post { request(id,op,payload,promise) }
    }
    OnDestroy { main.post { disposed=true;permissionResumeCleanup?.invoke();permissionResumeCleanup=null;permissionPending?.reject("ERR_HOST_DETACHED","Host UI detached",null);permissionPending=null;disconnect("Host UI detached") } }
  }
  private fun request(id:String,op:String,payload:String,promise:Promise,permissionsChecked:Boolean=false){
    try {
      check(!disposed){"Host UI detached"}
      require(id.matches(Regex("[A-Za-z0-9_-]{1,80}")) && !pending.containsKey(id) && pending.size<16)
      require(op in setOf("status","start","stop","pairing-list","approve","reject","local-pair"))
      require(payload.toByteArray().size<FrameCodec.MAX_BYTES-512)
      val value=JSONObject().put("id",id).put("op",op).put("payload",JSONObject(payload))
      if(!(Build.VERSION.SDK_INT >= 26 && BuildConfig.HOST_RUNTIME_VERIFIED)){promise.resolve(JSONObject().put("id",id).put("ok",true).put("result",JSONObject().put("state","unavailable").put("available",false).put("message","Android hosting requires Android 8 or newer and an enabled reviewed runtime")).toString());return}
      val context=appContext.reactContext ?: error("Android context unavailable")
      if(op=="start"){
        if(!HostActivityGate.canStart(appContext.currentActivity)){promise.reject("ERR_HOST_BACKGROUND","Open Game Hub before starting hosting",null);return}
        val localRequired=Build.VERSION.SDK_INT>=37 && context.applicationInfo.targetSdkVersion>=37
        val needed=mutableListOf<String>()
        if(localRequired && context.checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK")!=PackageManager.PERMISSION_GRANTED)needed.add("android.permission.ACCESS_LOCAL_NETWORK")
        if(Build.VERSION.SDK_INT>=33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)needed.add(Manifest.permission.POST_NOTIFICATIONS)
        if(!permissionsChecked && needed.isNotEmpty()){
          check(permissionPending==null){"Wait for the hosting permission request"}
          val manager=appContext.permissions ?: error("Permission manager unavailable")
          permissionPending=promise
          try { manager.askForPermissions({ _ -> main.post {
            if(permissionPending===promise)resumeAfterPermission(id,op,payload,promise)
          } },*needed.toTypedArray()) } catch(e:Exception){permissionPending=null;throw e}
          return
        }
        if(localRequired)check(context.checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK")==PackageManager.PERMISSION_GRANTED){"Local network permission was denied; hosting has not started"}
        // Notification denial does not prohibit FGS. The result explains the
        // Android Active apps stop affordance instead of blocking LAN hosting.
        context.startForegroundService(Intent(context,HostService::class.java))
      }
      pending[id]=promise
      main.postDelayed({
        pending.remove(id)?.let { timedOut ->
          queued.removeAll { runCatching { JSONObject(it).optString("id") == id }.getOrDefault(true) }
          timedOut.reject("ERR_HOST_TIMEOUT","Host request timed out",null)
        }
      },35_000)
      if(remote!=null)send(value.toString()) else {
        queued.add(value.toString())
        if(!bound){bound=context.bindService(Intent(context,HostService::class.java),connection,Context.BIND_AUTO_CREATE);check(bound){"Unable to bind host service"}}
      }
    }catch(e:Exception){pending.remove(id);queued.removeAll { runCatching { JSONObject(it).optString("id") == id }.getOrDefault(true) };promise.reject("ERR_HOST_REQUEST",e.message ?: "Hosting unavailable",null)}
  }
  // React Native Modal uses a separate Dialog window. It legitimately takes
  // focus from its resumed owner Activity, so window focus is not foreground
  // eligibility. Keep background starts fail-closed using the Activity lifecycle.
  private fun resumeAfterPermission(id:String,op:String,payload:String,promise:Promise){
    val activity=appContext.currentActivity
    val owner=activity as? LifecycleOwner
    if(activity==null || owner==null || activity.isFinishing || activity.isDestroyed){permissionPending=null;promise.reject("ERR_HOST_BACKGROUND","Open Game Hub before starting hosting",null);return}
    if(HostActivityGate.canStart(activity)){permissionPending=null;request(id,op,payload,promise,true);return}
    // Android may deliver permission results before onResume. Wait only for
    // this same Activity's actual resume; a timer never starts hosting itself.
    val lifecycle=owner.lifecycle
    lateinit var listener:LifecycleEventObserver
    fun cleanup(){lifecycle.removeObserver(listener);permissionResumeCleanup=null}
    listener=LifecycleEventObserver { _,event ->
      if(permissionPending===promise){
        if(event==Lifecycle.Event.ON_DESTROY){
          cleanup();permissionPending=null;promise.reject("ERR_HOST_BACKGROUND","Open Game Hub before starting hosting",null)
        }else if(HostActivityGate.canStart(activity) && appContext.currentActivity===activity){
          cleanup();permissionPending=null;request(id,op,payload,promise,true)
        }
      }
    }
    permissionResumeCleanup={cleanup()};lifecycle.addObserver(listener)
    main.postDelayed({if(permissionPending===promise){cleanup();permissionPending=null;promise.reject("ERR_HOST_BACKGROUND","Return to Game Hub and start hosting again",null)}},3_000)
  }
  private fun send(value:String){try {remote?.send(Message.obtain(null,HostService.REQUEST).apply{replyTo=replies;data=Bundle().apply{putString("json",value)}}) ?: error("Host service unavailable")}catch(_:Exception){disconnect("Host service disconnected")}}
  private fun disconnect(message:String){
    pending.values.forEach{it.reject("ERR_HOST_DISCONNECTED",message,null)};pending.clear();queued.clear();remote=null
    if(bound){runCatching{appContext.reactContext?.unbindService(connection)};bound=false}
  }
}
