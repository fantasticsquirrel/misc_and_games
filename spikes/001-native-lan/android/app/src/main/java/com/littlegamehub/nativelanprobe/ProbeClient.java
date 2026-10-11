package com.littlegamehub.nativelanprobe;

import android.util.Base64;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Locale;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

final class ProbeClient {
    interface Progress {
        void update(String message);
    }

    private static final int CONNECT_TIMEOUT_MS = 4_000;
    private static final int READ_TIMEOUT_MS = 4_000;
    private static final int MAX_RESPONSE_BYTES = 2_048;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final String token;
    private final SSLSocketFactory socketFactory;
    private final ConnectionGate connectionGate = new ConnectionGate();

    ProbeClient(String token) throws Exception {
        if (!token.matches("[A-Za-z0-9_-]{43}")) {
            throw new IllegalArgumentException("Admission token must be a 32-byte base64url value");
        }
        this.token = token;
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new PinningTrustManager[]{
            new PinningTrustManager(BuildConfig.PROBE_SPKI_SHA256, BuildConfig.PROBE_HOST)
        }, RANDOM);
        socketFactory = context.getSocketFactory();
    }

    void cancel() {
        Object connection = connectionGate.cancel();
        if (connection instanceof SSLSocket) {
            try {
                ((SSLSocket) connection).close();
            } catch (IOException ignored) {
                // Closing is best-effort cancellation; no credentials or payloads are logged.
            }
        } else if (connection instanceof HttpsURLConnection) {
            ((HttpsURLConnection) connection).disconnect();
        }
    }

    void runEvidenceSequence(Progress progress) throws Exception {
        ensureActive();
        JSONObject health = httpsRequest("GET", "/health", null);
        if (!"ok".equals(health.optString("status")) || !"https".equals(health.optString("transport"))) {
            throw new IOException("Unexpected HTTPS health response");
        }
        progress.update("PASS  HTTPS health (pinned TLS + hostname)");

        String httpsNonce = nonce();
        JSONObject probe = httpsRequest("POST", "/probe", new JSONObject().put("nonce", httpsNonce));
        requireNonceEcho(probe, httpsNonce, "HTTPS");
        progress.update("PASS  HTTPS nonce echo");

        String firstNonce = nonce();
        requireNonceEcho(webSocketNonce(firstNonce), firstNonce, "WSS");
        progress.update("PASS  WSS nonce echo");

        ensureActive();
        String reconnectNonce = nonce();
        requireNonceEcho(webSocketNonce(reconnectNonce), reconnectNonce, "WSS reconnect");
        progress.update("PASS  WSS new-connection reconnect echo");
    }

    private JSONObject httpsRequest(String method, String path, JSONObject requestBody) throws Exception {
        ensureActive();
        URL url = new URL("https", BuildConfig.PROBE_HOST, BuildConfig.PROBE_PORT, path);
        HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
        if (!connectionGate.register(connection)) {
            connection.disconnect();
            throw new IOException("Probe cancelled while app was not visible");
        }
        try {
            connection.setSSLSocketFactory(socketFactory);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Origin", BuildConfig.PROBE_ORIGIN);
            connection.setRequestProperty("Accept", "application/json");
            if (requestBody != null) {
                byte[] bytes = requestBody.toString().getBytes(StandardCharsets.UTF_8);
                if (bytes.length > 512) throw new IOException("Request exceeds local bound");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(bytes);
                }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            byte[] response = readBounded(stream, MAX_RESPONSE_BYTES);
            if (status != 200) throw new IOException("HTTPS request rejected with status " + status);
            return new JSONObject(new String(response, StandardCharsets.UTF_8));
        } finally {
            connectionGate.clear(connection);
            connection.disconnect();
        }
    }

    private JSONObject webSocketNonce(String nonce) throws Exception {
        ensureActive();
        SSLSocket socket = (SSLSocket) socketFactory.createSocket();
        if (!connectionGate.register(socket)) {
            socket.close();
            throw new IOException("Probe cancelled while app was not visible");
        }
        try {
            socket.setSoTimeout(READ_TIMEOUT_MS);
            socket.connect(new InetSocketAddress(BuildConfig.PROBE_HOST, BuildConfig.PROBE_PORT), CONNECT_TIMEOUT_MS);
            SSLParameters parameters = socket.getSSLParameters();
            parameters.setEndpointIdentificationAlgorithm("HTTPS");
            socket.setSSLParameters(parameters);
            socket.startHandshake();

            String webSocketKey = Base64.encodeToString(randomBytes(16), Base64.NO_WRAP);
            String request = "GET /ws HTTP/1.1\r\n" +
                "Host: " + BuildConfig.PROBE_HOST + ":" + BuildConfig.PROBE_PORT + "\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Key: " + webSocketKey + "\r\n" +
                "Sec-WebSocket-Version: 13\r\n" +
                "Origin: " + BuildConfig.PROBE_ORIGIN + "\r\n" +
                "Authorization: Bearer " + token + "\r\n\r\n";
            OutputStream output = socket.getOutputStream();
            output.write(request.getBytes(StandardCharsets.US_ASCII));
            output.flush();

            BufferedInputStream input = new BufferedInputStream(socket.getInputStream());
            String responseHeaders = readHeaders(input);
            validateUpgrade(responseHeaders, webSocketKey);
            writeMaskedText(output, new JSONObject().put("nonce", nonce).toString());
            JSONObject response = new JSONObject(readTextFrame(input));
            writeMaskedClose(output);
            return response;
        } finally {
            connectionGate.clear(socket);
            socket.close();
        }
    }

    private static void validateUpgrade(String headers, String key) throws Exception {
        String[] lines = headers.split("\r\n");
        if (lines.length < 4 || !lines[0].startsWith("HTTP/1.1 101 ")) {
            throw new IOException("WSS upgrade was rejected");
        }
        String expectedAccept = Base64.encodeToString(
            MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)),
            Base64.NO_WRAP
        );
        boolean upgrade = false;
        boolean connection = false;
        boolean accept = false;
        for (int index = 1; index < lines.length; index++) {
            int separator = lines[index].indexOf(':');
            if (separator <= 0) continue;
            String name = lines[index].substring(0, separator).trim().toLowerCase(Locale.ROOT);
            String value = lines[index].substring(separator + 1).trim();
            if (name.equals("upgrade") && value.equalsIgnoreCase("websocket")) upgrade = true;
            if (name.equals("connection") && value.equalsIgnoreCase("upgrade")) connection = true;
            if (name.equals("sec-websocket-accept") && MessageDigest.isEqual(
                value.getBytes(StandardCharsets.US_ASCII), expectedAccept.getBytes(StandardCharsets.US_ASCII))) accept = true;
        }
        if (!upgrade || !connection || !accept) throw new IOException("Invalid WSS upgrade response");
    }

    private static String readHeaders(InputStream input) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int state = 0;
        while (bytes.size() < 8_192) {
            int value = input.read();
            if (value == -1) throw new EOFException("WSS handshake ended early");
            bytes.write(value);
            state = switch (state) {
                case 0 -> value == '\r' ? 1 : 0;
                case 1 -> value == '\n' ? 2 : 0;
                case 2 -> value == '\r' ? 3 : 0;
                case 3 -> value == '\n' ? 4 : 0;
                default -> state;
            };
            if (state == 4) return new String(bytes.toByteArray(), StandardCharsets.US_ASCII);
        }
        throw new IOException("WSS response headers exceed bound");
    }

    private static void writeMaskedText(OutputStream output, String text) throws IOException {
        byte[] payload = text.getBytes(StandardCharsets.UTF_8);
        if (payload.length > 125) throw new IOException("WSS request exceeds local bound");
        byte[] mask = randomBytes(4);
        output.write(0x81);
        output.write(0x80 | payload.length);
        output.write(mask);
        for (int index = 0; index < payload.length; index++) output.write(payload[index] ^ mask[index % 4]);
        output.flush();
    }

    private static void writeMaskedClose(OutputStream output) throws IOException {
        byte[] mask = randomBytes(4);
        output.write(new byte[]{(byte) 0x88, (byte) 0x82});
        output.write(mask);
        output.write((0x03 ^ mask[0]) & 0xff);
        output.write((0xe8 ^ mask[1]) & 0xff);
        output.flush();
    }

    private static String readTextFrame(InputStream input) throws IOException {
        int first = input.read();
        int second = input.read();
        if (first == -1 || second == -1) throw new EOFException("WSS response ended early");
        if ((first & 0x80) == 0 || (first & 0x0f) != 1 || (second & 0x80) != 0) {
            throw new IOException("Unexpected WSS response frame");
        }
        int length = second & 0x7f;
        if (length == 126) {
            int high = input.read();
            int low = input.read();
            if (high == -1 || low == -1) throw new EOFException("WSS response ended early");
            length = (high << 8) | low;
        } else if (length == 127) {
            throw new IOException("WSS response exceeds bound");
        }
        if (length > 512) throw new IOException("WSS response exceeds bound");
        return new String(readExactly(input, length), StandardCharsets.UTF_8);
    }

    private static byte[] readExactly(InputStream input, int length) throws IOException {
        byte[] bytes = new byte[length];
        int offset = 0;
        while (offset < length) {
            int count = input.read(bytes, offset, length - offset);
            if (count == -1) throw new EOFException("Response ended early");
            offset += count;
        }
        return bytes;
    }

    private static byte[] readBounded(InputStream input, int maximum) throws IOException {
        if (input == null) return new byte[0];
        try (input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[512];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > maximum) throw new IOException("Response exceeds bound");
                output.write(buffer, 0, count);
            }
            return output.toByteArray();
        }
    }

    private static byte[] randomBytes(int count) {
        byte[] bytes = new byte[count];
        RANDOM.nextBytes(bytes);
        return bytes;
    }

    private static String nonce() {
        return Base64.encodeToString(randomBytes(18), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }

    private static void requireNonceEcho(JSONObject response, String expected, String transport) throws Exception {
        if (!"nonce.echo".equals(response.optString("type")) || !expected.equals(response.optString("nonce"))) {
            throw new IOException(transport + " nonce echo mismatch");
        }
    }

    private void ensureActive() throws IOException {
        if (connectionGate.isCancelled()) throw new IOException("Probe cancelled while app was not visible");
    }
}
