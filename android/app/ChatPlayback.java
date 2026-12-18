package io.akeyo.genie.qa;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Seekable media on the bundled chat origin. Never accepts file paths or network addresses. */
final class ChatPlayback extends InputStream {
    static final String PREFIX = "https://appassets.androidplatform.net/genie-audio/";
    private static final int BLOCK = 128 * 1024;
    private final WhatsApp provider;
    private final String token;
    private long offset, remaining;

    private ChatPlayback(WhatsApp provider, String token) {
        this.provider = provider;
        this.token = token;
    }

    private byte[] fetch(int count) throws IOException {
        try {
            JSONObject request = new JSONObject().put("token",token).put("offset",offset).put("count",count);
            byte[] bytes = provider.noteBytes(request.toString().getBytes(StandardCharsets.UTF_8));
            if (bytes != null && bytes.length != 0) return bytes;
        } catch (Exception ignored) {}
        throw new IOException("Audio unavailable");
    }

    private static WebResourceResponse empty(int status, Map<String,String> headers) {
        headers.put("Content-Length", "0");
        return new WebResourceResponse("text/plain", "utf-8", status,
                status == 416 ? "Range Not Satisfiable" : "Not Found", headers, new ByteArrayInputStream(new byte[0]));
    }

    // Return one inclusive interval. WebView probes and seeks with single byte ranges.
    static long[] range(String header, long size) {
        if (size <= 0) return null;
        if (header == null) return new long[]{0, size - 1};
        if (!header.matches("(?i)bytes=[0-9]{0,19}-[0-9]{0,19}")) return null;
        int dash = header.indexOf('-');
        try {
            if (dash == 6) {
                long count = Long.parseLong(header.substring(7));
                return count <= 0 ? null : new long[]{Math.max(size-count,0), size-1};
            }
            long first = Long.parseLong(header.substring(6,dash));
            long last = dash == header.length()-1 ? size-1 : Math.min(size-1,Long.parseLong(header.substring(dash+1)));
            return first > last ? null : new long[]{first,last};
        } catch (NumberFormatException invalid) { return null; }
    }

    static WebResourceResponse open(WhatsApp provider, WebResourceRequest request) {
        Map<String,String> headers = new HashMap<>();
        headers.put("Cache-Control", "private, no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        try {
            String token = request.getUrl().toString().substring(PREFIX.length());
            boolean head = "HEAD".equals(request.getMethod());
            if ((!head && !"GET".equals(request.getMethod())) || !token.matches("[A-Z2-7]{26,64}"))
                return empty(404, headers);
            String range = null;
            for (Map.Entry<String,String> h : request.getRequestHeaders().entrySet())
                if ("Range".equalsIgnoreCase(h.getKey())) range = h.getValue();
            ChatPlayback stream = new ChatPlayback(provider, token);
            JSONObject meta = new JSONObject(new String(stream.fetch(0), StandardCharsets.UTF_8));
            String mime = meta.getString("mime");
            long size = meta.getLong("size");
            if (!"ready".equals(meta.getString("status")) || !mime.matches("(?:audio/[a-z0-9]+|image/(?:png|jpeg|webp)|video/(?:mp4|webm|3gpp))") || size <= 0)
                return empty(404, headers);
            headers.put("Accept-Ranges", "bytes");
            long[] bounds = range(range,size);
            if (bounds == null) {
                headers.put("Content-Range", "bytes */"+size);
                return empty(416, headers);
            }
            stream.offset = bounds[0];
            stream.remaining = bounds[1] - bounds[0] + 1;
            headers.put("Content-Length", Long.toString(stream.remaining));
            boolean partial = range != null;
            if (partial) headers.put("Content-Range", "bytes "+bounds[0]+"-"+bounds[1]+"/"+size);
            return new WebResourceResponse(mime, null, partial ? 206 : 200, partial ? "Partial Content" : "OK",
                    headers, head ? new ByteArrayInputStream(new byte[0]) : stream);
        } catch (Exception unavailable) { return empty(404, headers); }
    }

    @Override public int read() throws IOException {
        byte[] b = new byte[1];
        return read(b,0,1) < 0 ? -1 : b[0] & 255;
    }
    @Override public int read(byte[] b, int start, int len) throws IOException {
        if (start < 0 || len < 0 || len > b.length - start) throw new IndexOutOfBoundsException();
        if (len == 0) return 0;
        if (remaining == 0) return -1;
        int count = (int)Math.min(remaining, Math.min(BLOCK,len));
        byte[] bytes = fetch(count);
        if (bytes.length != count) throw new IOException("Incomplete audio");
        System.arraycopy(bytes,0,b,start,count);
        offset += count;
        remaining -= count;
        return count;
    }
    @Override public long skip(long n) {
        long count = Math.max(0, Math.min(n,remaining));
        offset += count;
        remaining -= count;
        return count;
    }
    @Override public int available() { return (int)Math.min(Integer.MAX_VALUE,remaining); }
    @Override public void close() { remaining = 0; }
}
