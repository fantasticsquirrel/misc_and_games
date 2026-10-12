package com.littlegamehub.lanclient;

import java.net.InetAddress;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Collection;
import java.util.List;
import javax.net.ssl.X509TrustManager;
import okio.ByteString;

/** Trust is scoped to one selected certificate public key and numeric IP SAN. */
public final class PinnedTrustManager implements X509TrustManager {
  private final byte[] expectedPin;
  private final String expectedIp;

  public PinnedTrustManager(String pin, String expectedIp) throws CertificateException {
    try {
      String value = pin.startsWith("sha256/") ? pin.substring(7) : pin;
      ByteString decoded = ByteString.decodeBase64(value);
      if (decoded == null) throw new IllegalArgumentException("Invalid base64");
      expectedPin = decoded.toByteArray();
    } catch (IllegalArgumentException error) {
      throw new CertificateException("Invalid certificate pin", error);
    }
    if (expectedPin.length != 32) throw new CertificateException("Invalid certificate pin");
    this.expectedIp = expectedIp;
  }

  @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
    throw new CertificateException("Client certificates are not accepted");
  }

  @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
    if (chain == null || chain.length == 0) throw new CertificateException("Missing server certificate");
    X509Certificate leaf = chain[0];
    leaf.checkValidity();
    try {
      byte[] actual = MessageDigest.getInstance("SHA-256").digest(leaf.getPublicKey().getEncoded());
      if (!MessageDigest.isEqual(expectedPin, actual)) throw new CertificateException("Certificate pin mismatch");
    } catch (CertificateException error) {
      throw error;
    } catch (Exception error) {
      throw new CertificateException("Unable to verify certificate pin", error);
    }
    if (!hasIpSubjectAlternativeName(leaf, expectedIp)) throw new CertificateException("Certificate IP identity mismatch");
  }

  private static boolean hasIpSubjectAlternativeName(X509Certificate certificate, String expected) throws CertificateException {
    try {
      byte[] expectedBytes = InetAddress.getByName(expected).getAddress();
      Collection<List<?>> names = certificate.getSubjectAlternativeNames();
      if (names == null) return false;
      for (List<?> name : names) {
        if (name.size() < 2 || !Integer.valueOf(7).equals(name.get(0))) continue;
        Object raw = name.get(1);
        if (raw instanceof String && MessageDigest.isEqual(expectedBytes, InetAddress.getByName((String) raw).getAddress())) return true;
        if (raw instanceof byte[] && MessageDigest.isEqual(expectedBytes, (byte[]) raw)) return true;
      }
      return false;
    } catch (Exception error) {
      throw new CertificateException("Unable to verify certificate IP identity", error);
    }
  }

  @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
}
