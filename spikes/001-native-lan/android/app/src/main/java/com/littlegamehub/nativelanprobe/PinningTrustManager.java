package com.littlegamehub.nativelanprobe;

import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Base64;
import java.util.Collection;
import java.util.List;

import javax.net.ssl.X509TrustManager;

// This spike deliberately authorizes one build-time SPKI, checks its validity,
// requires its numeric IP SAN, and leaves platform hostname verification enabled.
@SuppressWarnings("CustomX509TrustManager")
final class PinningTrustManager implements X509TrustManager {
    private final byte[] expectedPublicKeyHash;
    private final byte[] expectedIpAddress;

    PinningTrustManager(String expectedBase64Sha256, String expectedNumericIp) {
        expectedPublicKeyHash = Base64.getDecoder().decode(expectedBase64Sha256);
        if (expectedPublicKeyHash.length != 32) {
            throw new IllegalArgumentException("The configured SHA-256 pin is invalid");
        }
        expectedIpAddress = parseIpv4(expectedNumericIp);
    }

    @Override
    public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
        throw new CertificateException("Client certificates are not accepted");
    }

    @Override
    public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
        if (chain == null || chain.length == 0 || authType == null || authType.isEmpty()) {
            throw new CertificateException("Server certificate chain is missing");
        }
        X509Certificate leaf = chain[0];
        leaf.checkValidity();
        requireExpectedIpSan(leaf);
        try {
            byte[] actual = MessageDigest.getInstance("SHA-256").digest(leaf.getPublicKey().getEncoded());
            if (!MessageDigest.isEqual(expectedPublicKeyHash, actual)) {
                throw new CertificateException("Server public key pin mismatch");
            }
        } catch (CertificateException error) {
            throw error;
        } catch (Exception error) {
            throw new CertificateException("Unable to verify server public key pin", error);
        }
    }

    @Override
    public X509Certificate[] getAcceptedIssuers() {
        return new X509Certificate[0];
    }

    private void requireExpectedIpSan(X509Certificate certificate) throws CertificateException {
        Collection<List<?>> names = certificate.getSubjectAlternativeNames();
        if (names != null) {
            for (List<?> name : names) {
                if (name.size() < 2 || !(name.get(0) instanceof Integer) || ((Integer) name.get(0)) != 7) continue;
                byte[] candidate = null;
                Object value = name.get(1);
                if (value instanceof String) {
                    try {
                        candidate = parseIpv4((String) value);
                    } catch (IllegalArgumentException ignored) {
                        // An IP SAN that is not canonical IPv4 cannot authorize this IPv4-only spike.
                    }
                } else if (value instanceof byte[] && ((byte[]) value).length == 4) {
                    candidate = (byte[]) value;
                }
                if (candidate != null && MessageDigest.isEqual(expectedIpAddress, candidate)) return;
            }
        }
        throw new CertificateException("Server certificate does not contain the configured IP SAN");
    }

    private static byte[] parseIpv4(String value) {
        if (value == null || !value.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            throw new IllegalArgumentException("Expected host must be canonical numeric IPv4");
        }
        String[] parts = value.split("\\.", -1);
        byte[] address = new byte[4];
        for (int index = 0; index < parts.length; index++) {
            if (parts[index].length() > 1 && parts[index].startsWith("0")) {
                throw new IllegalArgumentException("Expected host must be canonical numeric IPv4");
            }
            int octet = Integer.parseInt(parts[index]);
            if (octet > 255) throw new IllegalArgumentException("Expected host must be canonical numeric IPv4");
            address[index] = (byte) octet;
        }
        return address;
    }
}
