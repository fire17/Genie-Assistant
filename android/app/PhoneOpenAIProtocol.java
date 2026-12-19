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
import java.util.List;
import java.util.Locale;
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

    static String model(JSONObject catalog) throws Exception {
        JSONArray models = catalog.optJSONArray("models");
        if (models == null) throw new Failure("subscription");
        for (int i = 0; i < models.length(); i++) {
            JSONObject entry = models.getJSONObject(i);
            if ("list".equals(entry.optString("visibility"))) return field(entry, "slug");
        }
        throw new Failure("subscription");
    }
    static JSONObject request(String model, JSONArray history) throws Exception {
        require(history != null && history.length() > 0 && history.length() <= 512);
        JSONArray input = new JSONArray();
        int size = 0;
        for (int i = 0; i < history.length(); i++) {
            JSONObject row = history.getJSONObject(i);
            String role = field(row, "role"), content = field(row, "content");
            require("user".equals(role) || ("assistant".equals(role) && i < history.length() - 1));
            size += content.length();
            require(size <= 256000);
            input.put(new JSONObject().put("role", role).put("content", content));
        }
        return new JSONObject().put("model", model).put("input", input).put("store", false).put("stream", true);
    }
    static Failure error(JSONObject body, int status) {
        JSONObject detail = body.optJSONObject("error");
        String code = detail != null ? detail.optString("code") : body.optString("code", body.optString("error"));
        switch (code) {
            case "subscription_sharing_usage_limit_exceeded": return new Failure("limit");
            case "subscription_sharing_user_not_eligible":
            case "chatpass_v2_scope_not_authorized": return new Failure("subscription");
            case "invalid_grant": case "invalid_refresh_token": case "token_expired":
            case "refresh_token_expired": case "refresh_token_invalidated": case "refresh_token_reused":
            case "subscription_sharing_invalid_user": return new Failure("signin");
            case "credit_balance_exhausted": case "insufficient_quota": return new Failure("credits");
            default:
                if (status == 401) return new Failure("signin");
                if (status == 403) return new Failure("subscription");
                if (status == 429) return new Failure("limit");
                return new Failure("unavailable");
        }
    }
    static String stream(BufferedSource source) throws Exception {
        StringBuilder text = new StringBuilder(), event = new StringBuilder();
        int remaining = 16 * 1024 * 1024;
        while (remaining > 0 && !source.exhausted()) {
            String line = source.readUtf8LineStrict(4 * 1024 * 1024);
            remaining -= line.length() + 1;
            if (line.startsWith("data:")) {
                event.append(line.substring(5).trim()).append('\n');
            } else if (line.isEmpty() && event.length() > 0) {
                if (event.toString().trim().equals("[DONE]")) break;
                JSONObject message = new JSONObject(event.toString());
                event.setLength(0);
                switch (message.getString("type")) {
                    case "response.output_text.delta":
                    case "response.refusal.delta":
                        text.append(message.getString("delta"));
                        if (text.length() > 256000) throw new Failure("uncertain");
                        break;
                    case "response.completed":
                        if (text.toString().trim().isEmpty()) throw new Failure("uncertain");
                        return text.toString();
                    case "response.failed":
                        throw error(message.optJSONObject("response") == null ? message : message.getJSONObject("response"), 0);
                    case "response.incomplete": throw new Failure("uncertain");
                    case "error": throw error(message, 0);
                    default: break;
                }
            }
        }
        throw new Failure("uncertain");
    }
}
