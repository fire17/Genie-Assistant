package io.akeyo.genie.qa;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** Synthetic per-process credentials arrive via a private test pipe only. */
final class PhoneGoogleTest {
    private interface Request { void run() throws IOException; }
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }
    private static void expect(String reason, Request request) {
        try {
            request.run();
            throw new AssertionError();
        } catch (IOException error) {
            check(reason.equals(error.getMessage()));
        }
    }
    public static void main(String[] args) throws Exception {
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        PhoneGoogle google = new PhoneGoogle();
        check(!google.connected() && google.owner().isEmpty());
        expect("signin", () -> google.reply("", "text"));
        expect("invalid", () -> google.signIn("http://localhost/"));
        String code = reader.readLine();
        String wrong = code.substring(0, code.length() - 1) + (code.endsWith("1") ? "2" : "1");
        expect("unavailable", () -> google.signIn(wrong));
        check(!google.connected());
        google.signIn(code);
        check(google.connected() && google.owner().matches("[0-9a-f]{32}"));
        String text = "שלום • test / \n 😀";
        JSONObject first = google.reply("", text);
        String session = first.getString("session");
        check(session.matches("[0-9a-f]{32}") && first.getString("text").equals("Test reply"));
        check(google.reply(session, "follow up").getString("session").equals(session));
        expect("resume", () -> google.reply("other", "confused"));
        expect("unsafe", () -> google.reply(session, "/credits"));

        System.out.println("ready");
        check("wait".equals(reader.readLine()));
        FutureTask<Void> send = new FutureTask<>(() -> {
            expect("cancelled", () -> google.reply(session, "interrupt"));
            return null;
        });
        new Thread(send).start();
        check("stop".equals(reader.readLine()));
        expect("busy", () -> google.reply("", "late"));
        google.cancel();
        send.get(4, TimeUnit.SECONDS);
        check(google.connected());

        google.disconnect();
        check(!google.connected() && google.owner().isEmpty());
        google.signIn(code);
        System.out.println("reconnected");
        check("forged".equals(reader.readLine()));
        expect("unavailable", () -> google.reply(session, "keep private"));
        check(!google.connected() && google.owner().isEmpty());
        google.signIn(code);
        System.out.println("verified");
        check("exit".equals(reader.readLine()));
        expect("unavailable", () -> google.reply(session, "discard"));
        check(!google.connected() && google.owner().isEmpty());
    }
}
