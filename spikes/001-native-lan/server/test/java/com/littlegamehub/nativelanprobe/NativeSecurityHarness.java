package com.littlegamehub.nativelanprobe;

import java.io.FileInputStream;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Base64;

public final class NativeSecurityHarness {
    public static void main(String[] arguments) throws Exception {
        if (arguments.length != 4) throw new AssertionError("expected four certificate paths");
        X509Certificate correct = certificate(arguments[0]);
        X509Certificate wrongKey = certificate(arguments[1]);
        X509Certificate wrongSan = certificate(arguments[2]);
        X509Certificate expired = certificate(arguments[3]);

        PinningTrustManager manager = new PinningTrustManager(pin(correct), "127.0.0.1");
        manager.checkServerTrusted(new X509Certificate[]{correct}, "RSA");
        expectCertificateFailure(() -> manager.checkServerTrusted(new X509Certificate[]{wrongKey}, "RSA"));
        expectCertificateFailure(() -> manager.checkServerTrusted(new X509Certificate[]{wrongSan}, "RSA"));

        PinningTrustManager expiredManager = new PinningTrustManager(pin(expired), "127.0.0.1");
        expectCertificateFailure(() -> expiredManager.checkServerTrusted(new X509Certificate[]{expired}, "RSA"));

        ConnectionGate gate = new ConnectionGate();
        Object first = new Object();
        Object second = new Object();
        require(gate.register(first), "first connection should register");
        require(!gate.register(second), "second connection must not replace active connection");
        gate.clear(second);
        require(gate.cancel() == first, "cancel must return the registered connection");
        require(gate.isCancelled(), "gate must remain cancelled");
        require(!gate.register(second), "late connection must be rejected after cancellation");
        gate.clear(first);
        require(gate.cancel() == null, "stale clear/cancel must not regain an owner");
    }

    private static X509Certificate certificate(String path) throws Exception {
        try (FileInputStream input = new FileInputStream(path)) {
            return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
        }
    }

    private static String pin(X509Certificate certificate) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(certificate.getPublicKey().getEncoded());
        return Base64.getEncoder().encodeToString(digest);
    }

    private static void expectCertificateFailure(CheckedRunnable action) throws Exception {
        try {
            action.run();
            throw new AssertionError("certificate validation unexpectedly passed");
        } catch (CertificateException expected) {
            // Expected fail-closed result.
        }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    @FunctionalInterface
    private interface CheckedRunnable {
        void run() throws Exception;
    }
}
