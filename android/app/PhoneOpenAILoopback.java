package io.akeyo.genie.qa;

import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.IntConsumer;
import okhttp3.FormBody;
import okio.BufferedSource;
import okio.Okio;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/** Per-attempt listener. The browser only receives a static acknowledgement, never tokens or details. */
final class PhoneOpenAILoopback implements Closeable {
    // Export and Drive pickers use codes through 65000. Never reuse a recent
    // tab's code when an old result may still arrive after a retry.
    private static final AtomicInteger sequence = new AtomicInteger(65000);
    static boolean browserRequest(int code) { return code > 65000 && code <= 65535; }
    final int request = sequence.updateAndGet(n -> n == 65535 ? 65001 : n + 1);
    private final AtomicBoolean waiting = new AtomicBoolean(true);
    private final ServerSocket listener;
    private volatile Socket peer;
    final Attempt attempt;

    PhoneOpenAILoopback(String client) throws IOException {
        listener = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
        attempt = new Attempt(listener.getLocalPort(), client);
    }
    boolean dismissed(int code, boolean focused) {
        return focused && code == request && waiting.compareAndSet(true, false);
    }
    @Override public void close() {
        waiting.set(false);
        try { listener.close(); } catch (IOException ignored) {}
        Socket current = peer;
        if (current != null) try { current.close(); } catch (IOException ignored) {}
    }
    private FormBody parse(Socket socket) throws IOException {
        socket.setSoTimeout(2000);
        BufferedSource in = Okio.buffer(Okio.source(socket));
        in.timeout().deadline(3, TimeUnit.SECONDS);
        String[] request = in.readUtf8LineStrict(16384).split(" ");
        if (request.length != 3 || !"GET".equals(request[0]) || !"HTTP/1.1".equals(request[2])) return null;
        String host = null;
        for (int i = 0; i < 64; i++) {
            String line = in.readUtf8LineStrict(8192);
            if (line.isEmpty()) {
                if (!("127.0.0.1:" + listener.getLocalPort()).equals(host)) return null;
                return attempt.callback(request[1]);
            }
            if (line.regionMatches(true, 0, "Host:", 0, 5)) {
                if (host != null) return null;
                host = line.substring(5).trim();
            }
        }
        return null;
    }
    FormBody receive() throws IOException { return receive(code -> {}); }
    FormBody receive(IntConsumer finishTab) throws IOException {
        long end = System.nanoTime() + TimeUnit.MINUTES.toNanos(5);
        while (System.nanoTime() < end) {
            listener.setSoTimeout((int)Math.max(1, TimeUnit.NANOSECONDS.toMillis(end - System.nanoTime())));
            try (Socket socket = listener.accept()) {
                peer = socket;
                if (listener.isClosed()) throw new Failure("cancelled");
                FormBody result = null;
                Failure denied = null;
                try {
                    result = parse(socket);
                } catch (Failure e) {
                    // A state-checked provider denial also returns to Genie.
                    // A malformed callback must never drive the browser or app.
                    if (!"cancelled".equals(e.getMessage()) && !"signin".equals(e.getMessage())) {
                        PhoneOpenAILanding.INVALID.send(socket);
                        throw e;
                    }
                    denied = e;
                } catch (IOException ignored) {
                    // An unrelated pre-connect or incomplete request must not consume a sign-in.
                }
                if (result == null && denied == null) {
                    PhoneOpenAILanding.INVALID.send(socket);
                    continue;
                }
                if (!waiting.compareAndSet(true, false)) throw new Failure("cancelled");
                (denied == null ? PhoneOpenAILanding.RETURNING : PhoneOpenAILanding.DENIED).send(socket);
                finishTab.accept(request);
                if (denied != null) throw denied;
                return result;
            } catch (SocketTimeoutException e) {
                break;
            } finally {
                peer = null;
            }
        }
        throw new Failure("cancelled");
    }
}
