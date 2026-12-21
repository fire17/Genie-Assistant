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

/** Checks only discover offers. Only a tap on a specific release can transfer or activate it. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private enum Result { CHANGED, PAGE, APK, ERROR }
    private static boolean checking,installing;
    private static int prepared,failed;
    private static final String SEEN="releaseSeen";
    private static long nextCheck;
    private static UpdateFeed ready;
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
        ready=null;
        failed=prepared=0;
        publish();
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
        publish();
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
        return !Assistant.overlayActive()&&!ChatCallService.inCall()&&!GeniePhone.inCall()&&audio!=null&&audio.getMode()==AudioManager.MODE_NORMAL;
    }
    private static boolean available(){
        return screen!=null&&!screen.isFinishing()&&!screen.isDestroyed()&&screen.hasWindowFocus()&&
            audioIdle(screen)&&!GenieSurface.synthetic();
    }
    private static void check(){
        if(screen==null||!enabled(screen))return;
        long now=SystemClock.elapsedRealtime();
        main.postDelayed(tick,nextCheck>now?nextCheck-now:MINUTE);
        if(!available()||checking||installing||now<nextCheck)return;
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
    private static void clear(File dir,String keep){
        File[] files=dir.listFiles();
        if(files!=null)for(File file:files)if(!file.getName().equals(keep))file.delete();
    }
    private static void validate(PackageManager pm,File file,UpdateFeed feed,long current)throws IOException{
        PackageInfo info=pm.getPackageArchiveInfo(file.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
        if(info==null||!feed.accepts(current,info.packageName,info.getLongVersionCode(),signer(info)))throw new IOException();
    }
    private static UpdateFeed discover(Context app,BooleanSupplier active)throws Exception{
        PackageManager pm=app.getPackageManager();
        if(!UpdateFeed.PACKAGE.equals(app.getPackageName()))throw new IOException();
        PackageInfo installed=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
        if(!UpdateFeed.SIGNER.equals(signer(installed)))throw new IOException();
        ConnectivityManager network=app.getSystemService(ConnectivityManager.class);
        if(network==null||network.getActiveNetwork()==null)throw new IOException();
        UpdateFeed feed=UpdateFeed.latest(Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a"),active);
        if(!active.getAsBoolean())throw new InterruptedIOException();
        if(feed.version<=installed.getLongVersionCode()){
            clear(UpdateProvider.directory(app),null);
            return null;
        }
        return feed;
    }
    static boolean background(Context app,BooleanSupplier running,Runnable done){
        if(!enabled(app)||checking||installing||screen!=null||!audioIdle(app)||GenieSurface.synthetic())return false;
        start(app,running,done);
        return true;
    }
    private static void start(Context app,BooleanSupplier running,Runnable done){
        checking=true;
        int token=generation;
        BooleanSupplier active=()->generation==token&&running.getAsBoolean();
        worker.execute(()->{
            try{
                UpdateFeed feed=discover(app,active);
                main.post(()->{
                    if(!active.getAsBoolean()||installing)return;
                    if(feed==null||!feed.sameApk(ready)){
                        ready=feed;
                        failed=prepared=0;
                        publish();
                    }
                });
            }catch(Exception ignored){
                // A transient network failure does not withdraw a known offer.
            }finally{main.post(()->{checking=false;done.run();});}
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

    // Page readiness, not a completed download or an installer result, is the receipt.
    static void publish(){
        if(!(screen instanceof GenieChat))return;
        GenieChat chat=(GenieChat)screen;
        if(!chat.surface.releaseReady())return;
        try{
            PackageInfo pkg=chat.getPackageManager().getPackageInfo(chat.getPackageName(),0);
            int base=(int)pkg.getLongVersionCode();
            int current=Math.max(base,chat.surface.currentPage());
            SharedPreferences state=prefs(chat);
            if(!state.contains(SEEN)){
                // Existing installations upgrading to the first release with notes.
                int previous=pkg.lastUpdateTime>pkg.firstInstallTime?0:base;
                state.edit().putInt(SEEN,previous).apply();
            }
            int notes=current>state.getInt(SEEN,0)?current:0;
            int offer=enabled(chat)&&ready!=null&&ready.version>current?ready.version:0;
            String phase=offer==0?"idle":installing?"installing":failed==offer?"error":prepared==offer?"ready":"available";
            chat.surface.releaseState(base,current,offer,phase,notes);
        }catch(PackageManager.NameNotFoundException ignored){}
    }
    static void read(GenieChat chat,int revision){
        if(screen!=chat||!chat.surface.releaseReady()||revision!=Math.max(UiUpdates.installed(chat),chat.surface.currentPage()))return;
        if(revision>prefs(chat).getInt(SEEN,0))prefs(chat).edit().putInt(SEEN,revision).apply();
    }

    static void install(GenieChat chat,int revision){
        if(chat.consumeSmsGesture())begin(chat,ready,revision);
    }
    static void granted(GenieChat chat,UpdateFeed request){
        // Resume only this Activity's single permission round trip, for the exact offer.
        if(request==ready&&chat.getPackageManager().canRequestPackageInstalls())begin(chat,request,request.version);
    }
    private static void begin(GenieChat chat,UpdateFeed request,int revision){
        if(installing||request==null||!enabled(chat)||
                !request.matches(revision,UiUpdates.installed(chat),chat.surface.currentPage())||
                !chat.surface.releaseReady())return;
        if(!quiet(chat)){failed=revision;publish();return;}
        Context app=chat.getApplicationContext();
        int token=generation;
        BooleanSupplier active=()->generation==token;
        installing=true;
        failed=0;
        publish();
        worker.execute(()->{
            try{
                // Never substitute another build, even when the channel advances mid-tap.
                UpdateFeed feed=discover(app,active);
                if(!request.sameApk(feed)){
                    main.post(()->finish(app,token,feed,Result.CHANGED));
                    return;
                }
                boolean page=prepare(app,feed,active);
                main.post(()->finish(app,token,feed,page?Result.PAGE:Result.APK));
            }catch(Exception unavailable){
                main.post(()->finish(app,token,request,Result.ERROR));
            }
        });
    }

    // Worker only. Recheck even cached bytes before handing a read grant to Android.
    private static boolean prepare(Context app,UpdateFeed feed,BooleanSupplier active)throws Exception{
        int current=UiUpdates.installed(app);
        if(!active.getAsBoolean()||feed.version<=current)throw new IOException();
        int staged=UiUpdates.version(app);
        if(staged==feed.version)return true;
        if(!feed.newer(current,staged))throw new IOException();
        File dir=UpdateProvider.directory(app);
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File apk=new File(dir,feed.name);
        clear(dir,feed.name);
        PackageManager pm=app.getPackageManager();
        if(apk.isFile()){
            try{
                feed.verify(apk);
                validate(pm,apk,feed,current);
                return false;
            }catch(IOException invalid){if(!apk.delete())throw invalid;}
        }
        if(UiUpdates.stage(app,feed,current,active))return true;
        if(!active.getAsBoolean()||dir.getUsableSpace()<2L*feed.bytes)throw new IOException();
        File part=new File(dir,"download.apk");
        try{
            feed.download(part,active);
            if(!active.getAsBoolean())throw new InterruptedIOException();
            validate(pm,part,feed,current);
            if(!part.renameTo(apk))throw new IOException();
            return false;
        }finally{part.delete();}
    }

    private static void finish(Context app,int token,UpdateFeed feed,Result result){
        installing=false;
        if(token!=generation||!enabled(app)){publish();return;}
        ready=feed;
        failed=result==Result.ERROR?feed.version:0;
        prepared=result==Result.PAGE||result==Result.APK?feed.version:0;
        publish();
        if(prepared==0||!(screen instanceof GenieChat)||!quiet(screen))return;
        GenieChat chat=(GenieChat)screen;
        if(!chat.surface.releaseReady()||!feed.matches(feed.version,UiUpdates.installed(chat),chat.surface.currentPage()))return;
        if(result==Result.PAGE){
            chat.recreate();
            return;
        }
        try{
            if(!chat.getPackageManager().canRequestPackageInstalls()){
                chat.requestInstallAccess(feed,new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:"+chat.getPackageName())));
            }else{
                UpdateReturn.arm(chat,feed.version,true,true);
                chat.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            }
        }catch(RuntimeException unavailable){
            UpdateReturn.clear(chat);
            failed=feed.version;
            publish();
        }
    }
}
