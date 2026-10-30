package com.littlegamehub.lanhost

/** One lifetime per selected network. Also recheck on the service's main queue. */
internal class HostNetworkCallbackGate {
  @Volatile private var closed=false
  fun close(){closed=true}
  fun dispatch(callback:()->Unit){if(!closed)callback()}
  fun mayStop(current:HostNetworkCallbackGate?,active:Boolean,starting:Boolean):Boolean =
    !closed && this===current && (active || starting)
}
