package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.view.WindowManager;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import io.akeyo.genie.qa.PhoneCodexProtocol.Blocked;

/** One private server per operation. Only the official runtime reads its credentials.
 * The host invokes operations on a background executor and cancel() on teardown. */
public final class PhoneCodex {
    private static final Object SESSION=new Object();
    private final Activity activity;
    private final File root, home, marker;
    private volatile Operation current;

    public PhoneCodex(Activity activity) {
        this.activity=activity;
        root=new File(activity.getNoBackupFilesDir(),"phone-codex");
        home=new File(root,"home");
        marker=new File(root,"binding");
    }
    public boolean installed() {
        try { return CodexPackage.executable(activity)!=null; }
        catch (Exception ignored) { return false; }
    }
    private String binding() {
        try {
            if (marker.length()!=129 || !new File(home,"auth.json").isFile()) return "";
            String value=new String(Files.readAllBytes(marker.toPath()),StandardCharsets.US_ASCII);
            return value.matches("[0-9a-f]{64}:[0-9a-f]{64}") ? value : "";
        } catch (Exception ignored) { return ""; }
    }
    public String owner() {
        String value=binding();
        return value.isEmpty() ? "" : value.substring(0,64);
    }
    public boolean connected() { return !owner().isEmpty(); }
    public void cancel() {
        Operation op=current;
        if (op!=null) op.stop();
    }
    private static void clear(File directory) throws IOException {
        // Walk only this adapter's directory. Never follow runtime symlinks.
        if (!Files.exists(directory.toPath(),LinkOption.NOFOLLOW_LINKS)) return;
        Files.walkFileTree(directory.toPath(),new SimpleFileVisitor<Path>() {
            @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) throws IOException {
                Files.delete(file);
                return FileVisitResult.CONTINUE;
            }
            @Override public FileVisitResult postVisitDirectory(Path dir, IOException error) throws IOException {
                if (error!=null) throw error;
                Files.delete(dir);
                return FileVisitResult.CONTINUE;
            }
        });
    }
    private static String label(String english, String hebrew) {
        String language=Locale.getDefault().getLanguage();
        return "he".equals(language) || "iw".equals(language) ? hebrew : english;
    }
    private final class Operation {
        volatile boolean cancelled, expired;
        volatile Process child;
        AlertDialog dialog;
        PhoneCodexProtocol server;

        void kill() {
            Process running=child;
            if (running!=null) running.destroyForcibly();
        }
        void stop() { cancelled=true; kill(); }
        void check() throws Blocked {
            if (cancelled || Thread.currentThread().isInterrupted()) throw new Blocked("cancelled");
            if (expired) throw new Blocked(server!=null && server.started ? "uncertain" : "unavailable");
        }
        IOException error(Exception cause) {
            if (cancelled || Thread.currentThread().isInterrupted()) return new IOException("cancelled");
            if (cause instanceof Blocked) return new IOException(cause.getMessage());
            return new IOException(server!=null && server.started ? "uncertain" : "unavailable");
        }
        void showCode(String code) {
            activity.runOnUiThread(()->{
                if (current!=this || cancelled || expired) return;
                try {
                    if (activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) { stop(); return; }
                    dialog=GenieDialogs.builder(activity)
                        .setTitle(label("Sign in to Codex","כניסה ל־Codex"))
                        .setMessage(label("Enter this code at auth.openai.com. Keep it private.",
                            "יש להזין את הקוד באתר auth.openai.com בלבד. אין לשתף אותו.")+"\n\n\u2066"+code+"\u2069")
                        .setNegativeButton(android.R.string.cancel,(d,w)->stop())
                        .setOnCancelListener(d->stop())
                        .setPositiveButton(label("Open browser","פתיחה בדפדפן"),null).create();
                    dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    dialog.show();
                    // Leave the code visible on return, never put it on the clipboard or in a URL.
                    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                        if (current!=this || cancelled || expired) return;
                        try {
                            activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(PhoneCodexProtocol.DEVICE_PAGE))
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                        } catch (RuntimeException noBrowser) { stop(); }
                    });
                } catch (RuntimeException gone) { stop(); }
            });
        }
        void dismiss() {
            activity.runOnUiThread(()->{
                if (dialog!=null) {
                    try { dialog.dismiss(); } catch (RuntimeException ignored) {}
                    dialog=null;
                }
            });
        }
        void finish() {
            if (child==null) return;
            try {
                child.getOutputStream().close();
                if (!child.waitFor(1000,TimeUnit.MILLISECONDS)) kill();
            } catch (Exception ignored) { kill(); }
            try { child.waitFor(1,TimeUnit.SECONDS); }
            catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            try { child.getInputStream().close(); } catch (IOException ignored) {}
        }
    }
    private interface Action<T> { T run(Operation op, String cwd) throws Exception; }

    private <T> T run(boolean probe, int timeoutSeconds, Action<T> action) throws IOException {
        Operation op=current=new Operation();
        Timer timer=new Timer("codex-timeout",true);
        timer.schedule(new TimerTask() {
            public void run() { op.expired=true; op.kill(); }
        },timeoutSeconds*1000L);
        File work=null;
        PhoneCodexTunnel tunnel=null;
        try {
            File binary=CodexPackage.executable(activity);
            if (binary==null) throw new Blocked("unavailable");
            work=Files.createTempDirectory(activity.getCacheDir().toPath(),"cx-").toFile();
            File directory=new File(work,"empty"), provider=probe ? new File(work,"home") : home;
            Files.createDirectories(directory.toPath());
            Files.createDirectories(provider.toPath());
            File roots=new File(work,"ca.pem");
            PhoneCodexTunnel.exportSystemRoots(roots);
            ProcessBuilder process=new ProcessBuilder(PhoneCodexProtocol.command(binary.getAbsolutePath()))
                .directory(directory).redirectError(new File("/dev/null"));
            Map<String,String> env=process.environment();
            env.clear();
            env.put("PATH","/system/bin");
            env.put("HOME",provider.getPath());
            env.put("CODEX_HOME",provider.getPath());
            env.put("TMPDIR",work.getPath());
            env.put("CODEX_CA_CERTIFICATE",roots.getPath());
            env.put("SSL_CERT_FILE",roots.getPath());
            if (probe) {
                // No device auth, provider credentials, or network during a packaging check.
                env.put("HTTPS_PROXY","http://127.0.0.1:1");
            } else if (!PhoneCodexTunnel.hasResolver()) {
                tunnel=new PhoneCodexTunnel();
                env.put("HTTPS_PROXY",tunnel.address());
            }
            op.check();
            op.child=process.start();
            op.check();
            op.server=new PhoneCodexProtocol(op.child.getInputStream(),op.child.getOutputStream(),
                new File(activity.getCacheDir(),"phone-media"),op::check);
            op.server.initialize();
            T result=action.run(op,directory.getAbsolutePath());
            op.check();
            return result;
        } catch (Exception error) {
            throw op.error(error);
        } finally {
            timer.cancel();
            op.finish();
            current=null;
            op.dismiss();
            if (tunnel!=null) tunnel.close();
            if (work!=null) try { clear(work); } catch (IOException ignored) {}
        }
    }

    /** Install smoke test, always with a new anonymous temporary provider home. */
    public void probe() throws IOException {
        synchronized (SESSION) {
            run(true,30,(op,cwd)->{
                if (op.server.readAccount()!=null) throw new Blocked("unsafe");
                return null;
            });
        }
    }
    public void signIn() throws IOException {
        synchronized (SESSION) {
            boolean fresh=!connected(), committed=false;
            try {
                if (fresh) clear(root);
                String owner=run(false,930,(op,cwd)->{
                    if (fresh) op.server.login(op::showCode);
                    String verified=op.server.identity();
                    if (!fresh && !verified.equals(owner())) throw new Blocked("account");
                    return verified;
                });
                if (fresh) {
                    // Reconnecting the same account cannot revive a previous login's sessions.
                    byte[] token=new byte[32];
                    new SecureRandom().nextBytes(token);
                    StringBuilder key=new StringBuilder(owner).append(':');
                    for (byte b : token) key.append(String.format(Locale.ROOT,"%02x",b & 255));
                    Files.write(marker.toPath(),key.toString().getBytes(StandardCharsets.US_ASCII),StandardOpenOption.CREATE_NEW);
                    if (!connected()) throw new Blocked("signin");
                }
                committed=true;
            } catch (IOException error) {
                if (error.getMessage()!=null && error.getMessage().matches("signin|limit|subscription|credits|unsafe|unavailable|cancelled|account"))
                    throw error;
                throw new IOException("unavailable");
            } finally {
                if (fresh && !committed) try { clear(root); } catch (IOException ignored) {}
            }
        }
    }
    void live(String who,String model,String offer,String profile,PhoneCodexProtocol.Live live,
              PhoneCodexProtocol.LiveSink sink)throws IOException {
        synchronized(SESSION){
            if(live.stopped())throw new IOException("cancelled");
            if(who.isEmpty()||!who.equals(owner()))throw new IOException("account");
            run(false,1200,(op,cwd)->{
                op.server.live(who,cwd,model,offer,profile,live,sink);
                return null;
            });
        }
    }
    public JSONArray models() throws IOException {
        synchronized (SESSION) {
            String who=owner();
            if (who.isEmpty()) throw new IOException("signin");
            return run(false,30,(op,cwd)->op.server.models(who));
        }
    }
    public JSONObject reply(String session, String text) throws IOException {
        return reply(session,text,"","",null);
    }
    public JSONObject reply(String session, String text, String model, String effort, JSONArray media) throws IOException {
        return reply(session,text,model,effort,media,null);
    }
    public JSONObject reply(String session, String text, String model, String effort, JSONArray media,
                            PhoneAgentTools tools) throws IOException {
        synchronized (SESSION) {
            String key=binding();
            if (key.isEmpty()) throw new IOException("signin");
            return run(false,240,(op,cwd)->op.server.reply(key.substring(0,64),key.substring(65),
                session,text,cwd,model,effort,media,tools));
        }
    }
    public void disconnect() throws IOException {
        cancel();
        synchronized (SESSION) {
            try {
                if (connected() && installed()) run(false,15,(op,cwd)->{ op.server.logout(); return null; });
            } catch (IOException offline) {
                // Local disconnect must be possible even if the runtime or network is unavailable.
            } finally {
                try {
                    Files.deleteIfExists(marker.toPath());
                    clear(root);
                } catch (IOException error) { throw new IOException("unavailable"); }
            }
        }
    }
}
