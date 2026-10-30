package com.littlegamehub.lanhost

import org.junit.Assert.*
import org.junit.Test

class HostNetworkCallbackGateTest {
  @Test fun `current network loss stops both starting and active hosts`(){
    val current=HostNetworkCallbackGate()
    assertTrue(current.mayStop(current,false,true))
    assertTrue(current.mayStop(current,true,false))
    assertFalse(current.mayStop(current,false,false))
  }
  @Test fun `closed network never delivers fresh callbacks`(){
    val gate=HostNetworkCallbackGate();var delivered=0
    gate.dispatch{delivered++};gate.close();gate.close()
    gate.dispatch{delivered++}
    assertEquals(1,delivered)
    assertFalse(gate.mayStop(gate,true,true))
  }
  @Test fun `queued loss before stop cannot kill restarted host`(){
    val old=HostNetworkCallbackGate();var current:HostNetworkCallbackGate?=old
    var active=true;var starting=false;var stopped=0
    val queue=mutableListOf<()->Unit>()
    old.dispatch{queue.add{if(old.mayStop(current,active,starting))stopped++}}
    old.close();current=HostNetworkCallbackGate();active=false;starting=true
    queue.forEach{it()}
    assertEquals(0,stopped)
    assertTrue(current.mayStop(current,active,starting))
  }
  @Test fun `replaced network cannot stop current host even before close propagates`(){
    val old=HostNetworkCallbackGate();val current=HostNetworkCallbackGate()
    assertFalse(old.mayStop(current,true,false))
    assertFalse(old.mayStop(null,false,true))
  }
}
