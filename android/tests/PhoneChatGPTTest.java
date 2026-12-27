package io.akeyo.genie.qa;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.interfaces.RSAPublicKey;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import okhttp3.FormBody;
import okhttp3.HttpUrl;
import okio.Buffer;
import okio.Okio;
import org.json.JSONArray;
import org.json.JSONObject;
import static io.akeyo.genie.qa.PhoneOpenAIProtocol.*;

/** No sign-in, credentials, phone, or external network. Ephemeral test keys and local sockets only. */
public final class PhoneChatGPTTest {
    private static int checks;
    private interface Action { void run() throws Exception; }
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError("failed check " + (checks + 1));
        checks++;
    }
    private static void rejects(String reason, Action action) throws Exception {
        try { action.run(); } catch (Failure error) { check(reason.equals(error.getMessage())); return; }
        throw new AssertionError("expected " + reason);
    }
    private static String get(FormBody form, String key) {
        for (int i = 0; i < form.size(); i++) if (key.equals(form.name(i))) return form.value(i);
        return "";
    }
    private static byte[] bytes(String text) { return text.getBytes(StandardCharsets.UTF_8); }
    private static void registration() throws Exception {
        Attempt first = new Attempt(47811, "");
        HttpUrl url = HttpUrl.get(first.authorize("urn:uuid:synthetic", false));
        check(url.toString().startsWith(ISSUER + "/api/accounts/authorize?"));
        check(REGISTER.equals(url.queryParameter("client_id")) && "Genie Chat".equals(url.queryParameter("agent_name_hint")));
        check(url.queryParameter("redirect_uri").equals("http://127.0.0.1:47811/auth/callback"));
        check(SCOPES.equals(url.queryParameter("scope")) && RESOURCE.equals(url.queryParameter("resource")));
        check(!url.toString().contains(first.verifier) && !url.toString().contains("client_secret"));
        check("S256".equals(url.queryParameter("code_challenge_method")) && url.queryParameter("code_challenge")
            .equals(encode(MessageDigest.getInstance("SHA-256").digest(bytes(first.verifier)))));
        check(first.callback("/auth/callback?state=other&error=access_denied") == null);
        check(first.callback("/callback?state=" + first.state) == null);
        String callback = "/auth/callback?state=" + first.state;
        rejects("cancelled", () -> first.callback(callback + "&error=access_denied&code=ignored"));
        rejects("unsafe", () -> first.callback(callback + "&code=sample"));
        rejects("unsafe", () -> first.callback(callback + "&code=sample&client_id=" + REGISTER));
        rejects("unsafe", () -> first.callback(callback + "&code=sample&client_id=issued&state=another"));
        FormBody exchange = first.callback(callback + "&code=sample&client_id=issued");
        check("issued".equals(get(exchange, "client_id")) && first.verifier.equals(get(exchange, "code_verifier")));
        check(first.redirect.equals(get(exchange, "redirect_uri")) && RESOURCE.equals(get(exchange, "resource")));
        Attempt again = new Attempt(47812, "issued");
        check(!again.nonce.equals(first.nonce) && !again.state.equals(first.state) && !again.verifier.equals(first.verifier));
        HttpUrl reauth = HttpUrl.get(again.authorize("urn:uuid:synthetic", false));
        check("issued".equals(reauth.queryParameter("client_id")) && reauth.queryParameter("agent_name_hint") == null);
        String next = "/auth/callback?state=" + again.state + "&code=second";
        check(get(again.callback(next), "client_id").equals("issued"));
        rejects("unsafe", () -> again.callback(next + "&client_id=swapped"));
        check(direct(SCOPES) && !direct("openid resource.invoke") && !direct(DIRECT + ".extra resource.invoke"));
        check(!owner("issued", "same").equals(owner("other", "same")));
        check(!owner("issued", "one").equals(owner("issued", "two")));
    }
    private static String send(int port, String host, String path) throws Exception {
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(2000);
            socket.getOutputStream().write(bytes("GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\n\r\n"));
            return Okio.buffer(Okio.source(socket)).readUtf8();
        }
    }
    private static void loopback() throws Exception {
        try (PhoneOpenAILoopback listener = new PhoneOpenAILoopback("")) {
            FutureTask<FormBody> pending = new FutureTask<>(listener::receive);
            new Thread(pending).start();
            int port = HttpUrl.get(listener.attempt.redirect).port();
            String host = "127.0.0.1:" + port;
            String target = "/auth/callback?code=sample&client_id=issued&state=" + listener.attempt.state;
            check(send(port, "untrusted.invalid", target).contains("400 Bad Request"));
            check(send(port, host, "/favicon.ico").contains("400 Bad Request"));
            check(send(port, host, target + "X").contains("400 Bad Request"));
            String result = send(port, host, target);
            check(result.contains("200 OK") && result.contains("no-store") && !result.contains("sample")
                && !result.contains(listener.attempt.state));
            check("issued".equals(get(pending.get(2, TimeUnit.SECONDS), "client_id")));
        }
        PhoneOpenAILoopback listener = new PhoneOpenAILoopback("");
        FutureTask<Boolean> cancelled = new FutureTask<>(() -> {
            try { listener.receive(); return false; } catch (IOException stopped) { return true; }
        });
        new Thread(cancelled).start();
        listener.close();
        check(cancelled.get(2, TimeUnit.SECONDS));
    }
    private static String sign(KeyPair pair, JSONObject claims) throws Exception {
        String payload = encode(bytes(new JSONObject().put("alg", "RS256").put("kid", "sample").toString()))
            + "." + encode(bytes(claims.toString()));
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(pair.getPrivate());
        signer.update(bytes(payload));
        return payload + "." + encode(signer.sign());
    }
    private static void identityChecks() throws Exception {
        JSONObject discovery = new JSONObject().put("issuer", ISSUER).put("jwks_uri", ISSUER + "/keys");
        check(discoveryEndpoint(discovery, "jwks_uri").equals(ISSUER + "/keys"));
        rejects("unsafe", () -> discoveryEndpoint(discovery.put("jwks_uri", ISSUER + ".invalid/keys"), "jwks_uri"));
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        KeyPair pair = generator.generateKeyPair();
        RSAPublicKey key = (RSAPublicKey) pair.getPublic();
        JSONObject jwk = new JSONObject().put("kty", "RSA").put("kid", "sample")
            .put("n", encode(key.getModulus().toByteArray())).put("e", encode(key.getPublicExponent().toByteArray()));
        JSONArray keys = new JSONArray().put(jwk);
        JSONObject claims = new JSONObject().put("sub", "synthetic").put("iat", 1000).put("exp", 1300)
            .put("iss", ISSUER).put("aud", "issued").put("nonce", "unique");
        String token = sign(pair, claims);
        check(identity(token, keys, "issued", "unique", 1100).equals("synthetic"));
        rejects("unsafe", () -> identity(token, keys, "other", "unique", 1100));
        rejects("unsafe", () -> identity(token, keys, "issued", "mismatch", 1100));
        rejects("unsafe", () -> identity(token, keys, "issued", "unique", 1300));
        rejects("unsafe", () -> identity(token, keys, "issued", "unique", 500));
        rejects("unsafe", () -> identity(token, new JSONArray().put(jwk).put(jwk), "issued", "unique", 1100));
        rejects("unsafe", () -> identity(sign(generator.generateKeyPair(), claims), keys, "issued", "unique", 1100));
        rejects("unsafe", () -> identity(sign(pair, claims.put("iss", "other")), keys, "issued", "unique", 1100));
        rejects("unsafe", () -> identity(sign(pair, claims.put("iss", ISSUER).put("sub", " ")), keys, "issued", "unique", 1100));
    }
    private static String event(String type, String key, Object value) throws Exception {
        JSONObject body = new JSONObject().put("type", type);
        if (key != null) body.put(key, value);
        return "event: " + type + "\r\ndata: " + body + "\r\n\r\n";
    }
    // Exercise the actual OkHttp response boundary. The plan route can return a
    // chunked event stream with no Content-Type and an empty final output array.
    private static void transport() throws Exception {
        String expected = "שלום 👋 Hello";
        String events = event("response.created", null, null)
            + event("response.output_text.delta", "delta", expected)
            + event("response.metadata", null, null)
            + event("response.output_text.done", "text", expected)
            + event("response.completed", "response", new JSONObject().put("status", "completed").put("output", new JSONArray()));
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            server.setSoTimeout(4000);
            FutureTask<Void> send = new FutureTask<>(() -> {
                try (Socket socket = server.accept()) {
                    socket.setSoTimeout(4000);
                    okio.BufferedSource input = Okio.buffer(Okio.source(socket));
                    while (!input.readUtf8LineStrict(8192).isEmpty()) { /* read request headers */ }
                    okio.BufferedSink output = Okio.buffer(Okio.sink(socket));
                    output.writeUtf8("HTTP/1.1 200 OK\r\nConnection: close\r\nTransfer-Encoding: chunked\r\n\r\n");
                    for (byte b : bytes(events)) output.writeUtf8("1\r\n").writeByte(b).writeUtf8("\r\n");
                    output.writeUtf8("0\r\n\r\n").flush();
                }
                return null;
            });
            new Thread(send).start();
            OkHttpClient client = new OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY)
                .callTimeout(5, TimeUnit.SECONDS).retryOnConnectionFailure(false).build();
            Request req = new Request.Builder().url("http://127.0.0.1:" + server.getLocalPort() + "/responses")
                .post(okhttp3.RequestBody.create(null, new byte[0])).build();
            try (Response res = client.newCall(req).execute()) {
                check(res.code() == 200 && res.body().contentType() == null);
                check(expected.equals(PhoneChatGPT.readReply(res)));
                try (Response plain = res.newBuilder().header("Content-Type", "text/plain")
                        .body(okhttp3.ResponseBody.create(okhttp3.MediaType.get("text/plain"), events)).build()) {
                    check(expected.equals(PhoneChatGPT.readReply(plain)));
                }
                try (Response encoded = res.newBuilder().header("Content-Encoding", "unknown")
                        .body(okhttp3.ResponseBody.create(null, bytes(events))).build()) {
                    rejects("reply-encoding", () -> PhoneChatGPT.readReply(encoded));
                }
            } finally {
                client.connectionPool().evictAll();
                send.get(5, TimeUnit.SECONDS);
            }
        }
    }
    private static JSONObject sent(okhttp3.RequestBody request) throws Exception {
        Buffer sink = new Buffer();
        request.writeTo(sink);
        check(request.contentLength() == sink.size());
        return new JSONObject(sink.readUtf8());
    }
    private static void pickerAndAttachments() throws Exception {
        JSONObject first = new JSONObject().put("slug", "fast").put("visibility", "list")
            .put("input_modalities", new JSONArray().put("text")).put("instructions", "internal");
        JSONObject second = new JSONObject().put("slug", "vision").put("visibility", "list")
            .put("display_name", "Model Two").put("default_reasoning_level", "high")
            .put("supported_reasoning_levels", new JSONArray().put(new JSONObject().put("effort", "low"))
                .put("high").put("high").put("max").put("ultra"))
            .put("input_modalities", new JSONArray().put("text").put("image").put("audio"));
        JSONArray models = catalog(new JSONObject().put("models", new JSONArray().put(
            new JSONObject().put("slug", "hidden").put("visibility", "hide")).put(first).put(second).put(first)));
        check(models.length() == 2 && !models.toString().contains("internal"));
        check("fast".equals(select(models, "", "").getString("name")) && models.getJSONObject(0).getBoolean("default"));
        JSONObject vision = select(models, "vision", "ultra");
        check("Model Two".equals(vision.getString("name")) && !vision.getBoolean("default"));
        check("high".equals(vision.getString("defaultEffort")) && vision.getJSONArray("efforts").length() == 4);
        check(!contains(vision.getJSONArray("media"), "audio") && contains(vision.getJSONArray("media"), "image"));
        rejects("unsupported", () -> select(models, "hidden", ""));
        rejects("unsupported", () -> select(models, "vision", "medium"));
        rejects("unsupported", () -> select(models, "", "high"));
        JSONObject prompt = new JSONObject().put("role", "user").put("content", "שלום \"hello\"");
        JSONArray history = new JSONArray().put(prompt);
        JSONObject text = sent(PhoneOpenAIInput.create(models, "", "", history, null));
        check("fast".equals(text.getString("model")) && !text.has("reasoning"));
        check(!text.getBoolean("store") && text.getBoolean("stream"));
        JSONObject image = new JSONObject().put("type", "image").put("mime", "image/jpeg").put("data", "/9j/2Q==");
        JSONObject pdf = new JSONObject().put("type", "file").put("mime", "application/pdf")
            .put("name", "שלום \"file\".pdf").put("data", "JVBERg==");
        JSONArray both = new JSONArray().put(image).put(pdf);
        rejects("unsupported", () -> PhoneOpenAIInput.create(models, "fast", "", history, both));
        rejects("unsupported", () -> PhoneOpenAIInput.create(models, "fast", "", history, new JSONArray().put(pdf)));
        for (String type : new String[]{"audio", "video"})
            rejects("unsupported", () -> PhoneOpenAIInput.create(models, "vision", "", history, new JSONArray().put(
                new JSONObject().put("type", type).put("mime", type + "/mp4").put("data", "YQ=="))));
        JSONObject request = sent(PhoneOpenAIInput.create(models, "vision", "max", history, both));
        check("max".equals(request.getJSONObject("reasoning").getString("effort")));
        check(request.getBoolean("stream") && !request.getBoolean("store") && "vision".equals(request.getString("model")));
        JSONArray input = request.getJSONArray("input").getJSONObject(0).getJSONArray("content");
        check(input.length() == 3 && prompt.getString("content").equals(input.getJSONObject(0).getString("text")));
        check("data:image/jpeg;base64,/9j/2Q==".equals(input.getJSONObject(1).getString("image_url")));
        check("auto".equals(input.getJSONObject(1).getString("detail")));
        check("input_file".equals(input.getJSONObject(2).getString("type"))
            && pdf.getString("name").equals(input.getJSONObject(2).getString("filename"))
            && "data:application/pdf;base64,JVBERg==".equals(input.getJSONObject(2).getString("file_data")));
        JSONObject empty = new JSONObject().put("role", "user").put("content", "");
        JSONArray mediaOnly = new JSONArray().put(empty);
        rejects("unsafe", () -> PhoneOpenAIInput.create(models, "vision", "", mediaOnly, new JSONArray()));
        java.nio.file.Path fixture = java.nio.file.Files.createTempFile("genie-synthetic-", ".txt");
        try {
            byte[] data = new byte[3*8192+17];
            for (int i=0; i<data.length; i++) data[i]=(byte)(i%96+30);
            java.nio.file.Files.write(fixture, data);
            JSONObject file = new JSONObject().put("type", "file").put("name","example.txt").put("mime", "text/plain")
                .put("source", fixture.toFile());
            JSONArray attachment = new JSONArray().put(file);
            JSONObject body = sent(PhoneOpenAIInput.create(models, "fast", "", mediaOnly, attachment));
            JSONArray content = body.getJSONArray("input").getJSONObject(0).getJSONArray("content");
            check(content.length() == 1 && ("data:text/plain;base64,"+java.util.Base64.getEncoder().encodeToString(data))
                .equals(content.getJSONObject(0).getString("file_data")));
            check(!body.toString().contains(fixture.getFileName().toString()));
            file.put("source", fixture.toString());
            rejects("unsafe", () -> PhoneOpenAIInput.create(models, "fast", "", mediaOnly, attachment));
        } finally {
            java.nio.file.Files.deleteIfExists(fixture);
        }
        JSONArray followUp = new JSONArray().put(empty.put("media", both))
            .put(new JSONObject().put("role", "assistant").put("content", "Answer")).put(prompt);
        JSONObject next = sent(PhoneOpenAIInput.create(models, "vision", "low", followUp, null));
        check(!next.toString().contains("base64") && next.getJSONArray("input").length() == 3);
        JSONObject captioned = sent(PhoneOpenAIInput.create(models, "vision", "high", followUp, both));
        check(captioned.getJSONArray("input").getJSONObject(2).getJSONArray("content").length() == 3);
        // A coordinator turn uses the same subscription encoder, no worker tools
        // or synthetic assistant answer, and only the current user-selected media.
        JSONObject coordinated = sent(PhoneOpenAIInput.create(models, "vision", "high",
            SuperGenie.outbound(followUp), both));
        JSONArray rows = coordinated.getJSONArray("input");
        check(!coordinated.has("tools") && !coordinated.getBoolean("store") && rows.length()==4);
        check(rows.getJSONObject(0).getString("role").equals("user") &&
            rows.getJSONObject(0).getString("content").contains("SuperGenie"));
        check(rows.getJSONObject(2).getString("role").equals("assistant") &&
            rows.getJSONObject(3).getJSONArray("content").length()==3);
        check(!followUp.toString().contains("SuperGenie") && !captioned.toString().contains("SuperGenie"));
        SuperGenie.Epoch epoch=new SuperGenie.Epoch();
        JSONObject draft=new JSONObject();
        check(!epoch.matches("first",draft));
        draft.put("superGenieEpoch",epoch.current("first"));
        check(epoch.matches("first",draft)&&!epoch.matches("second",draft));
        check(!epoch.matches("first",draft));
        draft.put("superGenieEpoch",epoch.current("first"));
        check(!new SuperGenie.Epoch().matches("first",draft));
        check(!epoch.matches("",draft)&&!epoch.matches("first",draft));
        rejects("unsafe", () -> PhoneOpenAIInput.create(models, "vision", "", history,
            new JSONArray().put(image.put("data", "bad\"text"))));
        rejects("unsupported", () -> PhoneOpenAIInput.create(models, "vision", "", history,
            new JSONArray().put(image.put("mime", "image/jpeg;evil"))));
        rejects("unsupported", () -> PhoneOpenAIInput.create(models, "vision", "", history,
            new JSONArray().put(pdf.put("mime", "application/x-unknown"))));
    }
    private static String completed(JSONArray items) throws Exception {
        return event("response.completed", "response", new JSONObject().put("status", "completed").put("output", items));
    }
    private static void agent() throws Exception {
        JSONArray models = catalog(new JSONObject().put("models", new JSONArray().put(
            new JSONObject().put("visibility", "list").put("slug", "test"))));
        JSONArray history = new JSONArray().put(new JSONObject().put("role", "user").put("content", "test"));
        JSONArray image = new JSONArray().put(new JSONObject().put("type", "image").put("mime", "image/jpeg")
            .put("data", "/9j/2Q=="));
        String jpeg = "data:image/jpeg;base64,/9j/2Q==";
        int[] calls = {0}, submissions = {0};
        PhoneAgentTools tools = new PhoneAgentTools() {
            public String instructions() { return "Test workspace"; }
            public JSONArray specs() throws Exception {
                return new JSONArray().put(new JSONObject().put("name", "read").put("description", "Inspect a file")
                    .put("parameters", new JSONObject().put("type", "object")));
            }
            public JSONObject call(String name, JSONObject args) throws Exception {
                check("read".equals(name) && args.getInt("n") == 1);
                calls[0]++;
                return new JSONObject().put("text", "result").put("success", true).put("image", jpeg);
            }
        };
        JSONObject call = new JSONObject().put("type", "function_call").put("namespace", "genie")
            .put("name", "read").put("arguments", "{\"n\":1}").put("call_id", "a").put("status", "completed");
        JSONObject reasoning = new JSONObject().put("type", "reasoning").put("encrypted_content", "example");
        String item = event("response.output_item.done", "item", call);
        String empty = completed(new JSONArray());
        String snapshot = completed(new JSONArray().put(reasoning).put(call));
        for (JSONArray media : new JSONArray[]{null, image}) {
            calls[0] = submissions[0] = 0;
            String answer = PhoneOpenAIAgent.run(models, "", "", history, media, tools, () -> {}, (body, output) -> {
                JSONObject request = sent(body), ns = request.getJSONArray("tools").getJSONObject(0);
                check(!request.getBoolean("store") && request.getBoolean("stream") && !request.has("previous_response_id"));
                check("namespace".equals(ns.getString("type")) && "genie".equals(ns.getString("name")));
                JSONObject fn = ns.getJSONArray("tools").getJSONObject(0);
                check("function".equals(fn.getString("type")) && "read".equals(fn.getString("name")) && !fn.getBoolean("strict"));
                check(tools.instructions().equals(request.getString("instructions")));
                JSONArray input = request.getJSONArray("input");
                if (media != null) check(jpeg.equals(input.getJSONObject(0).getJSONArray("content").getJSONObject(1).getString("image_url")));
                if (++submissions[0] == 1) {
                    check(input.length() == 1 && calls[0] == 0);
                    return stream(new Buffer().writeUtf8(item + snapshot), output);
                }
                check(input.length() == 4 && "example".equals(input.getJSONObject(1).getString("encrypted_content")));
                check("a".equals(input.getJSONObject(2).getString("call_id")));
                JSONObject result = input.getJSONObject(3);
                check("function_call_output".equals(result.getString("type")) && "a".equals(result.getString("call_id")));
                check(jpeg.equals(result.getJSONArray("output").getJSONObject(1).getString("image_url")));
                return stream(new Buffer().writeUtf8(event("response.output_text.delta", "delta", "done") + empty), output);
            });
            check("done".equals(answer) && calls[0] == 1 && submissions[0] == 2);
        }
        calls[0] = 0;
        rejects("reply-cutoff", () -> PhoneOpenAIAgent.run(models, "", "", history, null, tools, () -> {},
            (body, output) -> stream(new Buffer().writeUtf8(item), output)));
        for (JSONObject bad : new JSONObject[]{call, new JSONObject(call.toString()).put("call_id","b").put("name","other"),
                new JSONObject(call.toString()).put("call_id","b").put("namespace","other"),
                new JSONObject(call.toString()).put("call_id","b").put("arguments","[]")}) {
            rejects("reply-fields", () -> PhoneOpenAIAgent.run(models, "", "", history, null, tools, () -> {},
                (body, output) -> stream(new Buffer().writeUtf8(completed(new JSONArray().put(call).put(bad))), output)));
        }
        check(calls[0] == 0);
        rejects("cancelled", () -> PhoneOpenAIAgent.run(models, "", "", history, null, tools,
            () -> { if (calls[0] != 0) throw new Failure("cancelled"); },
            (body, output) -> stream(new Buffer().writeUtf8(item + empty), output)));
        check(calls[0] == 1);
        calls[0] = 0;
        rejects("agent-limit", () -> PhoneOpenAIAgent.run(models, "", "", history, null, tools, () -> {},
            (body, output) -> stream(new Buffer().writeUtf8(completed(new JSONArray().put(
                new JSONObject(call.toString()).put("call_id", "c" + calls[0])))), output)));
        check(calls[0] == 24);
    }
    // Exercise the actual path capability and HTTP replay together. The
    // synthetic provider gets a filename, asks to read it, then writes a result.
    private static void fileTurn() throws Exception {
        java.io.File root = java.nio.file.Files.createTempDirectory("agent-room-").toFile().getCanonicalFile();
        String room = "123456789abcdef0123456789abcdef0";
        java.io.File source = new java.io.File(root, "private-cache-name");
        try {
            java.nio.file.Files.write(source.toPath(), bytes("synthetic input"));
            PhoneAgentWorkspace tools = new PhoneAgentWorkspace(root, room, "chatgpt", name -> {}, null);
            tools.accept(new JSONArray().put(new JSONObject().put("name", "sample.txt")
                .put("mode", "workspace").put("source", source)));
            String inputPath = tools.attachments().getJSONObject(0).getString("path");
            JSONArray models = catalog(new JSONObject().put("models", new JSONArray().put(
                new JSONObject().put("visibility", "list").put("slug", "test"))));
            JSONArray history = new JSONArray().put(new JSONObject().put("role", "user")
                .put("content", "Summarize " + inputPath));
            int[] turns = {0};
            String answer = PhoneOpenAIAgent.run(models, "", "", history, null, tools, () -> {}, (body, output) -> {
                JSONObject request = sent(body);
                check(!request.toString().contains("private-cache-name"));
                JSONArray input = request.getJSONArray("input");
                int n = turns[0]++;
                check(input.length() == 1 + 2*n);
                if (n == 0) check(!request.toString().contains("synthetic input"));
                else {
                    JSONObject result = new JSONObject(input.getJSONObject(2*n).getString("output"));
                    check(result.getBoolean("success"));
                    JSONObject details = new JSONObject(result.getString("text"));
                    if (n == 1) check("synthetic input".equals(details.getString("text")));
                    else {
                        check("out/result.txt".equals(details.getString("path")));
                        return stream(new Buffer().writeUtf8(event("response.output_text.delta", "delta", "Saved")
                            + completed(new JSONArray())), output);
                    }
                }
                JSONObject args = n == 0 ? new JSONObject().put("path", inputPath)
                    : new JSONObject().put("name", "result.txt").put("text", "summary");
                JSONObject call = new JSONObject().put("type", "function_call").put("namespace", "genie")
                    .put("name", n == 0 ? "read_text" : "write_text").put("call_id", "step"+n)
                    .put("arguments", args.toString());
                return stream(new Buffer().writeUtf8(completed(new JSONArray().put(call))), output);
            });
            check(turns[0] == 3 && "Saved".equals(answer) && tools.events().length() == 2);
            PhoneAgentWorkspace next = new PhoneAgentWorkspace(root, room, "chatgpt", name -> {}, null);
            check(java.util.Arrays.equals(bytes("summary"), java.nio.file.Files.readAllBytes(next.resolve("out/result.txt").toPath())));
        } finally {
            PhoneAgentWorkspace.erase(root, room, "");
            source.delete();
            new java.io.File(root, "agent-files").delete();
            root.delete();
        }
    }
    private static void inference() throws Exception {
        JSONArray models = new JSONArray().put(new JSONObject().put("visibility", "hide").put("slug", "hidden"))
            .put(new JSONObject().put("visibility", "list").put("slug", "selected"));
        check("selected".equals(catalog(new JSONObject().put("models", models)).getJSONObject(0).getString("id")));
        rejects("subscription", () -> catalog(new JSONObject().put("data", models)));
        JSONObject question = new JSONObject().put("role", "user").put("content", "sample").put("tools", "untrusted");
        JSONObject answer = new JSONObject().put("role", "assistant").put("content", "answer");
        JSONObject body = request("selected", new JSONArray().put(question).put(answer).put(question), "", false);
        check(body.length() == 4 && !body.getBoolean("store") && body.getBoolean("stream"));
        check(body.getJSONArray("input").length() == 3 && !body.toString().contains("untrusted"));
        rejects("unsafe", () -> request("selected", new JSONArray().put(answer), "", false));
        rejects("unsafe", () -> request("selected", new JSONArray().put(question.put("role", "system")), "", false));
        String text = event("response.output_text.delta", "delta", "שלום ") + event("response.output_text.delta", "delta", "עולם");
        check("שלום עולם".equals(stream(new Buffer().writeUtf8(text + event("response.completed", null, null)))));
        rejects("reply-cutoff", () -> stream(new Buffer().writeUtf8(text)));
        rejects("reply-cutoff", () -> stream(new Buffer().writeUtf8(text + "data: [DONE]\n\n")));
        rejects("reply-incomplete", () -> stream(new Buffer().writeUtf8(text + event("response.incomplete", null, null))));
        String hello = "Hello 👋";
        JSONObject part = new JSONObject().put("type", "output_text").put("text", hello);
        JSONObject message = new JSONObject().put("type", "message").put("role", "assistant")
            .put("content", new JSONArray().put(part));
        JSONObject internal = new JSONObject().put("type", "reasoning").put("content", new JSONArray().put(part));
        JSONObject result = new JSONObject().put("status", "completed").put("output", new JSONArray().put(internal).put(message));
        String full = event("response.completed", "response", result);
        String done = event("response.output_text.done", "text", hello);
        String completed = event("response.completed", null, null);
        String item = event("response.output_item.done", "item", message);
        String emptyFinal = event("response.completed", "response", new JSONObject().put("output", new JSONArray()));
        check(hello.equals(stream(new Buffer().writeUtf8(item + emptyFinal))));
        String brokenItem = event("response.output_item.done", "item", JSONObject.NULL);
        check("complete".equals(stream(new Buffer().writeUtf8(item + brokenItem
            + event("response.output_text.done", "text", "complete") + emptyFinal))));
        rejects("reply-fields", () -> stream(new Buffer().writeUtf8(
            event("response.output_item.done", "item", new JSONObject(message.toString()).put("status","incomplete")) + emptyFinal)));
        check(hello.equals(stream(new Buffer().writeUtf8("data: ping\n\n" + done + item + full))));
        rejects("reply-cutoff", () -> stream(new Buffer().writeUtf8(item + done)));
        String missing = event("response.output_text.delta", "delta", JSONObject.NULL);
        String invalid = event("response.output_text.done", "text", new JSONObject().put("note", "internal"));
        rejects("reply-fields", () -> stream(new Buffer().writeUtf8(text + missing + completed)));
        rejects("reply-fields", () -> stream(new Buffer().writeUtf8(invalid + completed)));
        check(hello.equals(stream(new Buffer().writeUtf8(missing + invalid + full))));
        check("שלום עולם".equals(stream(new Buffer().writeUtf8(text + invalid + emptyFinal))));
        rejects("reply-media", () -> stream(new Buffer().writeUtf8("<html>Sign in</html>\n\n" + full)));
        rejects("reply-media", () -> stream(new Buffer().writeUtf8(result.toString())));
        rejects("reply-empty", () -> stream(new Buffer().writeUtf8(
            event("response.output_item.done", "item", internal) + emptyFinal)));
        String oversize = event("response.output_text.delta", "delta", new String(new char[256001]).replace('\0', 'a'));
        rejects("reply-size", () -> stream(new Buffer().writeUtf8(oversize + completed)));
        check(hello.equals(stream(new Buffer().writeUtf8(full))));
        check(hello.equals(stream(new Buffer().writeUtf8(text + full))));
        check(hello.equals(stream(new Buffer().writeUtf8(done + completed))));
        check(hello.equals(stream(new Buffer().writeUtf8(done + full))));
        check(hello.equals(stream(new Buffer().writeUtf8("\ufeff: hello\n\nevent: ping\ndata: {}\n\ndata:\n\n"
            + "event: response.output_text.delta\ndata: {\"delta\":\"H\"}\n\n" + full.trim()))));
        check(hello.equals(stream(new Buffer().writeUtf8("event: response.output_text.done\ndata: {\"text\":\ndata: \""
            + hello + "\"}\n\nevent: response.completed\ndata: {}\n\n"))));
        check("decline".equals(stream(new Buffer().writeUtf8(event("response.refusal.done", "refusal", "decline")+completed))));
        part.put("type", "refusal").put("refusal", "cancel");
        check("cancel".equals(stream(new Buffer().writeUtf8(event("response.completed","response",result)))));
        message.put("role","user");
        rejects("reply-empty", () -> stream(new Buffer().writeUtf8(event("response.completed","response",result))));
        rejects("reply-cutoff", () -> stream(new Buffer().writeUtf8(done)));
        rejects("reply-json", () -> stream(new Buffer().writeUtf8("data: {broken}\n\n"+full)));
        rejects("reply-empty", () -> stream(new Buffer().writeUtf8(completed)));
        rejects("limit", () -> stream(new Buffer().writeUtf8("event: error\ndata: {\"error\":{\"code\":\"subscription_sharing_usage_limit_exceeded\"}}\n\n"+full)));
        rejects("usage-unavailable", () -> stream(new Buffer().writeUtf8(event("error","code","subscription_sharing_usage_unavailable"))));
        rejects("unsupported", () -> stream(new Buffer().writeUtf8(event("error","code","subscription_sharing_unsupported_capability"))));
        JSONObject error = new JSONObject().put("code", "subscription_sharing_usage_limit_exceeded")
            .put("message", "sensitive details");
        rejects("limit", () -> stream(new Buffer().writeUtf8(text +
            event("response.failed", "response", new JSONObject().put("error", error)))));
        rejects("subscription", () -> stream(new Buffer().writeUtf8(event("error", "code", "subscription_sharing_user_not_eligible"))));
        check("signin".equals(error(new JSONObject().put("error", "invalid_grant"), 400).getMessage()));
        check("unavailable".equals(error(new JSONObject().put("detail", "sensitive details"), 503).getMessage()));
    }
    private static void assistantLine() throws Exception {
        JSONObject account = new JSONObject().put("scope", SCOPES).put("subject", "one").put("client", "issued")
            .put("access", "synthetic").put("expires", System.currentTimeMillis() / 1000 + 600);
        String expected = owner("issued", "one");
        Request request = PhoneChatGPT.approvedLine(account, expected, () -> true, expected::equals);
        check(request.url().toString().equals("https://api.openai.com/v1/realtime?model=gpt-realtime-2.1"));
        check(request.method().equals("GET") && request.body() == null);
        check("Bearer synthetic".equals(request.header("Authorization")));
        rejects("consent", () -> PhoneChatGPT.approvedLine(account, expected, () -> true, id -> false));
        rejects("account", () -> PhoneChatGPT.approvedLine(account, owner("issued", "two"), () -> true, id -> true));
        rejects("cancelled", () -> PhoneChatGPT.approvedLine(account, expected, () -> false, expected::equals));
        java.util.concurrent.atomic.AtomicBoolean active = new java.util.concurrent.atomic.AtomicBoolean(true);
        rejects("cancelled", () -> PhoneChatGPT.approvedLine(account, expected, active::get,
            id -> active.getAndSet(false)));
        account.put("expires", 1).put("refresh", "fixture");
        rejects("signin", () -> PhoneChatGPT.approvedLine(account, expected, () -> true, expected::equals));
        account.put("scope", "openid");
        rejects("account", () -> PhoneChatGPT.approvedLine(account, expected, () -> true, expected::equals));
    }
    public static void main(String[] args) throws Exception {
        registration();
        assistantLine();
        loopback();
        identityChecks();
        inference();
        agent();
        fileTurn();
        pickerAndAttachments();
        transport();
        System.out.println("PhoneChatGPT passed " + checks + " offline checks");
    }
}
