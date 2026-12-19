package io.akeyo.genie.qa;

import java.io.Closeable;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.FormBody;
import okio.BufferedSource;
import okio.Okio;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/** Per-attempt listener. The browser only receives a static acknowledgement, never tokens or details. */
final class PhoneOpenAILoopback implements Closeable {
    private final ServerSocket listener;
    private volatile Socket peer;
    final Attempt attempt;

    PhoneOpenAILoopback(String client) throws IOException {
        listener = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
        attempt = new Attempt(listener.getLocalPort(), client);
    }
    @Override public void close() {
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
    private static void respond(Socket socket, boolean accepted) {
        String page = "HTTP/1.1 " + (accepted ? "200 OK" : "400 Bad Request")
            + "\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\n"
            + "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\n"
            + "Referrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
            + (accepted ? "חזרו אל Genie Chat להשלמת החיבור.\nReturn to Genie Chat to finish signing in."
                        : "Return to Genie Chat to check the connection.");
        try { socket.getOutputStream().write(page.getBytes(StandardCharsets.UTF_8)); } catch (IOException ignored) {}
    }
    FormBody receive() throws IOException {
        long end = System.nanoTime() + TimeUnit.MINUTES.toNanos(5);
        while (System.nanoTime() < end) {
            listener.setSoTimeout((int)Math.max(1, TimeUnit.NANOSECONDS.toMillis(end - System.nanoTime())));
            try (Socket socket = listener.accept()) {
                peer = socket;
                if (listener.isClosed()) throw new Failure("cancelled");
                FormBody result = null;
                try {
                    result = parse(socket);
                } catch (Failure e) {
                    throw e;
                } catch (IOException ignored) {
                    // An unrelated pre-connect or incomplete request must not consume a sign-in.
                } finally {
                    respond(socket, result != null);
                }
                if (result != null) return result;
            } catch (SocketTimeoutException e) {
                break;
            } finally {
                peer = null;
            }
        }
        throw new Failure("cancelled");
    }
}
