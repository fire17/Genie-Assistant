package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.Call;
import okhttp3.FormBody;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okio.BufferedSource;
import org.json.JSONArray;
import org.json.JSONObject;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/**
 * Native, foreground, direct ChatGPT plan connection. The caller checks user consent
 * and account ownership before each explicit send. Never expose credentials to WebView.
 * Run signIn, reply and disconnect off the UI thread. cancel() never waits for that worker.
 */
final class PhoneChatGPT {
    // Serialize rotation across Activity recreation. No network or browser wait holds the vault lock.
    private static final Object SESSION = new Object(), VAULT = new Object();
    private static final OkHttpClient HTTPS = new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(12, TimeUnit.SECONDS).readTimeout(90, TimeUnit.SECONDS)
        .callTimeout(180, TimeUnit.SECONDS)
        .addNetworkInterceptor(chain -> {
            // Also prevent HTTP follow-ups, including a 503 with Retry-After: 0.
            AtomicBoolean sent = chain.request().tag(AtomicBoolean.class);
            if (sent == null || !sent.compareAndSet(false, true)) throw new Failure("uncertain");
            return chain.proceed(chain.request());
        }).build();
    private final Activity activity;
    private final PhoneOpenAIVault vault;
    private volatile Operation current;

    PhoneChatGPT(Activity activity) {
        this.activity = activity;
        this.vault = new PhoneOpenAIVault(activity.getApplicationContext());
    }
    private static long now() { return System.currentTimeMillis() / 1000; }
    private JSONObject profile() throws Exception {
        synchronized (VAULT) { return vault.read(); }
    }
    private void save(JSONObject record) throws Exception {
        synchronized (VAULT) { vault.save(record); }
    }
    private static JSONObject registration(JSONObject p) throws Exception {
        JSONObject result = new JSONObject();
        for (String name : new String[]{"client", "subject", "consent"})
            if (p.has(name)) result.put(name, p.get(name));
        return result;
    }
    private static boolean enabled(JSONObject p) {
        return direct(p.optString("scope")) && !p.optString("subject").isEmpty()
            && !p.optString("client").isEmpty() && !p.optString("access").isEmpty()
            && (p.optLong("expires") > now() || !p.optString("refresh").isEmpty());
    }
    boolean connected() { return !owner().isEmpty(); }
    boolean unreadable() {
        try { profile(); return false; } catch (Exception e) { return true; }
    }
    String owner() {
        try {
            JSONObject p = profile();
            return enabled(p) ? PhoneOpenAIProtocol.owner(field(p, "client"), field(p, "subject")) : "";
        } catch (Exception ignored) { return ""; }
    }
    void cancel() {
        Operation operation = current;
        if (operation != null) operation.stop();
    }

    private static final class Operation {
        volatile boolean stopped;
        volatile Call call;
        volatile PhoneOpenAILoopback listener;
        boolean submitted;

        void stop() {
            stopped = true;
            Call c = call;
            if (c != null) c.cancel();
            PhoneOpenAILoopback loop = listener;
            if (loop != null) loop.close();
        }
        void check() throws Failure {
            if (stopped || Thread.currentThread().isInterrupted()) throw new Failure("cancelled");
        }
        IOException safe(Exception cause) {
            if (stopped) return new IOException("cancelled");
            if (cause instanceof Failure) return new IOException(cause.getMessage());
            return new IOException(submitted ? "uncertain" : "unavailable");
        }
        Response send(Request.Builder request) throws IOException {
            call = HTTPS.newCall(request.tag(AtomicBoolean.class, new AtomicBoolean()).build());
            check();
            return call.execute();
        }
        private JSONObject read(Response response) throws Exception {
            BufferedSource source = response.body().source();
            if (source.request(2 * 1024 * 1024)) throw new Failure("unsafe");
            return new JSONObject(source.readUtf8());
        }
        void status(Response response) throws Failure {
            if (response.code() == 200) return;
            JSONObject body = new JSONObject();
            try { body = read(response); } catch (Exception ignored) {}
            throw error(body, response.code());
        }
        JSONObject json(Request.Builder request) throws Exception {
            try (Response response = send(request)) {
                status(response);
                JSONObject result = read(response);
                check();
                return result;
            }
        }
        String endpoint(String name) throws Exception {
            JSONObject metadata = json(new Request.Builder().url(ISSUER + "/.well-known/openid-configuration"));
            return discoveryEndpoint(metadata, name);
        }
        String verify(String idToken, String client, String nonce) throws Exception {
            JSONObject jwks = json(new Request.Builder().url(endpoint("jwks_uri")));
            return identity(idToken, jwks.getJSONArray("keys"), client, nonce, now());
        }
    }

    void signIn() throws IOException {
        synchronized (SESSION) {
            Operation op = current = new Operation();
            try {
                JSONObject previous = profile();
                String host;
                synchronized (VAULT) { host = vault.host(); }
                FormBody grant;
                Attempt attempt;
                try (PhoneOpenAILoopback listener = new PhoneOpenAILoopback(previous.optString("client"))) {
                    op.listener = listener;
                    attempt = listener.attempt;
                    String url = attempt.authorize(host, previous.optBoolean("consent"));
                    op.check();
                    activity.runOnUiThread(() -> {
                        if (op.stopped || current != op) return;
                        try {
                            if (activity.isFinishing() || activity.isDestroyed()) { op.stop(); return; }
                            // ACTION_VIEW in the system browser, with a Custom Tabs session when supported.
                            Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                            android.os.Bundle extras = new android.os.Bundle();
                            extras.putBinder("android.support.customtabs.extra.SESSION", null);
                            browser.putExtras(extras).addCategory(Intent.CATEGORY_BROWSABLE);
                            activity.startActivity(browser);
                        } catch (RuntimeException ignored) { op.stop(); }
                    });
                    grant = listener.receive();
                }
                op.check();
                String client = grant.value(0);
                if (attempt.saved.isEmpty()) save(previous.put("client", client));
                JSONObject tokens = op.json(new Request.Builder().url(TOKEN).post(grant));
                String subject = op.verify(field(tokens, "id_token"), client, attempt.nonce);
                require(!previous.has("subject") || subject.equals(previous.opt("subject")));
                JSONObject account = registration(previous).put("client", client).put("subject", subject);
                op.check();
                install(account, tokens);
            } catch (Exception e) { throw op.safe(e); }
            finally { current = null; }
        }
    }

    private void install(JSONObject account, JSONObject tokens) throws Exception {
        String scope = tokens.optString("scope");
        if (!direct(scope)) {
            save(registration(account).put("consent", true));
            throw new Failure("subscription");
        }
        String access = field(tokens, "access_token");
        require("Bearer".equalsIgnoreCase(field(tokens, "token_type"))
            && !access.startsWith("sk-") && access.matches("[!-~]+"));
        long lifetime = tokens.getLong("expires_in");
        require(lifetime > 0 && lifetime <= 86400);
        JSONObject fresh = registration(account).put("consent", false).put("scope", scope)
            .put("access", access).put("expires", now() + lifetime);
        if (tokens.has("refresh_token")) fresh.put("refresh", field(tokens, "refresh_token"));
        save(fresh);
    }
    private JSONObject renew(Operation op, JSONObject p) throws Exception {
        if (p.optLong("expires") > now() + 60) return p;
        if (!p.has("refresh")) throw new Failure("signin");
        String client = field(p, "client");
        FormBody grant = new FormBody.Builder().add("grant_type", "refresh_token").add("client_id", client)
            .add("refresh_token", field(p, "refresh")).add("resource", RESOURCE).build();
        JSONObject tokens = op.json(new Request.Builder().url(TOKEN).post(grant));
        if (tokens.has("id_token"))
            require(field(p, "subject").equals(op.verify(field(tokens, "id_token"), client, null)));
        field(tokens, "refresh_token");
        install(p, tokens);
        return profile();
    }
    private static Request.Builder authorized(String path, JSONObject p) throws Exception {
        if (!enabled(p) || p.optLong("expires") <= now()) throw new Failure("signin");
        return new Request.Builder().url(RESOURCE + path).header("Authorization", "Bearer " + field(p, "access"));
    }
    String reply(JSONArray history) throws IOException {
        synchronized (SESSION) {
            Operation op = current = new Operation();
            JSONObject account = null;
            try {
                account = profile();
                if (!enabled(account)) throw new Failure("signin");
                account = renew(op, account);
                String model = model(op.json(authorized("/models", account)));
                String body = request(model, history).toString();
                Request.Builder request = authorized("/responses", account).header("Accept", "text/event-stream")
                    .post(RequestBody.create(MediaType.get("application/json; charset=utf-8"), body));
                op.check();
                op.submitted = true;
                try (Response response = op.send(request)) {
                    op.status(response);
                    if (!response.header("Content-Type", "").startsWith("text/event-stream"))
                        throw new Failure("uncertain");
                    String result = stream(response.body().source());
                    op.check();
                    return result;
                }
            } catch (Exception e) {
                if (account != null && e instanceof Failure && "signin".equals(e.getMessage())) {
                    try { save(registration(account)); } catch (Exception ignored) {}
                }
                throw op.safe(e);
            } finally { current = null; }
        }
    }

    /** Always clear the local session. An unconfirmed remote revocation must be visible to the user. */
    void disconnect() throws IOException {
        cancel();
        synchronized (SESSION) {
            Operation op = current = new Operation();
            boolean confirmed = false;
            JSONObject p = null;
            try {
                p = profile();
                if (!p.has("refresh")) confirmed = !p.has("access");
                else {
                    FormBody revoke = new FormBody.Builder().add("client_id", field(p, "client"))
                        .add("token_type_hint", "refresh_token").add("token", field(p, "refresh")).build();
                    String url = op.endpoint("revocation_endpoint");
                    try (Response result = op.send(new Request.Builder().url(url).post(revoke))) {
                        confirmed = result.code() == 200;
                    }
                }
            } catch (Exception ignored) {
                // Local disconnect is still required if the device is offline.
            } finally {
                current = null;
                synchronized (VAULT) {
                    try {
                        if (p == null) vault.erase();
                        else vault.save(registration(p));
                    } catch (Exception failure) {
                        try { vault.erase(); } catch (Exception e) { throw new IOException("unsafe"); }
                    }
                }
            }
            if (!confirmed) throw new IOException("uncertain");
        }
    }
}
