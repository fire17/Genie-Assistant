package io.akeyo.genie.qa;

import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.FormBody;
import okhttp3.HttpUrl;
import okio.Okio;

/** Synthetic browser traffic on the per-attempt loopback socket only. */
public final class PhoneOpenAIReturnTest {
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static FutureTask<FormBody> listen(PhoneOpenAILoopback tab, AtomicInteger finished) {
        FutureTask<FormBody> task = new FutureTask<>(() -> tab.receive(request -> {
            // A synchronous Android dismissal cannot cancel the accepted exchange.
            check(!tab.dismissed(request, true));
            check(finished.compareAndSet(0, request));
        }));
        new Thread(task).start();
        return task;
    }
    private static String request(PhoneOpenAILoopback tab, String params) throws Exception {
        int port = HttpUrl.get(tab.attempt.redirect).port();
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(2000);
            String request = "GET /auth/callback?" + params + " HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\n\r\n";
            socket.getOutputStream().write(request.getBytes(StandardCharsets.UTF_8));
            return Okio.buffer(Okio.source(socket)).readUtf8();
        }
    }
    private static void rejects(FutureTask<FormBody> task, String reason) throws Exception {
        try { task.get(2, TimeUnit.SECONDS); throw new AssertionError("Unexpected grant"); }
        catch (ExecutionException e) {
            check(e.getCause() instanceof PhoneOpenAIProtocol.Failure && reason.equals(e.getCause().getMessage()));
        }
    }
    private static void invalid(String response) {
        check(response.contains("400 Bad Request") && !response.contains("intent:") && !response.contains("<script"));
    }
    public static void main(String[] args) throws Exception {
        check(!PhoneOpenAILoopback.browserRequest(64000) && !PhoneOpenAILoopback.browserRequest(65000));
        check(PhoneOpenAILoopback.browserRequest(65001) && PhoneOpenAILoopback.browserRequest(65535));
        AtomicInteger finished = new AtomicInteger();
        try (PhoneOpenAILoopback old = new PhoneOpenAILoopback("");
             PhoneOpenAILoopback tab = new PhoneOpenAILoopback("")) {
            check(old.dismissed(old.request, true) && !old.dismissed(old.request, true));
            FutureTask<FormBody> grant = listen(tab, finished);
            check(!tab.dismissed(old.request, true)); // Delayed cancellation from a previous launch.
            check(!tab.dismissed(tab.request, false)); // Detached browser still on top.
            invalid(request(tab, "state=" + old.attempt.state + "&error=access_denied"));
            check(finished.get() == 0 && !grant.isDone());
            String response = request(tab, "state=" + tab.attempt.state + "&code=synthetic&client_id=issued");
            check("synthetic".equals(grant.get(2, TimeUnit.SECONDS).value(2)));
            check(finished.get() == tab.request && !tab.dismissed(tab.request, true));
            check(response.contains("200 OK") && response.contains("text/html") && response.contains("no-store"));
            check(response.contains("default-src 'none'") && response.contains("no-referrer"));
            check(response.contains("history.replaceState") && !response.contains("unsafe-inline"));
            check(response.contains("href='intent://return/chatgpt#Intent;scheme=io.akeyo.genie.qa;package=io.akeyo.genie.qa;end'"));
            for (String secret : new String[]{"synthetic", "issued", tab.attempt.state, tab.attempt.nonce, tab.attempt.verifier})
                check(!response.contains(secret));
        }
        finished.set(0);
        try (PhoneOpenAILoopback tab = new PhoneOpenAILoopback("")) {
            FutureTask<FormBody> grant = listen(tab, finished);
            String response = request(tab, "state=" + tab.attempt.state + "&error=access_denied&error_description=synthetic");
            rejects(grant, "cancelled");
            check(finished.get() == tab.request && response.contains("intent:") && !response.contains("synthetic"));
        }
        finished.set(0);
        try (PhoneOpenAILoopback tab = new PhoneOpenAILoopback("")) {
            FutureTask<FormBody> grant = listen(tab, finished);
            invalid(request(tab, "state=" + tab.attempt.state + "&code=one&code=two&client_id=issued"));
            rejects(grant, "unsafe");
            check(finished.get() == 0);
        }
        check(PhoneOpenAILanding.RETURNING.response(Locale.ENGLISH).contains("Open Genie Chat"));
        check(PhoneOpenAILanding.RETURNING.response(new Locale("he")).contains("lang=he dir=rtl"));
        check(PhoneOpenAILanding.DENIED.response(new Locale("he")).contains("הכניסה לא הושלמה"));
        System.out.println("ChatGPT browser return passed callback, dismissal, retry, fallback and privacy checks");
    }
}
