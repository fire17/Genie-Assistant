package io.akeyo.genie.qa;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.RSAPublicKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import okhttp3.FormBody;
import okhttp3.HttpUrl;
import okio.BufferedSource;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sign in with ChatGPT for locally running tools. No API keys, partner secret or Codex credentials.
 * https://developers.openai.com/siwc/token-sharing-open-source/sign-in */
final class PhoneOpenAIProtocol {
    static final String ISSUER = "https://auth.openai.com";
    static final String TOKEN = ISSUER + "/api/accounts/oauth/token";
    static final String RESOURCE = "https://api.openai.com/v1";
    static final String REGISTER = "dynamic_agent_client";
    static final String DIRECT = "chatgpt.tokens.use.direct";
    static final String SCOPES = "openid profile email offline_access resource.invoke " + DIRECT;
    private static final SecureRandom RANDOM = new SecureRandom();

    // Only these internal errors may cross the native boundary.
    static final class Failure extends IOException {
        Failure(String slug) { super(slug); }
    }
    static void require(boolean valid) throws Failure {
        if (!valid) throw new Failure("unsafe");
    }
    static String field(JSONObject json, String name) throws Failure {
        Object raw = json.opt(name);
        require(raw instanceof String && !((String)raw).trim().isEmpty());
        return (String)raw;
    }
    static String encode(byte[] data) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(data);
    }
    private static byte[] digest(String value) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
    }
    static String owner(String client, String subject) throws Exception {
        StringBuilder result = new StringBuilder();
        for (byte b : digest(ISSUER + "\n" + client + "\n" + subject))
            result.append(String.format(Locale.ROOT, "%02x", b & 255));
        return result.toString();
    }
    static String random() {
        byte[] value = new byte[32];
        RANDOM.nextBytes(value);
        return encode(value);
    }
    private static boolean equal(String a, String b) {
        return b != null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    static final class Attempt {
        final String state = random(), nonce = random(), verifier = random();
        final String redirect, saved;
        Attempt(int port, String client) {
            redirect = "http://127.0.0.1:" + port + "/auth/callback";
            saved = client;
        }
        String authorize(String host, boolean reconsent) throws Exception {
            HttpUrl.Builder auth = HttpUrl.get(ISSUER + "/api/accounts/authorize").newBuilder();
            if (saved.isEmpty()) auth.addQueryParameter("agent_name_hint", "Genie Chat");
            else if (reconsent) auth.addQueryParameter("prompt", "consent");
            return auth.addQueryParameter("client_id", saved.isEmpty() ? REGISTER : saved)
                .addQueryParameter("ext_agent_host_id", host)
                .addQueryParameter("response_type", "code").addQueryParameter("redirect_uri", redirect)
                .addQueryParameter("scope", SCOPES).addQueryParameter("resource", RESOURCE)
                .addQueryParameter("state", state).addQueryParameter("nonce", nonce)
                .addQueryParameter("code_challenge_method", "S256")
                .addQueryParameter("code_challenge", encode(digest(verifier))).build().toString();
        }
        // Ignore unrelated loopback navigation. Never exchange a code without our state.
        FormBody callback(String path) throws Failure {
            if (!path.startsWith("/auth/callback?") || path.contains("#")) return null;
            HttpUrl url = HttpUrl.parse(redirect + path.substring(path.indexOf('?')));
            if (url == null || !equal(state, url.queryParameter("state"))) return null;
            for (String key : new String[]{"state", "code", "client_id", "error"})
                require(url.queryParameterValues(key).size() <= 1);
            if (url.queryParameterNames().contains("error"))
                throw new Failure("access_denied".equals(url.queryParameter("error")) ? "cancelled" : "signin");
            String client = url.queryParameter("client_id");
            if (saved.isEmpty()) require(client != null);
            else if (client == null) client = saved;
            else require(saved.equals(client));
            require(client.matches("[A-Za-z0-9._~-]{1,512}") && !REGISTER.equals(client));
            String code = url.queryParameter("code");
            require(code != null && !code.trim().isEmpty());
            return new FormBody.Builder().add("client_id", client).add("grant_type", "authorization_code")
                .add("code", code).add("code_verifier", verifier).add("redirect_uri", redirect)
                .add("resource", RESOURCE).build();
        }
    }

    static String discoveryEndpoint(JSONObject metadata, String field) throws Failure {
        require(ISSUER.equals(metadata.optString("issuer")));
        String url = field(metadata, field);
        HttpUrl endpoint = HttpUrl.parse(url);
        require(endpoint != null && url.startsWith(ISSUER + "/")
            && endpoint.host().equals("auth.openai.com") && endpoint.port() == 443);
        return url;
    }
    // Never resolve a key URL from the JWT. Select one matching signing key from issuer discovery.
    static String identity(String jwt, JSONArray keys, String client, String nonce, long now) throws Exception {
        String[] part = jwt.split("\\.", -1);
        require(part.length == 3);
        Base64.Decoder decoder = Base64.getUrlDecoder();
        JSONObject header = new JSONObject(new String(decoder.decode(part[0]), StandardCharsets.UTF_8));
        require("RS256".equals(header.optString("alg")) && !header.has("crit"));
        String kid = field(header, "kid");
        PublicKey key = null;
        for (int i = 0; i < keys.length(); i++) {
            JSONObject jwk = keys.getJSONObject(i);
            if (!kid.equals(jwk.optString("kid"))) continue;
            require(key == null && "RSA".equals(jwk.optString("kty"))
                && "RS256".equals(jwk.optString("alg", "RS256")) && "sig".equals(jwk.optString("use", "sig")));
            BigInteger n = new BigInteger(1, decoder.decode(field(jwk, "n")));
            BigInteger e = new BigInteger(1, decoder.decode(field(jwk, "e")));
            require(n.bitLength() >= 2048 && n.bitLength() <= 8192 && e.bitLength() <= 32);
            key = KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(n, e));
        }
        require(key != null);
        Signature signature = Signature.getInstance("SHA256withRSA");
        signature.initVerify(key);
        signature.update((part[0] + "." + part[1]).getBytes(StandardCharsets.US_ASCII));
        require(signature.verify(decoder.decode(part[2])));
        JSONObject claims = new JSONObject(new String(decoder.decode(part[1]), StandardCharsets.UTF_8));
        Object audience = claims.opt("aud");
        if (audience instanceof JSONArray) {
            JSONArray list = (JSONArray) audience;
            require(list.length() == 1);
            audience = list.get(0);
        }
        require(ISSUER.equals(claims.opt("iss")) && client.equals(audience)
            && (!claims.has("azp") || client.equals(claims.opt("azp")))
            && claims.opt("iat") instanceof Number && claims.opt("exp") instanceof Number
            && claims.getLong("iat") > 0 && claims.getLong("iat") <= now + 5 && claims.getLong("exp") > now
            && (!claims.has("nbf") || claims.getLong("nbf") <= now + 5));
        if (nonce != null) require(equal(nonce, field(claims, "nonce")));
        if (claims.has("sid")) field(claims, "sid");
        return field(claims, "sub");
    }
    static boolean direct(String granted) {
        List<String> scopes = Arrays.asList(granted.trim().split(" +"));
        return scopes.contains(DIRECT) && scopes.contains("resource.invoke");
    }

    // Strip instructions, internal fields and hidden models before exposing the
    // account-specific picker. Preserve server order, including future efforts.
    static JSONArray catalog(JSONObject catalog) throws Exception {
        JSONArray models = catalog.optJSONArray("models");
        if (models == null) throw new Failure("subscription");
        JSONArray choices = new JSONArray();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < models.length(); i++) {
            JSONObject entry = models.optJSONObject(i);
            if (entry == null || !"list".equals(entry.opt("visibility"))) continue;
            String id = field(entry, "slug");
            if (!seen.add(id)) continue;
            String name = entry.opt("display_name") instanceof String ? entry.getString("display_name").trim() : "";
            JSONArray levels = entry.optJSONArray("supported_reasoning_levels");
            Set<String> efforts = new LinkedHashSet<>();
            for (int j = 0; levels != null && j < levels.length(); j++) {
                Object level = levels.opt(j);
                if (level instanceof JSONObject) level = ((JSONObject)level).opt("effort");
                if (level instanceof String && ((String)level).matches("[a-z][a-z0-9_-]*"))
                    efforts.add((String)level);
            }
            String standard = entry.optString("default_reasoning_level");
            // The catalog describes underlying model modalities. This particular
            // plan route accepts images and document inputs, never audio/video.
            JSONArray modalities = entry.optJSONArray("input_modalities");
            JSONArray media = new JSONArray();
            if (modalities == null || contains(modalities, "image")) media.put("image");
            if (modalities == null || contains(modalities, "text") || contains(modalities, "file")) media.put("file");
            choices.put(new JSONObject().put("id", id).put("name", name.isEmpty() ? id : name)
                .put("default", choices.length() == 0).put("efforts", new JSONArray(efforts))
                .put("defaultEffort", efforts.contains(standard) ? standard : "").put("media", media));
        }
        if (choices.length() == 0) throw new Failure("subscription");
        return choices;
    }
    static boolean contains(JSONArray names, String value) {
        for (int i = 0; i < names.length(); i++) if (value.equals(names.opt(i))) return true;
        return false;
    }
    static JSONObject select(JSONArray choices, String id, String effort) throws Exception {
        for (int i = 0; i < choices.length(); i++) {
            JSONObject model = choices.getJSONObject(i);
            if (!id.isEmpty() && !id.equals(model.getString("id"))) continue;
            if (!effort.isEmpty() && !contains(model.getJSONArray("efforts"), effort)) break;
            return model;
        }
        throw new Failure("unsupported");
    }
    static JSONObject request(String model, JSONArray history, String effort, boolean attached) throws Exception {
        require(history != null && history.length() > 0 && history.length() <= 512);
        JSONArray input = new JSONArray();
        int size = 0;
        for (int i = 0; i < history.length(); i++) {
            JSONObject row = history.getJSONObject(i);
            String role = field(row, "role");
            require("user".equals(role) || ("assistant".equals(role) && i < history.length() - 1));
            require(row.opt("content") instanceof String);
            String content = row.getString("content");
            if (content.trim().isEmpty()) {
                require("user".equals(role));
                if (i < history.length() - 1) content = "[Earlier attachment omitted]";
                else require(attached);
            }
            size += content.length();
            require(size <= 256000);
            input.put(new JSONObject().put("role", role).put("content", content));
        }
        JSONObject body = new JSONObject().put("model", model).put("input", input).put("store", false).put("stream", true);
        if (!effort.isEmpty()) body.put("reasoning", new JSONObject().put("effort", effort));
        return body;
    }
    static Failure error(JSONObject body, int status) {
        JSONObject detail = body.optJSONObject("error");
        String code = detail != null ? detail.optString("code") : body.optString("code", body.optString("error"));
        switch (code) {
            case "subscription_sharing_usage_limit_exceeded": return new Failure("limit");
            case "subscription_sharing_usage_unavailable": return new Failure("usage-unavailable");
            case "subscription_sharing_unsupported_capability":
            case "subscription_sharing_route_not_supported": return new Failure("unsupported");
            case "subscription_sharing_user_not_eligible":
            case "chatpass_v2_invalid_authorization_context":
            case "chatpass_v2_scope_not_authorized": return new Failure("subscription");
            case "invalid_grant": case "invalid_refresh_token": case "token_expired":
            case "refresh_token_expired": case "refresh_token_invalidated": case "refresh_token_reused":
            case "subscription_sharing_invalid_user": return new Failure("signin");
            case "credit_balance_exhausted": case "insufficient_quota": return new Failure("credits");
            default:
                if (status == 401) return new Failure("signin");
                if (status == 403) return new Failure("subscription");
                if (status == 429) return new Failure("limit");
                if (status == 400 || status == 422 || status == 0) return new Failure("rejected");
                return new Failure("unavailable");
        }
    }

    // Android's JSONObject.getString coerces nulls and objects into text. Never
    // show that metadata as an answer, or join around a missing fragment.
    private static final class ReplyText {
        final StringBuilder text = new StringBuilder();
        boolean damaged;
        void append(JSONObject part, String key) throws Failure {
            Object value = part.opt(key);
            if (!(value instanceof String)) { damaged = true; return; }
            String s = (String)value;
            if (s.length() > 256000 - text.length()) throw new Failure("reply-size");
            text.append(s);
        }
        void message(JSONObject item) throws Failure {
            if (item == null || !(item.opt("type") instanceof String)) { damaged = true; return; }
            if (!"message".equals(item.opt("type"))) return;
            if (!(item.opt("role") instanceof String)) { damaged = true; return; }
            if (!"assistant".equals(item.opt("role"))) return;
            if (item.has("status") && !"completed".equals(item.opt("status"))) { damaged = true; return; }
            JSONArray content = item.optJSONArray("content");
            if (content == null) { damaged = true; return; }
            for (int i = 0; i < content.length(); i++) {
                JSONObject part = content.optJSONObject(i);
                if (part == null || !(part.opt("type") instanceof String)) { damaged = true; continue; }
                if ("output_text".equals(part.opt("type"))) append(part, "text");
                if ("refusal".equals(part.opt("type"))) append(part, "refusal");
            }
        }
    }

    // These sources overlap. Prefer an intact final answer and never publish
    // text until response.completed. Some plan streams end with output: [].
    private static final class Reply {
        private final ReplyText items = new ReplyText(), parts = new ReplyText(), deltas = new ReplyText();
        private final JSONArray output;
        Reply(JSONArray output) { this.output = output; }
        private String completed(JSONObject response) throws Failure {
            ReplyText answer = new ReplyText();
            if (response != null) {
                if (response.optJSONObject("error") != null) throw error(response, 0);
                if (!"completed".equals(response.optString("status", "completed")))
                    throw new Failure("reply-incomplete");
                JSONArray finalItems = response.optJSONArray("output");
                if (output != null && finalItems != null && finalItems.length() != 0) {
                    // The final snapshot and item.done events describe the same calls.
                    while (output.length() > 0) output.remove(output.length() - 1);
                    for (int i = 0; i < finalItems.length(); i++) output.put(finalItems.opt(i));
                }
                for (int i = 0; finalItems != null && i < finalItems.length(); i++)
                    answer.message(finalItems.optJSONObject(i));
            }
            if (output != null) {
                for (int i = 0; i < output.length(); i++) {
                    JSONObject item = output.optJSONObject(i);
                    if (item != null && "function_call".equals(item.opt("type"))) return "";
                }
            }
            for (ReplyText candidate : new ReplyText[]{answer, items, parts, deltas}) {
                if (!candidate.damaged && candidate.text.length() > 0) {
                    String result = candidate.text.toString();
                    if (!result.trim().isEmpty()) return result;
                }
            }
            throw new Failure(answer.damaged || items.damaged || parts.damaged || deltas.damaged
                ? "reply-fields" : "reply-empty");
        }
        String accept(String name, String raw) throws Exception {
            if (raw.isEmpty() || "ping".equals(name) || "keepalive".equals(name)
                || (name.isEmpty() && ("ping".equals(raw) || "keepalive".equals(raw)))) return null;
            if ("[DONE]".equals(raw)) throw new Failure("reply-cutoff");
            JSONObject msg = new JSONObject(raw);
            String type = msg.opt("type") instanceof String ? (String)msg.opt("type") : name;
            if (type.isEmpty() && msg.has("error")) type = "error";
            switch (type) {
                case "response.output_text.delta": case "response.refusal.delta":
                    deltas.append(msg, "delta"); break;
                case "response.output_text.done": parts.append(msg, "text"); break;
                case "response.refusal.done": parts.append(msg, "refusal"); break;
                case "response.output_item.done":
                    items.message(msg.optJSONObject("item"));
                    if (output != null) output.put(msg.opt("item"));
                    break;
                case "response.completed":
                    if (msg.has("response") && msg.optJSONObject("response") == null) throw new Failure("reply-fields");
                    return completed(msg.optJSONObject("response"));
                case "response.failed":
                    throw error(msg.optJSONObject("response") == null ? msg : msg.optJSONObject("response"), 0);
                case "response.incomplete": throw new Failure("reply-incomplete");
                case "error": throw error(msg, 0);
                default: break;
            }
            return null;
        }
    }
    static String stream(BufferedSource source) throws IOException {
        return stream(source, null);
    }
    static String stream(BufferedSource source, JSONArray output) throws IOException {
        Reply reply = new Reply(output);
        StringBuilder data = new StringBuilder();
        String name = "";
        boolean framed = false;
        int remaining = 16 * 1024 * 1024;
        try {
            while (remaining > 0) {
                // Also process a final, complete JSON event at clean EOF, without
                // accepting a bare [DONE], a partial frame or a truncated reply.
                long end = source.indexOf((byte)'\n', 0, Math.min(remaining, 4 * 1024 * 1024));
                boolean eof = end == -1;
                if (eof && source.getBuffer().size() >= Math.min(remaining, 4 * 1024 * 1024))
                    throw new Failure("reply-size");
                String line = eof ? source.readUtf8() : source.readUtf8LineStrict(end);
                if (remaining == 16 * 1024 * 1024 && line.startsWith("\ufeff")) line = line.substring(1);
                remaining -= eof ? line.length() : (int)end + 1;
                if (!framed && !line.trim().isEmpty()) {
                    if (line.startsWith("event:") || line.startsWith("data:")) framed = true;
                    else if (!line.startsWith(":") && !line.startsWith("id:") && !line.startsWith("retry:"))
                        throw new Failure("reply-media");
                }
                if (line.startsWith("event:")) name = line.substring(6).trim();
                if (line.startsWith("data:")) {
                    if (data.length() + line.length() > 4 * 1024 * 1024) throw new Failure("reply-size");
                    data.append(line.substring(5)).append('\n');
                }
                if (eof || line.isEmpty()) {
                    String result = reply.accept(name, data.toString().trim());
                    if (result != null) return result;
                    name = "";
                    data.setLength(0);
                }
                if (eof) break;
            }
        } catch (Failure e) { throw e; }
        catch (IOException e) { throw new Failure("reply-cutoff"); }
        catch (org.json.JSONException e) { throw new Failure("reply-json"); }
        catch (Exception e) { throw new Failure("reply-format"); }
        throw new Failure(remaining <= 0 ? "reply-size" : "reply-cutoff");
    }
}
