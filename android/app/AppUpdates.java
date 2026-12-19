package io.akeyo.genie.qa;

import android.app.Activity;
import android.media.AudioManager;
import android.view.*;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Foreground and scheduled checks share one worker. Automatic work has no path into an activity or a prompt. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private static boolean busy;
    private static long nextCheck;
    private static volatile UpdateFeed ready;
    private static final long MINUTE=60_000;

    private static volatile int generation;
    private static boolean pausedEditing;

    static boolean enabled(Context context){
        return prefs(context).getBoolean("automatic",true);
    }
    static void schedule(Context context){
        UpdateJob.schedule(context,enabled(context));
    }
    static void setEnabled(Context context,boolean enabled){
        Context app=context.getApplicationContext();
        if(Looper.myLooper()!=Looper.getMainLooper()){
            main.post(()->setEnabled(app,enabled));return;
        }
        if(enabled(app)==enabled)return;
        prefs(app).edit().putBoolean("automatic",enabled).apply();
        generation++;
        main.removeCallbacks(tick);
        schedule(app);
        if(enabled)checkSoon();
    }
    private static void checkSoon(){
        nextCheck=0;
        if(screen!=null&&enabled(screen)){
            main.removeCallbacks(tick);
            main.postDelayed(tick,1500);
        }
    }
    static boolean canRefresh(GenieChat chat){
        int staged=chat.getSharedPreferences("qa-ui",Context.MODE_PRIVATE).getInt("version",0);
        return staged>chat.surface.currentPage()&&enabled(chat)&&!pausedEditing&&audioIdle(chat)&&!GenieSurface.synthetic();
    }
    static void resume(Activity activity){
        UpdateReturn.resumed(activity);
        schedule(activity);
        screen=activity;
        main.removeCallbacks(tick);
        if(enabled(activity))main.postDelayed(tick,1500);
    }
    static void pause(Activity activity){
        if(screen!=activity)return;
        pausedEditing=!((GenieChat)activity).surface.updateSafe()||!keyboardClosed(activity);
        UpdateReturn.focus(activity,false);
        screen=null;
        main.removeCallbacks(tick);
    }
    static void focus(Activity activity,boolean focused){
        if(screen==activity)UpdateReturn.focus(activity,focused);
    }
    static void stopped(Activity activity){
        if(screen==null)UpdateReturn.stopped(activity);
    }
    private static boolean audioIdle(Context context){
        AudioManager audio=context.getSystemService(AudioManager.class);
        return !Assistant.overlayActive()&&!ChatCallService.inCall()&&audio!=null&&audio.getMode()==AudioManager.MODE_NORMAL;
    }
    private static boolean available(){
        return screen!=null&&!screen.isFinishing()&&!screen.isDestroyed()&&screen.hasWindowFocus()&&
            audioIdle(screen)&&!GenieSurface.synthetic();
    }
    private static void check(){
        if(screen==null||!enabled(screen))return;
        long now=SystemClock.elapsedRealtime();
        main.postDelayed(tick,nextCheck>now?nextCheck-now:MINUTE);
        if(!available()||busy||UpdateInstaller.pending(screen)||now<nextCheck)return;
        nextCheck=now+MINUTE;
        start(screen.getApplicationContext(),()->true,()->{});
    }
    private static String signer(PackageInfo info){
        if(info==null||info.signingInfo==null)return "";
        Signature[] keys=info.signingInfo.getApkContentsSigners();
        return keys!=null&&keys.length==1?UpdateFeed.hex(UpdateFeed.digest().digest(keys[0].toByteArray())):"";
    }
    static SharedPreferences prefs(Context context){
        return context.getSharedPreferences("qa-updates",Context.MODE_PRIVATE);
    }
    private static void later(Context context,UpdateFeed feed,long delay){
        prefs(context).edit().putInt("deferred",feed.version).putLong("until",System.currentTimeMillis()+delay).apply();
    }
    private static boolean deferred(Context context,UpdateFeed feed){
        SharedPreferences state=prefs(context);
        return state.getInt("deferred",0)==feed.version&&System.currentTimeMillis()<state.getLong("until",0);
    }
    private static void clear(File dir,String keep){
        File[] files=dir.listFiles();
        if(files!=null)for(File file:files)if(!file.getName().equals(keep))file.delete();
    }
    private static void validate(PackageManager pm,File file,UpdateFeed feed,long current)throws IOException{
        PackageInfo info=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
        if(info==null||!feed.accepts(current,info.packageName,info.getLongVersionCode(),signer(info)))throw new IOException();
    }
    private static UpdateFeed prepare(Context app,BooleanSupplier active,boolean idleForCache)throws Exception{
        PackageManager pm=app.getPackageManager();
        if(!UpdateFeed.PACKAGE.equals(app.getPackageName()))return null;
        PackageInfo installed=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
        if(!UpdateFeed.SIGNER.equals(signer(installed)))return null;
        long current=installed.getLongVersionCode();
        File dir=UpdateProvider.directory(app);
        ConnectivityManager network=app.getSystemService(ConnectivityManager.class);
        if(network==null||network.getActiveNetwork()==null)return null;
        UpdateFeed feed=UpdateFeed.latest(Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a"),active);
        if(!active.getAsBoolean())return null;
        if(!feed.newer(current,UiUpdates.version(app))){ready=null;clear(dir,null);return null;}
        UpdateFeed cached=ready;
        if(cached!=null&&!feed.sameApk(cached))ready=null;
        if(deferred(app,feed))return null;
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File apk=new File(dir,feed.name);
        clear(dir,feed.name);
        if(apk.isFile()){
            // Wait without re-reading an unchanged, already verified download.
            // An actual attempt still requires a fresh digest and signer check.
            boolean eligible=idleForCache&&UpdateInstaller.canAttempt(app,feed,idleForCache);
            if(feed.deferCachedScan(cached,apk.length(),eligible))return null;
            try{
                feed.verify(apk);
                validate(pm,apk,feed,current);
                return feed;
            }catch(IOException invalid){ready=null;if(!apk.delete())throw invalid;}
        }
        if(!active.getAsBoolean())return null;
        // Both paths use Android's active network, including mobile data.
        // The opt-out and job cancellation token applies to every transfer.
        File part=new File(dir,"download.apk");
        try{
            if(UiUpdates.stage(app,feed,current,active)||!active.getAsBoolean())return null;
            if(dir.getUsableSpace()<2L*feed.bytes)throw new IOException();
            feed.download(part,active);
            if(!active.getAsBoolean())return null;
            validate(pm,part,feed,current);
            if(!part.renameTo(apk))throw new IOException();
            return feed;
        }catch(Exception failed){
            if(active.getAsBoolean())later(app,feed,5*MINUTE);
            throw failed;
        }finally{part.delete();}
    }
    static boolean background(Context app,BooleanSupplier running,Runnable done){
        if(!enabled(app)||busy||screen!=null||UpdateInstaller.pending(app)
            ||!audioIdle(app)||GenieSurface.synthetic())return false;
        start(app,running,done);
        return true;
    }
    private static boolean installSafe(Context app){
        if(screen!=null)return quiet(screen);
        return !pausedEditing&&audioIdle(app)&&!GenieSurface.synthetic();
    }
    private static void start(Context app,BooleanSupplier running,Runnable done){
        // Only the main thread reads the editor and keyboard state. This hint
        // can postpone work, never authorize staging or submitting a session.
        boolean idleForCache=ready!=null&&installSafe(app);
        busy=true;
        int version=generation;
        BooleanSupplier active=()->generation==version&&running.getAsBoolean();
        Runnable finish=()->{busy=false;done.run();};
        worker.execute(()->{
            try{
                UpdateFeed feed=prepare(app,active,idleForCache);
                main.post(()->{
                    if(feed==null||!active.getAsBoolean()){finish.run();return;}
                    ready=feed;
                    if(!UpdateInstaller.canAttempt(app,feed,installSafe(app))){finish.run();return;}
                    worker.execute(()->{
                        int staged;
                        try{staged=UpdateInstaller.write(app,feed,active);}
                        catch(Exception failed){staged=-1;}
                        int id=staged;
                        main.post(()->{
                            // A call, editor, or opt-out may have arrived during the copy.
                            if(!active.getAsBoolean()||!UpdateInstaller.canAttempt(app,feed,installSafe(app))){
                                if(id>=0)UpdateInstaller.abandon(app,id);
                            }else{
                                if(id>=0)UpdateReturn.arm(app,feed.version,false,screen!=null&&screen.hasWindowFocus());
                                if(!UpdateInstaller.submit(app,feed,id))UpdateReturn.clear(app);
                            }
                            finish.run();
                        });
                    });
                });
            }catch(Exception failure){
                main.post(finish);
            }
        });
    }
    private static boolean quiet(Activity a){
        if(a!=screen||!available()||!((GenieChat)a).surface.updateSafe())return false;
        return keyboardClosed(a);
    }
    private static boolean keyboardClosed(Activity a){
        WindowInsets i=a.getWindow().getDecorView().getRootWindowInsets();
        if(i==null)return false;
        return Build.VERSION.SDK_INT>=30?!i.isVisible(WindowInsets.Type.ime()):
            i.getSystemWindowInsetBottom()<=i.getStableInsetBottom();
    }
    // Only Settings can surface a native build that Android will not accept quietly.
    static int manualRevision(Context app){
        UpdateFeed feed=ready;
        if(feed==null||!enabled(app)||UpdateInstaller.pending(app)||UpdateInstaller.canAttempt(app,feed,true))return 0;
        return feed.version;
    }
    static void reviewFromSettings(GenieChat chat,int revision){
        UpdateFeed feed=ready;
        if(feed==null||revision!=manualRevision(chat)||revision!=feed.version||busy||
                !quiet(chat)||!chat.surface.inSettings()||!chat.consumeSmsGesture())return;
        int token=generation;
        busy=true;
        worker.execute(()->{
            try{
                File apk=new File(UpdateProvider.directory(chat),feed.name);
                feed.verify(apk);
                validate(chat.getPackageManager(),apk,feed,UiUpdates.installed(chat));
                main.post(()->{
                    busy=false;
                    if(token!=generation||ready!=feed||!quiet(chat)||!chat.surface.inSettings())return;
                    try{
                        if(!chat.getPackageManager().canRequestPackageInstalls()){
                            nextCheck=0;
                            chat.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:"+chat.getPackageName())));
                        }else{
                            UpdateReturn.arm(chat,feed.version,true,true);
                            chat.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        }
                    }catch(RuntimeException unavailable){UpdateReturn.clear(chat);android.util.Log.w("Genie","Android update review unavailable");}
                });
            }catch(Exception unavailable){
                main.post(()->{busy=false;ready=null;checkSoon();});
            }
        });
    }
}
