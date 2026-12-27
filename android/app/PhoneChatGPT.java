package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;
import okhttp3.Call;
import okhttp3.FormBody;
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
            Response result = chain.proceed(chain.request());
            // OkHttp 3 can repeat a 503 with Retry-After: 0 even with retries
            // disabled. Deliver that first error to the account policy instead.
            return result.code() == 503 && result.header("Retry-After") != null
                ? result.newBuilder().removeHeader("Retry-After").build() : result;
        }).build();
    private final Activity activity;
    private final PhoneOpenAIVault vault;
    private volatile Operation current;
    // Keep only the reduced picker fields. Discard on credential rotation.
    private JSONArray choices;
    private String choicesOwner;
    private long choicesTime;

    PhoneChatGPT(Activity activity) {
        this.activity = activity;
        this.vault = new PhoneOpenAIVault(activity.getApplicationContext());
    }
    // The external assistant runs in a service window with no sign-in Activity.
    private PhoneChatGPT(Context app) {
        this.activity = null;
        this.vault = new PhoneOpenAIVault(app.getApplicationContext());
    }
    private static long now() { return System.currentTimeMillis() / 1000; }
    private JSONObject profile() throws Exception {
        synchronized (VAULT) { return vault.read(); }
    }
    private void save(JSONObject record) throws Exception {
        choices = null;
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
    private static String profileOwner(JSONObject p) throws Exception {
        return enabled(p) ? PhoneOpenAIProtocol.owner(field(p, "client"), field(p, "subject")) : "";
    }
    String owner() {
        try { return profileOwner(profile()); } catch (Exception ignored) { return ""; }
    }
    void cancel() {
        Operation operation = current;
        if (operation != null) operation.stop();
    }
    boolean signingIn() {
        Operation op = current;
        return op != null && op.listener != null;
    }
    void browserClosed(int request) {
        Operation op = current;
        if (op == null || op.listener == null) return;
        PhoneOpenAILoopback listener = op.listener;
        // A separate-task browser may report cancellation immediately on launch.
        // Only count a dismissal after Genie actually regained focus.
        activity.getWindow().getDecorView().postDelayed(() -> {
            if (current == op && listener.dismissed(request, activity.hasWindowFocus())) op.stop();
        }, 350);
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
            return new IOException(submitted ? "reply-cutoff" : "unavailable");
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
                            activity.startActivityForResult(browser, listener.request);
                        } catch (RuntimeException ignored) { op.stop(); }
                    });
                    grant = listener.receive(request -> activity.runOnUiThread(() -> {
                        if (op.stopped || activity.isFinishing() || activity.isDestroyed()) return;
                        // Only dismiss our own sign-in tab. No new task, chat navigation or
                        // background launch. Detached browsers retain a tap-to-return link.
                        try { activity.finishActivity(request); }
                        catch (RuntimeException ignored) {}
                    }));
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
    // Off the UI thread, before opening any socket or sending any microphone data.
    // Only an absent/unapproved plan can yield to another route. Never fail over
    // after selecting an account, even on cancellation or a failed token rotation.
    static Request lineRequest(Context app, BooleanSupplier active, Predicate<String> approved) throws IOException {
        if (!active.getAsBoolean()) throw new Failure("cancelled");
        synchronized (SESSION) {
            Operation op = new Operation();
            try {
                op.check();
                if (!active.getAsBoolean()) throw new Failure("cancelled");
                PhoneChatGPT plan = new PhoneChatGPT(app);
                JSONObject account = plan.profile();
                String who = profileOwner(account);
                boolean allowed = !who.isEmpty() && approved.test(who);
                if (!active.getAsBoolean()) throw new Failure("cancelled");
                if (!allowed) return null;
                account = plan.renew(op, account);
                op.check();
                return approvedLine(account, who, active, approved);
            } catch (Exception error) { throw op.safe(error); }
        }
    }
    static Request approvedLine(JSONObject account, String expected, BooleanSupplier active,
                                Predicate<String> approved) throws Exception {
        if (!active.getAsBoolean()) throw new Failure("cancelled");
        if (expected.isEmpty() || !expected.equals(profileOwner(account))) throw new Failure("account");
        if (!approved.test(expected)) throw new Failure("consent");
        if (!active.getAsBoolean()) throw new Failure("cancelled");
        return authorized("/realtime?model=gpt-realtime-2.1", account).build();
    }
    static String readReply(Response response) throws IOException {
        return readReply(response, null);
    }
    private static String readReply(Response response, JSONArray output) throws IOException {
        // Plan responses can arrive chunked with no Content-Type. Validate the
        // actual stream and its completion instead. OkHttp removes gzip after
        // decoding it, so an encoding still present here hasn't been handled.
        String coding = response.header("Content-Encoding");
        if (coding != null && !coding.isEmpty() && !"identity".equalsIgnoreCase(coding))
            throw new Failure("reply-encoding");
        return stream(response.body().source(), output);
    }
    private interface PlanCall<T> { T run(Operation op, JSONObject account, JSONArray models) throws Exception; }
    private <T> T plan(PlanCall<T> work) throws IOException {
        synchronized (SESSION) {
            Operation op = current = new Operation();
            JSONObject account = null;
            try {
                account = profile();
                if (!enabled(account)) throw new Failure("signin");
                account = renew(op, account);
                op.check();
                String accountId = PhoneOpenAIProtocol.owner(field(account, "client"), field(account, "subject"));
                if (choices == null || !accountId.equals(choicesOwner)
                        || System.nanoTime() - choicesTime >= TimeUnit.MINUTES.toNanos(5)) {
                    choices = catalog(op.json(authorized("/models", account)));
                    choicesTime = System.nanoTime();
                    choicesOwner = accountId;
                }
                return work.run(op, account, choices);
            } catch (Exception e) {
                if (e instanceof Failure) choices = null;
                if (account != null && e instanceof Failure && "signin".equals(e.getMessage())) {
                    try { save(registration(account)); } catch (Exception ignored) {}
                }
                throw op.safe(e);
            } finally { current = null; }
        }
    }

    JSONArray models() throws IOException {
        return plan((op, account, models) -> new JSONArray(models.toString()));
    }

    String reply(JSONArray history) throws IOException {
        return reply(history, "", "", null);
    }

    String reply(JSONArray history, String model, String effort, JSONArray media) throws IOException {
        return reply(history, model, effort, media, null);
    }

    String reply(JSONArray history, String model, String effort, JSONArray media, PhoneAgentTools tools) throws IOException {
        return plan((op, account, models) -> {
            if (tools != null) return PhoneOpenAIAgent.run(models, model, effort, history, media, tools,
                op::check, (body, output) -> sendResponse(op, account, body, output));
            return sendResponse(op, account, PhoneOpenAIInput.create(models, model, effort, history, media), null);
        });
    }

    private String sendResponse(Operation op, JSONObject account, RequestBody body, JSONArray output) throws Exception {
        Request.Builder request = authorized("/responses", account).header("Accept", "text/event-stream").post(body);
        op.check();
        op.submitted = true;
        try (Response response = op.send(request)) {
            op.status(response);
            String result = readReply(response, output);
            op.check();
            return result;
        }
    }

    /** Always clear the local session. An unconfirmed remote revocation must be visible to the user. */
    void disconnect() throws IOException {
        cancel();
        synchronized (SESSION) {
            choices = null;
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
