package io.akeyo.genie.qa;

import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Local fallback for browsers that cannot be dismissed as a Custom Tab.
 * No provider text, callback parameters or credentials enter this page. */
enum PhoneOpenAILanding {
    INVALID, RETURNING, DENIED;

    private static final String LINK =
        "intent://return/chatgpt#Intent;scheme=io.akeyo.genie.qa;package=io.akeyo.genie.qa;end";
    private static final String STYLE =
        "body{margin:0;min-height:100vh;min-height:100svh;background:#111629;color:#f5f7ff;"
        + "display:grid;place-items:center;font:1rem/1.55 system-ui,sans-serif;text-align:center}"
        + "main{max-width:21rem;padding:2rem 1.5rem}svg{width:5rem;display:block;margin:auto}"
        + "h1{font-size:1.55rem;line-height:1.25;margin:1.3rem 0 .65rem;text-wrap:balance}"
        + "p{color:#c1c9dd;margin:0 0 1.75rem;text-wrap:pretty}"
        + "a{display:block;background:#99f6ef;color:#111629;border-radius:1rem;padding:.95rem;"
        + "font-weight:650;text-decoration:none}a:focus-visible{outline:3px solid white;outline-offset:4px}";
    // Match the app launcher without making any further requests to the closed socket.
    private static final String LOGO =
        "<svg aria-hidden=true viewBox='0 0 108 108'><circle cx='54' cy='54' r='53' fill='#161a35'/>"
        + "<path fill='#99f6ef' d='M53 21C32 21 18 33 18 51C18 61 23 69 32 75L28 87Q27 90 31 89"
        + "L49 81C75 83 90 69 90 51C90 33 75 21 53 21Z'/><g fill='none' stroke-linecap='round'>"
        + "<path stroke='#16203c' stroke-width='5' d='M32 52C43 52 43 38 49 38S59 66 65 66S70 52 77 52'/>"
        + "<path stroke='#795c9a' stroke-width='3.5' d='M32 52C41 52 43 60 49 60S59 44 65 44S71 52 77 52'/></g></svg>";

    String response(Locale locale) {
        String headers = "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n"
            + "X-Content-Type-Options: nosniff\r\nConnection: close\r\n"
            + "Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
        if (this == INVALID) return "HTTP/1.1 400 Bad Request" + headers
            + "\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nInvalid sign-in request.";
        boolean he = "he".equals(locale.getLanguage()) || "iw".equals(locale.getLanguage());
        String title = this == DENIED
            ? (he ? "הכניסה לא הושלמה" : "Sign-in didn’t finish")
            : (he ? "חוזרים ל־<bdi>Genie Chat</bdi>" : "Returning to Genie Chat");
        String text = this == DENIED
            ? (he ? "אפשר לחזור לאפליקציה ולנסות שוב." : "You can try again in the app.")
            : (he ? "ג׳יני בודקת את החיבור. אם האפליקציה לא נפתחה, אפשר לפתוח אותה כאן."
                  : "Genie is checking the connection. If the app didn’t open, tap below.");
        String nonce = PhoneOpenAIProtocol.random();
        return "HTTP/1.1 200 OK" + headers + "; style-src 'nonce-" + nonce + "'; script-src 'nonce-" + nonce
            + "'\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<!doctype html><html "
            + (he ? "lang=he dir=rtl" : "lang=en dir=ltr") + "><head><meta charset=utf-8>"
            + "<meta name=viewport content='width=device-width,initial-scale=1'><title>Genie Chat</title>"
            + "<script nonce='" + nonce + "'>history.replaceState(null,'','/')</script>"
            + "<style nonce='" + nonce + "'>" + STYLE + "</style></head><body><main>"
            + LOGO + "<h1>" + title + "</h1><p>" + text + "</p><a href='" + LINK + "'>"
            + (he ? "פתיחת <bdi>Genie Chat</bdi>" : "Open Genie Chat") + "</a></main></body></html>";
    }

    void send(Socket socket) {
        try { socket.getOutputStream().write(response(Locale.getDefault()).getBytes(StandardCharsets.UTF_8)); }
        catch (IOException ignored) {} // A closed browser must not discard a verified callback.
    }
}
