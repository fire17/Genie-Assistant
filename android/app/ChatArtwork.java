package io.akeyo.genie.qa;

import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.system.ErrnoException;
import android.system.Os;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.util.HashMap;
import java.util.Map;

/** Read only the allowlisted, uncompressed artwork slices inside this APK. */
final class ChatArtwork extends InputStream {
    static final String PREFIX = "https://appassets.androidplatform.net/art/";
    private AssetFileDescriptor asset;
    private long offset, remaining;
    private final byte[] one = new byte[1];

    private ChatArtwork(AssetFileDescriptor file, long first, long length) {
        asset = file;
        offset = file.getStartOffset() + first;
        remaining = length;
    }

    static WebResourceResponse open(AssetManager assets, WebResourceRequest request) {
        Map<String,String> headers = new HashMap<>();
        headers.put("Cache-Control", "private, no-cache");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        AssetFileDescriptor file = null;
        try {
            boolean head = "HEAD".equals(request.getMethod());
            if (request.isForMainFrame() || (!head && !"GET".equals(request.getMethod())))
                return ChatPlayback.empty(404, headers);
            String url = request.getUrl().toString(), mime;
            switch (url) {
                case PREFIX+"home.webp": case PREFIX+"backdrop.webp": mime = "image/webp"; break;
                case PREFIX+"sun.png": case PREFIX+"jerry.png": mime = "image/png"; break;
                case PREFIX+"opal1.jpg": case PREFIX+"opal2.jpg": case PREFIX+"opal3.jpg":
                case PREFIX+"poster.jpg": mime = "image/jpeg"; break;
                case PREFIX+"opal.mp4": mime = "video/mp4"; break;
                default: return ChatPlayback.empty(404, headers);
            }
            file = assets.openFd("art/" + url.substring(PREFIX.length()));
            // Never infer length from the enclosing APK's file descriptor.
            long size = file.getDeclaredLength(), start = file.getStartOffset();
            if (size <= 0 || start < 0 || start > Long.MAX_VALUE - size)
                return ChatPlayback.empty(404, headers);
            headers.put("Accept-Ranges", "bytes");
            String range = null;
            for (Map.Entry<String,String> h : request.getRequestHeaders().entrySet())
                if ("Range".equalsIgnoreCase(h.getKey())) range = range == null ? h.getValue() : "";
            long[] span = ChatPlayback.range(range, size);
            if (span == null) {
                headers.put("Content-Range", "bytes */"+size);
                return ChatPlayback.empty(416, headers);
            }
            long count = span[1] - span[0] + 1;
            headers.put("Content-Length", Long.toString(count));
            if (range != null) headers.put("Content-Range", "bytes "+span[0]+"-"+span[1]+"/"+size);
            WebResourceResponse response = new WebResourceResponse(mime, null,
                    range == null ? 200 : 206, range == null ? "OK" : "Partial Content", headers,
                    head ? new ByteArrayInputStream(new byte[0]) : new ChatArtwork(file, span[0], count));
            if (!head) file = null; // The response stream owns it now.
            return response;
        } catch (IOException | RuntimeException unavailable) {
            return ChatPlayback.empty(404, headers);
        } finally {
            if (file != null) try { file.close(); } catch (IOException ignored) {}
        }
    }

    @Override public synchronized int read() throws IOException {
        return read(one, 0, 1) < 0 ? -1 : one[0] & 255;
    }
    @Override public synchronized int read(byte[] b, int off, int len) throws IOException {
        if (off < 0 || len < 0 || len > b.length - off) throw new IndexOutOfBoundsException();
        if (len == 0) return 0;
        if (remaining == 0) return -1;
        try {
            int n = Os.pread(asset.getFileDescriptor(), b, off, (int)Math.min(len, remaining), offset);
            if (n <= 0) throw new EOFException();
            offset += n;
            remaining -= n;
            return n;
        } catch (ErrnoException | IOException e) {
            close();
            throw new IOException(e);
        }
    }
    @Override public synchronized long skip(long n) {
        long count = Math.max(0, Math.min(n, remaining));
        offset += count;
        remaining -= count;
        return count;
    }
    @Override public synchronized int available() { return (int)Math.min(Integer.MAX_VALUE, remaining); }
    @Override public synchronized void close() throws IOException {
        remaining = 0;
        AssetFileDescriptor file = asset;
        asset = null;
        if (file != null) file.close();
    }
}
