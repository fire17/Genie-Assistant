package io.akeyo.genie.qa;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import okhttp3.MediaType;
import okhttp3.RequestBody;
import okio.BufferedSink;
import org.json.JSONArray;
import org.json.JSONObject;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/** Inline Responses inputs. Only the current turn has access to the explicitly
 * selected attachments. Stream private staged files instead of copying their
 * contents through the WebView, a JSON string and a second HTTP buffer. */
final class PhoneOpenAIInput extends RequestBody {
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");
    private final byte[] user;
    private final byte[][] replay;
    private final Part[] parts;
    private final long length;

    static RequestBody create(JSONArray choices, String id, String effort, JSONArray history, JSONArray media)
            throws Exception {
        JSONObject selected = select(choices, id, effort);
        boolean attached = media != null && media.length() != 0;
        JSONObject body = request(selected.getString("id"), history, effort, attached);
        return create(body, selected.getJSONArray("media"), media, null);
    }

    static RequestBody create(JSONObject body, JSONArray allowed, JSONArray media, List<byte[]> replay) throws Exception {
        if ((media == null || media.length() == 0) && (replay == null || replay.isEmpty()))
            return RequestBody.create(JSON, body.toString());
        return new PhoneOpenAIInput(body, allowed, media, replay);
    }

    private PhoneOpenAIInput(JSONObject body, JSONArray allowed, JSONArray media, List<byte[]> events) throws Exception {
        JSONArray turns = (JSONArray)body.remove("input");
        JSONObject current = (JSONObject)turns.remove(turns.length() - 1);
        String text = current.getString("content");
        String head = body.toString();
        StringBuilder prefix = new StringBuilder(head.substring(0, head.length() - 1)).append(",\"input\":[");
        for (int i = 0; i < turns.length(); i++) prefix.append(turns.getJSONObject(i)).append(',');
        parts = new Part[media == null ? 0 : media.length()];
        if (parts.length == 0) user = prefix.append(current).toString().getBytes(StandardCharsets.UTF_8);
        else {
            prefix.append("{\"role\":\"user\",\"content\":[");
            if (!text.trim().isEmpty())
                prefix.append(new JSONObject().put("type", "input_text").put("text", text)).append(',');
            user = "\"}]}".getBytes(StandardCharsets.UTF_8);
        }
        replay = events == null ? new byte[0][] : events.toArray(new byte[events.size()][]);
        long bytes = user.length + 2L;
        for (byte[] event : replay) bytes += event.length + 1;
        for (int i = 0; i < parts.length; i++) {
            if (i != 0) prefix.append("\"},");
            Part part = new Part(media.getJSONObject(i), allowed, prefix);
            parts[i] = part;
            bytes += part.prefix.length + part.encoded;
            prefix.setLength(0);
        }
        length = bytes;
    }

    private static final class Part {
        final byte[] prefix;
        final File file;
        final String data;
        final long encoded, size;
        Part(JSONObject descriptor, JSONArray allowed, StringBuilder out) throws Exception {
            String type = field(descriptor, "type");
            if (!contains(allowed, type)) throw new Failure("unsupported");
            String mime = field(descriptor, "mime").toLowerCase(Locale.ROOT);
            if ("image".equals(type)) {
                if ("image/jpg".equals(mime)) mime = "image/jpeg";
                if (!mime.matches("image/(jpeg|png|webp|gif)")) throw new Failure("unsupported");
                out.append("{\"type\":\"input_image\",\"detail\":\"auto\",\"image_url\":\"data:");
            } else if ("file".equals(type)) {
                if ("text/tab-separated-values".equals(mime)) mime = "text/tsv";
                if ("application/xml".equals(mime)) mime = "text/xml";
                if (!document(mime) || ("application/pdf".equals(mime) && !contains(allowed, "image")))
                    throw new Failure("unsupported");
                String name = field(descriptor, "name");
                require(!name.contains("/") && !name.contains("\\") && !name.contains("\n") && !name.contains("\r"));
                out.append("{\"type\":\"input_file\",\"filename\":").append(JSONObject.quote(name))
                    .append(",\"file_data\":\"data:");
            } else throw new Failure("unsupported");
            prefix = out.append(mime).append(";base64,").toString().getBytes(StandardCharsets.UTF_8);
            // Never turn a caller-supplied string into a path. Only a native
            // staging object can place a File in this in-process descriptor.
            if (descriptor.has("source")) {
                require(descriptor.opt("source") instanceof File && !descriptor.has("data"));
                file = (File)descriptor.opt("source");
                size = file.length();
                require(file.isFile() && file.canRead() && size > 0);
                encoded = ((size + 2) / 3) * 4;
                data = null;
            } else {
                file = null;
                data = field(descriptor, "data");
                encoded = data.length();
                require(encoded % 4 == 0 && data.matches("[A-Za-z0-9+/]++={0,2}"));
                size = encoded * 3 / 4 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
            }
        }

        void write(BufferedSink sink) throws IOException {
            sink.write(prefix);
            if (file == null) {
                for (int i = 0; i < data.length(); i += 16384)
                    sink.writeUtf8(data, i, Math.min(i + 16384, data.length()));
                return;
            }
            if (file.length() != size) throw new Failure("unsafe");
            // A multiple of three keeps padding at the end of the part.
            byte[] block = new byte[3 * 8192];
            try (FileInputStream input = new FileInputStream(file);
                 OutputStream output = Base64.getEncoder().wrap(new OutputStream() {
                     @Override public void write(int b) throws IOException { sink.writeByte(b); }
                     @Override public void write(byte[] b, int off, int n) throws IOException { sink.write(b, off, n); }
                 })) {
                long remaining = size;
                while (remaining > 0) {
                    if (Thread.currentThread().isInterrupted()) throw new Failure("cancelled");
                    int n = input.read(block, 0, (int)Math.min(remaining, block.length));
                    if (n < 0) throw new IOException("reply-cutoff");
                    output.write(block, 0, n);
                    remaining -= n;
                }
            }
        }
    }

    private static boolean document(String mime) {
        if (!mime.matches("[a-z]+/[a-z0-9+._-]+")) return false;
        return mime.startsWith("text/") || "message/rfc822".equals(mime)
            || mime.matches("application/(pdf|json|json5|csv|rtf|msword|javascript|typescript|yaml|toml|graphql"
                + "|x-(sql|scala|rust|powershell|patch|php|httpd-php|httpd-php-source|bash|protobuf|terraform"
                + "|toml|graphql|ndjson|json5|yaml|subrip|iif)|vnd\\.oasis\\.opendocument\\.text|vnd\\.ms-(excel|powerpoint)"
                + "|vnd\\.apple\\.(pages|keynote|iwork)|vnd\\.google-apps\\.(document|spreadsheet|presentation)"
                + "|vnd\\.openxmlformats-officedocument\\.(wordprocessingml\\.document|spreadsheetml\\.sheet|presentationml\\.presentation))");
    }

    @Override public MediaType contentType() { return JSON; }
    @Override public long contentLength() { return length; }
    @Override public void writeTo(BufferedSink sink) throws IOException {
        for (Part part : parts) part.write(sink);
        sink.write(user);
        for (byte[] event : replay) sink.writeByte(',').write(event);
        sink.writeUtf8("]}");
    }
}
