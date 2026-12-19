package io.akeyo.genie.qa;

import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

/** Foreground, in-memory link to the owner's Antigravity process on this phone. */
final class PhoneGoogle {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern CODE = Pattern.compile("GGA1-([1-9][0-9]{0,4})-([0-9a-f]{64})");
    private static final Pattern ID = Pattern.compile("[0-9a-f]{32}");
    private static final int MAX_FRAME = 1 << 20;
    private Link link;
    private Operation current;

    private static final class Failure extends IOException {
        Failure(String reason) { super(reason); }
    }

    private static final class Link {
        final int port;
        final SecretKeySpec key;
        String owner = "";

        Link(String code) throws IOException {
            Matcher match = CODE.matcher(code == null ? "" : code.trim());
            if (!match.matches()) throw new Failure("invalid");
            port = Integer.parseInt(match.group(1));
            if (port < 1024 || port > 65535) throw new Failure("invalid");
            byte[] bytes = new byte[32];
            String digits = match.group(2);
            for (int i = 0; i < bytes.length; ++i)
                bytes[i] = (byte)Integer.parseInt(digits.substring(i * 2, i * 2 + 2), 16);
            key = new SecretKeySpec(bytes, "HmacSHA256");
        }

        String signature(String value) throws Exception {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return hex(mac.doFinal(value.getBytes(StandardCharsets.US_ASCII)));
        }

        void verify(String message, JSONObject frame) throws Exception {
            String received = string(frame, "mac");
            if (frame.length() != 2 || !received.matches("[a-f0-9]{64}") ||
                !MessageDigest.isEqual(signature(message).getBytes(StandardCharsets.US_ASCII),
                                       received.getBytes(StandardCharsets.US_ASCII)))
                throw new IOException();
        }
    }

    private static final class Operation {
        final Link target;
        final String id;
        boolean stopped, submitted;
        Operation(Link target, String id) { this.target = target; this.id = id; }
        synchronized void submit() throws Failure {
            if (stopped || Thread.currentThread().isInterrupted()) throw new Failure("cancelled");
            submitted = true;
        }
        synchronized boolean stop() {
            if (stopped) return false;
            stopped = true;
            return submitted && !id.isEmpty();
        }
    }

    synchronized boolean connected() { return link != null; }
    synchronized String owner() { return link == null ? "" : link.owner; }

    void signIn(String code) throws IOException {
        Link candidate = new Link(code);
        Operation op = new Operation(candidate, "");
        synchronized (this) {
            if (current != null) throw new Failure("busy");
            link = null;
            current = op;
        }
        try {
            JSONObject result = exchange(candidate, new JSONObject().put("op", "probe"), op);
            String owner = string(result, "owner");
            if (result.length() != 2 || !ID.matcher(owner).matches()) throw new IOException();
            synchronized (this) {
                if (op.stopped) throw new Failure("cancelled");
                candidate.owner = owner;
                link = candidate;
            }
        } catch (Failure error) {
            throw error;
        } catch (Exception ignored) {
            throw new IOException("unavailable");
        } finally {
            synchronized (this) { current = null; }
        }
    }

    JSONObject reply(String session, String text) throws IOException {
        if (session == null) session = "";
        if (!session.isEmpty() && !ID.matcher(session).matches()) throw new Failure("resume");
        if (text == null || text.trim().isEmpty() || text.codePointCount(0, text.length()) > 12000)
            throw new Failure("invalid");
        Operation op;
        synchronized (this) {
            if (current != null) throw new Failure("busy");
            if (link == null) throw new Failure("signin");
            current = op = new Operation(link, nonce(16));
        }
        try {
            JSONObject request = new JSONObject().put("op", "send").put("id", op.id)
                .put("session", session).put("text", text);
            JSONObject response = exchange(op.target, request, op);
            String token = string(response, "session"), answer = string(response, "text");
            if (response.length() != 3 || !ID.matcher(token).matches() ||
                (!session.isEmpty() && !session.equals(token)) || answer.trim().isEmpty() ||
                answer.getBytes(StandardCharsets.UTF_8).length > 128 * 1024)
                throw new IOException();
            synchronized (this) {
                if (op.stopped || link != op.target) throw new Failure("cancelled");
            }
            return new JSONObject().put("session", token).put("text", answer);
        } catch (Failure error) {
            if (error.getMessage().matches("signin|subscription|credits|unavailable|missing|blocked|uncertain"))
                forget(op.target);
            throw error;
        } catch (Exception ignored) {
            forget(op.target);
            throw new IOException(op.submitted ? "uncertain" : "unavailable");
        } finally {
            synchronized (this) { current = null; }
        }
    }

    private synchronized void forget(Link target) {
        if (link == target) link = null;
    }

    // A delayed Stop always names the original operation, even after a reconnect.
    synchronized void cancel() {
        Operation op = current;
        if (op == null || !op.stop()) return;
        new Thread(() -> {
            try {
                exchange(op.target, new JSONObject().put("op", "cancel").put("id", op.id), null);
            } catch (Exception ignored) {
                forget(op.target);
            }
        }, "GenieGoogleStop").start();
    }

    synchronized void disconnect() {
        cancel();
        link = null;
    }

    private static String string(JSONObject obj, String name) {
        Object value = obj.opt(name);
        return value instanceof String ? (String)value : "";
    }

    private static String nonce(int size) {
        byte[] bytes = new byte[size];
        RANDOM.nextBytes(bytes);
        return hex(bytes);
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(Character.forDigit((b >>> 4) & 15, 16))
                               .append(Character.forDigit(b & 15, 16));
        return out.toString();
    }

    private static void write(OutputStream out, JSONObject value) throws IOException {
        byte[] bytes = value.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length >= MAX_FRAME) throw new IOException();
        out.write(bytes);
        out.write('\n');
        out.flush();
    }

    private static JSONObject read(Socket socket, int seconds, int limit) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
        InputStream in = socket.getInputStream();
        ByteArrayOutputStream frame = new ByteArrayOutputStream();
        byte[] chunk = new byte[Math.min(limit, 8192)];
        while (frame.size() < limit) {
            long remaining = deadline - System.nanoTime();
            if (remaining <= 0) throw new IOException();
            socket.setSoTimeout((int)Math.max(1, TimeUnit.NANOSECONDS.toMillis(remaining)));
            int count = in.read(chunk, 0, Math.min(chunk.length, limit - frame.size()));
            if (count <= 0) throw new IOException();
            for (int i = 0; i < count; i++) {
                int b = chunk[i] & 255;
                if (b == '\n' && i == count - 1) {
                    frame.write(chunk, 0, i);
                    return new JSONObject(frame.toString("UTF-8"));
                }
                // The unsigned envelope contains just two ASCII strings. Reject
                // nested values before passing it to the platform JSON parser.
                if (b < 32 || b > 126 || b == '[' || (frame.size() + i > 0 && b == '{'))
                    throw new IOException();
            }
            frame.write(chunk, 0, count);
        }
        throw new IOException();
    }

    private static JSONObject exchange(Link target, JSONObject request, Operation op) throws Exception {
        try (Socket socket = new Socket(Proxy.NO_PROXY)) {
            InetAddress local = InetAddress.getByAddress(new byte[]{127, 0, 0, 1});
            socket.connect(new InetSocketAddress(local, target.port), 5000);
            OutputStream out = socket.getOutputStream();
            String client = nonce(32);
            write(out, new JSONObject().put("nonce", client));
            JSONObject hello = read(socket, 5, 256);
            String server = string(hello, "nonce");
            if (!server.matches("[a-f0-9]{64}")) throw new IOException();
            String context = client + ":" + server;
            target.verify("server:" + context, hello);
            String data = Base64.getEncoder().encodeToString(request.toString().getBytes(StandardCharsets.UTF_8));
            String tag = target.signature("request:" + context + ":" + data);
            if (op != null) op.submit();
            write(out, new JSONObject().put("data", data).put("mac", tag));
            JSONObject response = read(socket, "send".equals(request.opt("op")) ? 190 : 5, MAX_FRAME);
            data = string(response, "data");
            target.verify("response:" + context + ":" + data, response);
            JSONObject body = new JSONObject(new String(Base64.getDecoder().decode(data), StandardCharsets.UTF_8));
            if (!Boolean.TRUE.equals(body.opt("ok"))) {
                String reason = string(body, "error");
                if (body.length() == 1 && reason.matches(
                    "invalid|resume|busy|cancelled|limit|blocked|signin|subscription|credits|unsafe|missing|unavailable|uncertain"))
                    throw new Failure(reason);
                throw new IOException();
            }
            return body;
        }
    }
}
