package com.littlegamehub.lanclient

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLHandshakeException
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class NativeLanCoreTest {
  @Test fun cancelBeforeAttachAndAttachBeforeCancelBothCancelTheOwnedCall() {
    repeat(500) { iteration ->
      val registry=ScopedCallRegistry(2,TimeUnit.SECONDS.toNanos(1))
      val state=registry.begin("request_$iteration",System.nanoTime())
      val cancelled=AtomicBoolean(false)
      val start=CountDownLatch(1)
      val attach=Thread { start.await();state.attach { cancelled.set(true) } }
      val cancel=Thread { start.await();registry.cancel("request_$iteration") }
      attach.start();cancel.start();start.countDown();attach.join();cancel.join()
      assertTrue(cancelled.get());registry.finish("request_$iteration",state);assertEquals(0,registry.size())
    }
  }

  @Test fun registryIsBoundedAndFinishedRequestsLeaveNoTombstone() {
    val registry=ScopedCallRegistry(1,TimeUnit.SECONDS.toNanos(1))
    val first=registry.begin("request_first",1)
    try { registry.begin("request_second",2);fail("bound not enforced") } catch (_:IllegalStateException) {}
    registry.cancel("request_first");registry.finish("request_first",first);registry.begin("request_second",3);assertEquals(1,registry.size());registry.cancelAll();assertEquals(0,registry.size())
  }

  @Test fun expiredLateAttachedCallsAreCancelledAndCapacityIsAtomic() {
    val registry=ScopedCallRegistry(1,10)
    val expired=registry.begin("expired",1)
    registry.begin("replacement",12)
    val lateCancelled=AtomicBoolean(false)
    assertTrue(!expired.attach { lateCancelled.set(true) })
    assertTrue(lateCancelled.get())
    registry.cancelAll()

    repeat(100) { iteration ->
      val bounded=ScopedCallRegistry(1,TimeUnit.MINUTES.toNanos(1))
      val ready=CountDownLatch(8);val start=CountDownLatch(1);val admitted=AtomicInteger(0)
      val threads=(0 until 8).map { contender -> Thread {
        ready.countDown();start.await()
        try { bounded.begin("$iteration-$contender",System.nanoTime());admitted.incrementAndGet() } catch (_:IllegalStateException) {}
      } }
      threads.forEach { it.start() };assertTrue(ready.await(1,TimeUnit.SECONDS));start.countDown();threads.forEach { it.join() }
      assertEquals(1,admitted.get());assertEquals(1,bounded.size());bounded.cancelAll()
    }
  }

  @Test fun actualPinnedCoreEnforcesAnAbsoluteSlowBodyDeadlineAndClosesResources() {
    val certificate=HeldCertificate.Builder().commonName("127.0.0.1").addSubjectAlternativeName("127.0.0.1").build()
    val serverCertificates=HandshakeCertificates.Builder().heldCertificate(certificate).build()
    val server=MockWebServer();server.useHttps(serverCertificates.sslSocketFactory(),false)
    server.enqueue(MockResponse().setHeader("Content-Type","application/json").setBody("{\"ok\":true}"));
    server.enqueue(MockResponse().setHeader("Content-Type","application/json").setBody("{\"slow\":true}").throttleBody(1,200,TimeUnit.MILLISECONDS));server.start()
    val pin=okhttp3.CertificatePinner.pin(certificate.certificate)
    val positive=PinnedHttpClientFactory.build("127.0.0.1",byteArrayOf(127,0,0,1),pin,1_000)
    val url="https://127.0.0.1:${server.port}/v1/server"
    positive.client.newCall(Request.Builder().url(url).build()).execute().use { response -> assertEquals(200,response.code);assertEquals("{\"ok\":true}",response.body?.string()) }
    assertEquals("/v1/server",server.takeRequest(1,TimeUnit.SECONDS)?.path);positive.close()
    val owned=PinnedHttpClientFactory.build("127.0.0.1",byteArrayOf(127,0,0,1),pin,150)
    val started=System.nanoTime()
    try {
      owned.client.newCall(Request.Builder().url(url).build()).execute().use { it.body?.string() }
      fail("slow response exceeded the absolute deadline")
    } catch (error:IOException) {
      assertTrue(error is InterruptedIOException)
      assertTrue(error.message?.contains("timeout",ignoreCase=true)==true)
      assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started)<1_000)
    } finally { assertEquals("/v1/server",server.takeRequest(1,TimeUnit.SECONDS)?.path);owned.close();server.shutdown() }
    assertTrue(owned.client.dispatcher.executorService.isShutdown)
    assertEquals(0,owned.client.connectionPool.connectionCount())
  }

  @Test fun actualPinnedCoreAcceptsBodylessPostAndPutRoutes() {
    val certificate=HeldCertificate.Builder().commonName("127.0.0.1").addSubjectAlternativeName("127.0.0.1").build()
    val certificates=HandshakeCertificates.Builder().heldCertificate(certificate).build()
    val server=MockWebServer();server.useHttps(certificates.sslSocketFactory(),false);server.enqueue(MockResponse().setBody("{}"));server.enqueue(MockResponse().setBody("{}"));server.start()
    val owned=PinnedHttpClientFactory.build("127.0.0.1",byteArrayOf(127,0,0,1),okhttp3.CertificatePinner.pin(certificate.certificate),1_000)
    try {
      for((method,path) in listOf("POST" to "/v1/rooms/11111111-1111-4111-8111-111111111111/start","PUT" to "/v1/rooms/11111111-1111-4111-8111-111111111111/seats/0")) {
        owned.client.newCall(PinnedHttpClientFactory.request("https://127.0.0.1:${server.port}$path",method,null,null)).execute().close()
        val recorded=server.takeRequest(1,TimeUnit.SECONDS)!!;assertEquals(method,recorded.method);assertEquals(0,recorded.bodySize)
      }
    } finally { owned.close();server.shutdown() }
  }

  @Test fun actualPinnedRequestsRejectWrongPinWrongSanAndExpiredCertificate() {
    fun rejected(certificate:HeldCertificate,pin:String) {
      val certificates=HandshakeCertificates.Builder().heldCertificate(certificate).build()
      val server=MockWebServer();server.useHttps(certificates.sslSocketFactory(),false);server.enqueue(MockResponse().setBody("{}"));server.start()
      val owned=PinnedHttpClientFactory.build("127.0.0.1",byteArrayOf(127,0,0,1),pin,1_000)
      try { owned.client.newCall(Request.Builder().url("https://127.0.0.1:${server.port}/v1/server").build()).execute().close();fail("untrusted certificate succeeded") }
      catch (error:IOException) { assertTrue(error is SSLHandshakeException) } finally { owned.close();server.shutdown() }
    }
    val valid=HeldCertificate.Builder().commonName("127.0.0.1").addSubjectAlternativeName("127.0.0.1").build()
    val other=HeldCertificate.Builder().commonName("other").addSubjectAlternativeName("127.0.0.1").build();rejected(valid,okhttp3.CertificatePinner.pin(other.certificate))
    val wrongSan=HeldCertificate.Builder().commonName("127.0.0.2").addSubjectAlternativeName("127.0.0.2").build();rejected(wrongSan,okhttp3.CertificatePinner.pin(wrongSan.certificate))
    val now=System.currentTimeMillis()
    val expired=HeldCertificate.Builder().commonName("127.0.0.1").addSubjectAlternativeName("127.0.0.1").validityInterval(now-20_000,now-10_000).build();rejected(expired,okhttp3.CertificatePinner.pin(expired.certificate))
  }

  @Test fun endpointPolicyRejectsPublicDnsAndIpv6() {
    assertEquals(listOf<Byte>(127,0,0,1),LanClientModule.privateIpv4("127.0.0.1").toList())
    for(host in listOf("example.com","8.8.8.8","::1","0.0.0.0","192.168.001.2")) {
      try { LanClientModule.privateIpv4(host);fail("accepted $host") } catch (_:IllegalArgumentException) {}
    }
  }
}
