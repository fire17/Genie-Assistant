package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.Context;
import java.util.function.BooleanSupplier;
import okhttp3.Request;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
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

/** One private server per operation. Only the official runtime owns login and rotation.
 * The host invokes operations on a background executor and cancel() on teardown. */
public final class PhoneCodex {
    private static final Object SESSION=new Object();
    private final Activity activity;
    private final Context app;
    private final File root, home, marker;
    private volatile Operation current;

    public PhoneCodex(Activity activity) {
        this(activity,activity);
    }
    private PhoneCodex(Context context, Activity activity) {
        this.activity=activity;
        app=context.getApplicationContext();
        root=new File(app.getNoBackupFilesDir(),"phone-codex");
        home=new File(root,"home");
        marker=new File(root,"binding");
    }
    // A preloaded distribution can put the unchanged, verified ARM64 server
    // in the signed host's own library directory. Never launch a downloaded
    // cache file. Prefer the separately signed package as it gets updated.
    private File embeddedBinary(){
        if(!CodexPackage.supported())return null;
        String lib=app.getApplicationInfo().nativeLibraryDir;
        if(lib==null)return null;
        File path=new File(lib,"libcodex_app_server.so");
        try{return path.isFile()&&path.canExecute()&&path.equals(path.getCanonicalFile())?path:null;}
        catch(IOException e){return null;}
    }
    private long embeddedVersion(){
        if(embeddedBinary()==null)return 0;
        try(InputStream in=app.getAssets().open("codex/version.txt")){
            byte[] bytes=new byte[16];int n=in.read(bytes);
            if(n<=0||n==bytes.length||in.read()!=-1)return 0;
            String value=new String(bytes,0,n,StandardCharsets.US_ASCII).trim();
            return value.matches("[1-9][0-9]{0,9}")?Integer.parseInt(value):0;
        }catch(IOException|NumberFormatException e){return 0;}
    }
    long runtimeVersion(){return Math.max(embeddedVersion(),CodexPackage.installed(app));}
    private File runtimeBinary(){
        long bundled=embeddedVersion();
        if(bundled>0&&bundled>CodexPackage.installed(app))return embeddedBinary();
        return CodexPackage.executable(app);
    }
    public boolean installed() {
        try{return runtimeBinary()!=null;}catch(Exception ignored){return false;}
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
    private String label(String english, String hebrew) {
        return activity.getResources().getConfiguration().getLayoutDirection()==View.LAYOUT_DIRECTION_RTL ? hebrew : english;
    }
    private int dp(int n) { return Math.round(n*activity.getResources().getDisplayMetrics().density); }
    private TextView line(String text,int size,int color) {
        TextView v=new TextView(activity);
        v.setText(text);v.setTextSize(size);v.setTextColor(color);
        v.setTextDirection(View.TEXT_DIRECTION_LOCALE);v.setGravity(Gravity.CENTER);
        return v;
    }
    private Button action(String title,boolean primary) {
        Button b=new Button(activity);
        b.setText(title);b.setTextSize(16);b.setAllCaps(false);b.setSingleLine(false);
        b.setGravity(Gravity.CENTER);b.setFilterTouchesWhenObscured(true);
        b.setMinHeight(dp(50));b.setPadding(dp(12),dp(10),dp(12),dp(10));
        b.setTextColor(primary?0xff11223b:0xffccdeef);
        GradientDrawable fill=new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
            primary?new int[]{0xff9ef5ee,0xffd4d4ff}:new int[]{0,0});
        fill.setCornerRadius(dp(25));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x33132645:0x33adf9ff),fill,null));
        b.setStateListAnimator(null);
        return b;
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
        void openBrowser(String url){signInSheet(url,null);}
        void showCode(String code){signInSheet(PhoneCodexProtocol.DEVICE_PAGE,code);}
        void signInSheet(String url,String code) {
            activity.runOnUiThread(()->{
                if (current!=this || cancelled || expired) return;
                try {
                    if (activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) { stop(); return; }
                    ScrollView sheet=new ScrollView(activity);
                    LinearLayout body=new LinearLayout(activity);
                    body.setOrientation(LinearLayout.VERTICAL);
                    body.setPadding(dp(22),dp(24),dp(22),dp(10));sheet.addView(body);
                    TextView title=line(label("Sign in to Codex","כניסה ל־Codex"),22,0xffffffff);
                    title.setAccessibilityHeading(true);title.setTypeface(Typeface.DEFAULT_BOLD);
                    body.addView(title);
                    TextView hint=line(label("Finish signing in with ChatGPT in your browser, then return to Genie.",
                        "יש להשלים את הכניסה עם ChatGPT בדפדפן ולחזור לג׳יני."),15,0xffd9e6f5);
                    hint.setPadding(0,dp(10),0,dp(18));
                    hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
                    body.addView(hint);
                    if(code!=null){
                        hint.setText(label("Enter this code only at auth.openai.com, then return to Genie.",
                            "יש להזין את הקוד רק באתר auth.openai.com ולחזור לג׳יני."));
                        TextView token=line(code,26,0xffacfff0);
                        token.setTextDirection(View.TEXT_DIRECTION_LTR);token.setTypeface(Typeface.MONOSPACE,Typeface.BOLD);
                        token.setLetterSpacing(0.06f);token.setPadding(dp(8),dp(14),dp(8),dp(14));
                        token.setSaveEnabled(false);token.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
                        token.setImportantForContentCapture(View.IMPORTANT_FOR_CONTENT_CAPTURE_NO);
                        token.setTextClassifier(android.view.textclassifier.TextClassifier.NO_OP);
                        token.setTextIsSelectable(true);
                        GradientDrawable inset=new GradientDrawable();
                        inset.setColor(0x66101b31);inset.setCornerRadius(dp(16));inset.setStroke(dp(1),0x448ef8e6);
                        token.setBackground(inset);body.addView(token);
                        TextView status=line(label("Keep this code private.","אין לשתף את הקוד."),14,0xffbfd3e8);
                        status.setPadding(0,dp(10),0,dp(18));body.addView(status);
                    }
                    Button next=action(label("Continue with Codex","המשך עם Codex"),true);
                    Button cancel=action(activity.getString(android.R.string.cancel),false);
                    body.addView(next);body.addView(cancel);
                    dialog=GenieDialogs.builder(activity).setView(sheet).setOnCancelListener(d->stop()).create();
                    dialog.setOnDismissListener(d->{if(current==this)stop();});
                    Window window=dialog.getWindow();
                    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                    window.setGravity(Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
                    cancel.setOnClickListener(v->{if(dialog!=null)dialog.cancel();});
                    // The user's sign-in gesture starts the standard browser flow.
                    // Keep a retry on the phone if the browser was closed early.
                    Runnable launch=()->{
                        if(current!=this||cancelled||expired||activity.isFinishing()||activity.isDestroyed())return;
                        try {
                            activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url))
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                            hint.setText(label("Waiting for approval in your browser…","ממתינים לאישור בדפדפן…"));
                        } catch(RuntimeException noBrowser) {
                            hint.setText(label("Couldn’t open a browser. Check your browser and try again.",
                                "לא הצלחנו לפתוח דפדפן. כדאי לבדוק את הגדרות הדפדפן ולנסות שוב."));
                        }
                    };
                    next.setOnClickListener(v->{if(v.isAttachedToWindow()&&v.hasWindowFocus())launch.run();});
                    dialog.show();
                    window.setLayout(Math.min(dp(460),activity.getResources().getDisplayMetrics().widthPixels),
                        WindowManager.LayoutParams.WRAP_CONTENT);
                    if(code==null)launch.run();
                } catch (RuntimeException gone) { stop(); }
            });
        }
        void dismiss() {
            if(activity==null)return;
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
        return run(probe,timeoutSeconds,false,action);
    }
    private <T> T run(boolean probe,int timeoutSeconds,boolean live,Action<T> action) throws IOException {
        Operation op=current=new Operation();
        // Live calls have a separate connect deadline and an explicit foreground owner.
        Timer timer=live?null:new Timer("codex-timeout",true);
        if(timer!=null)timer.schedule(new TimerTask() {
            public void run() { op.expired=true; op.kill(); }
        },timeoutSeconds*1000L);
        File work=null;
        PhoneCodexTunnel tunnel=null;
        try {
            File binary=runtimeBinary();
            if (binary==null) throw new Blocked("unavailable");
            work=Files.createTempDirectory(app.getCacheDir().toPath(),"cx-").toFile();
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
                tunnel=new PhoneCodexTunnel(live);
                env.put("HTTPS_PROXY",tunnel.address());
            }
            op.check();
            op.child=process.start();
            op.check();
            op.server=new PhoneCodexProtocol(op.child.getInputStream(),op.child.getOutputStream(),
                new File(app.getCacheDir(),"phone-media"),op::check);
            op.server.initialize();
            T result=action.run(op,directory.getAbsolutePath());
            op.check();
            return result;
        } catch (Exception error) {
            throw op.error(error);
        } finally {
            if(timer!=null)timer.cancel();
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
    public void signIn() throws IOException {signIn(false);}
    void signIn(boolean deviceCode) throws IOException {
        synchronized (SESSION) {
            boolean fresh=!connected(), committed=false;
            try {
                if (fresh) clear(root);
                String owner=run(false,930,(op,cwd)->{
                    if(fresh){
                        if(deviceCode)op.server.deviceLogin(op::showCode);
                        else op.server.login(op::openBrowser);
                    }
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
        live(who,model,offer,profile,live,sink,null);
    }
    void live(String who,String model,String offer,String profile,PhoneCodexProtocol.Live live,
              PhoneCodexProtocol.LiveSink sink,PhoneCodexProtocol.DevEmoji dev)throws IOException {
        synchronized(SESSION){
            if(live.stopped())throw new IOException("cancelled");
            if(who.isEmpty()||!who.equals(owner()))throw new IOException("account");
            run(false,0,true,(op,cwd)->{
                op.server.live(who,cwd,model,offer,profile,live,sink,dev);
                return null;
            });
        }
    }
    // No login, shell, conversation or device code. The app server refreshes
    // its own account and checks the same subscription policy as Live 1.1.
    static Request lineRequest(Context app,BooleanSupplier active) throws IOException {
        PhoneCodex runtime=new PhoneCodex(app,null);
        String expected=runtime.binding();
        if(expected.isEmpty())return null;
        synchronized(SESSION){
            if(!active.getAsBoolean()||!expected.equals(runtime.binding()))throw new IOException("account");
            return runtime.run(false,14,(op,cwd)->{
                if(!active.getAsBoolean())throw new Blocked("cancelled");
                String who=op.server.identity();
                if(!expected.startsWith(who+":")||!expected.equals(runtime.binding())||!active.getAsBoolean())
                    throw new Blocked("account");
                return runtime.lineSocket();
            });
        }
    }

    // The same installed Genie app owns this one private login. No caller
    // supplies a path or destination. Never export, cache or log a token.
    private Request lineSocket() throws Exception {
        File file=new File(home,"auth.json");
        if(!file.equals(file.getCanonicalFile())||!Files.isRegularFile(file.toPath(),LinkOption.NOFOLLOW_LINKS)
            ||file.length()<1||file.length()>131072)throw new Blocked("signin");
        byte[] bytes=Files.readAllBytes(file.toPath());
        try {
            JSONObject record=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
            if(!"chatgpt".equals(record.optString("auth_mode","chatgpt"))||!record.isNull("OPENAI_API_KEY"))
                throw new Blocked("signin");
            JSONObject tokens=record.optJSONObject("tokens");
            Object value=tokens==null?null:tokens.opt("access_token");
            if(!(value instanceof String))throw new Blocked("signin");
            String access=(String)value;
            if(access.startsWith("sk-")||!access.matches("[!-~]{20,32768}"))throw new Blocked("signin");
            return new Request.Builder().url("https://api.openai.com/v1/realtime?model=gpt-realtime-2.1")
                .header("Authorization","Bearer "+access).build();
        }finally{Arrays.fill(bytes,(byte)0);}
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
