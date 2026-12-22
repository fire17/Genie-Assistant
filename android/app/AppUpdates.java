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

/** Discovery is shared. Automatic transfer is limited to foreground development sessions. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private enum Result { CHANGED, PAGE, APK, PERMISSION, ERROR }
    private static boolean checking,installing;
    private static boolean automaticTransfer,deferred;
    private static int prepared,failed,permissionNeeded;
    private static final String DEVELOPMENT="development", HOLD="developmentHold";
    private static final String SEEN="releaseSeen", OFFER="releaseOffer";
    private static long nextCheck,nextManual;
    private static UpdateFeed ready;
    private static boolean cacheLoaded;
    private static String checkResult="idle";
    private static final boolean ARM64=Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a");
    private static final long MINUTE=60_000, DEVELOPMENT_INTERVAL=15_000, IDLE_RETRY=2_000;

    private static volatile int generation;
    private static boolean pausedEditing;

    static boolean enabled(Context context){
        return prefs(context).getBoolean("automatic",true);
    }
    static synchronized boolean development(Context context){
        SharedPreferences state=prefs(context);
        if(state.contains(DEVELOPMENT))return state.getBoolean(DEVELOPMENT,false);
        if(!DevelopmentChannel.ownerBuild(context.getApplicationContext()))return false;
        // Keep the preference when a later public APK no longer has the marker.
        state.edit().putBoolean(DEVELOPMENT,true).apply();
        return true;
    }
    static void setDevelopment(GenieChat chat,boolean on){
        if(screen!=chat||!chat.surface.releaseReady())return;
        synchronized(AppUpdates.class){prefs(chat).edit().putBoolean(DEVELOPMENT,on).apply();}
        if(automaticTransfer)generation++;
        deferred=false;
        publish();
        checkSoon();
    }
    static void directChanged(Context app){
        generation++;
        prefs(app).edit().remove(OFFER).apply();
        cacheLoaded=true;
        ready=null;
        deferred=false;
        failed=prepared=permissionNeeded=0;
        checkResult="idle";
        publish();
        checkSoon();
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
        prefs(app).edit().putBoolean("automatic",enabled).remove(OFFER).apply();
        generation++;
        cacheLoaded=true;
        checkResult="idle";
        nextManual=0;
        ready=null;
        deferred=false;
        failed=prepared=permissionNeeded=0;
        publish();
        main.removeCallbacks(tick);
        schedule(app);
        if(enabled)checkSoon();
    }
    private static void wake(long delay){
        main.removeCallbacks(tick);
        if(screen!=null&&enabled(screen))main.postDelayed(tick,delay);
    }
    private static void checkSoon(){
        nextCheck=0;
        wake(screen!=null&&development(screen)?250:1500);
    }
    static boolean canRefresh(GenieChat chat){
        int staged=chat.getSharedPreferences("qa-ui",Context.MODE_PRIVATE).getInt("version",0);
        return !DeviceDev.active(chat.surface)&&staged>chat.surface.currentPage()&&enabled(chat)&&!pausedEditing&&audioIdle(chat)&&!GenieSurface.synthetic();
    }
    static void resume(Activity activity){
        UpdateReturn.resumed(activity);
        schedule(activity);
        screen=activity;
        publish();
        if(development(activity)&&enabled(activity))checkSoon();
        else wake(1500);
    }
    static void pause(Activity activity){
        if(screen!=activity)return;
        if(automaticTransfer)generation++;
        pausedEditing=!((GenieChat)activity).surface.updateSafe()||!keyboardClosed(activity);
        UpdateReturn.focus(activity,false);
        screen=null;
        main.removeCallbacks(tick);
    }
    static void focus(Activity activity,boolean focused){
        if(screen==activity)UpdateReturn.focus(activity,focused);
        if(screen==activity&&automaticTransfer&&!focused)generation++;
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
    private static long interval(Context app){
        return development(app)?DEVELOPMENT_INTERVAL:MINUTE;
    }
    private static boolean idle(GenieChat chat){
        return !DeviceDev.active(chat.surface)&&chat.surface.releaseReady()&&chat.surface.idleInbox()&&quiet(chat);
    }
    private static void check(){
        if(!(screen instanceof GenieChat)||!enabled(screen))return;
        GenieChat chat=(GenieChat)screen;
        long now=SystemClock.elapsedRealtime();
        boolean dev=development(chat);
        // Poll only the local idle gate while an offer is waiting. Refresh the
        // signed channel on becoming idle, never transfer from a cached offer.
        boolean busy=!available();
        if(automaticTransfer&&!idle(chat))generation++;
        if(!busy&&!checking&&!installing&&(now>=nextCheck||deferred&&idle(chat))){
            deferred=false;
            nextCheck=now+interval(chat);
            start(chat.getApplicationContext(),()->true,()->{});
        }
        wake(dev&&(deferred||busy||automaticTransfer)?IDLE_RETRY:busy?MINUTE:Math.max(1000,nextCheck-now));
    }
    static void checkNow(GenieChat chat){
        if(screen!=chat||!chat.surface.releaseReady()||!chat.consumeSmsGesture())return;
        long now=SystemClock.elapsedRealtime();
        if(!enabled(chat)||checking||installing||now<nextManual){publish();return;}
        if(!available()){publish("busy");return;}
        nextManual=now+5000;
        nextCheck=now+interval(chat);
        start(chat.getApplicationContext(),()->true,()->{});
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
        if(files!=null)for(File file:files)if(!file.getName().equals(keep)&&(keep==null||!file.getName().equals(keep+".ui")))file.delete();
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
        ReleaseControlClient.refresh(app,active);
        int page=UiUpdates.version(app);
        if(active.getAsBoolean()&&ReleaseControlClient.recover(app,page))UiUpdates.restoreBundled(app,page);
        long applied=Math.max(installed.getLongVersionCode(),UiUpdates.version(app));
        UpdateFeed feed=UpdateFeed.latest(ARM64,active,DirectUpdates.key(app),version->{
            if(version<=applied)return 0;
            ReleaseControl.Decision action=ReleaseControlClient.decision(app,version,true);
            return action==ReleaseControl.Decision.OFFER?2:action==ReleaseControl.Decision.STAGE?1:0;
        });
        if(!active.getAsBoolean())throw new InterruptedIOException();
        if(feed.version<=installed.getLongVersionCode()){
            clear(UpdateProvider.directory(app),null);
            return null;
        }
        ReleaseControl.Decision action=ReleaseControlClient.decision(app,feed.version,true);
        if(action==ReleaseControl.Decision.CANCELLED){
            File dir=UpdateProvider.directory(app);
            new File(dir,feed.name).delete();
            new File(dir,feed.name+".ui").delete();
        }
        return action==ReleaseControl.Decision.OFFER||action==ReleaseControl.Decision.STAGE?feed:null;
    }
    static boolean background(Context app,BooleanSupplier running,Runnable done){
        if(!enabled(app)||checking||installing||screen!=null||!audioIdle(app)||GenieSurface.synthetic())return false;
        start(app,running,done);
        return true;
    }
    // Main thread only. A successful background check must outlive the
    // JobService process, including when there is no Activity to update.
    private static void remember(Context app,UpdateFeed feed){
        // An active OTA can be newer than the installed APK. Skip the write
        // entirely rather than persisting and clearing it on every poll.
        if(feed!=null&&!ReleaseControlClient.offered(app,feed.version))feed=null;
        if(feed!=null&&screen instanceof GenieChat){
            GenieSurface surface=((GenieChat)screen).surface;
            if(surface.releaseReady()&&feed.version<=surface.currentPage())feed=null;
        }
        if(cacheLoaded&&(feed==null?ready==null:feed.sameApk(ready)))return;
        cacheLoaded=true;
        ready=feed;
        deferred=false;
        failed=prepared=permissionNeeded=0;
        SharedPreferences state=prefs(app);
        if(feed!=null){
            try{
                PackageInfo pkg=app.getPackageManager().getPackageInfo(app.getPackageName(),0);
                String value=feed.snapshot(pkg.getLongVersionCode(),pkg.lastUpdateTime);
                if(!value.isEmpty()){
                    if(!value.equals(state.getString(OFFER,null)))state.edit().putString(OFFER,value).apply();
                    return;
                }
            }catch(PackageManager.NameNotFoundException unavailable){}
        }
        if(state.contains(OFFER))state.edit().remove(OFFER).apply();
    }
    private static void start(Context app,BooleanSupplier running,Runnable done){
        Activity origin=screen;
        checking=true;
        publish();
        int token=generation;
        BooleanSupplier active=()->generation==token&&running.getAsBoolean();
        worker.execute(()->{
            UpdateFeed result=null;
            boolean success=false;
            try{result=discover(app,active);success=true;}
            catch(Exception unavailable){/* Keep any previously discovered offer. */}
            UpdateFeed feed=result;
            boolean reached=success;
            main.post(()->{
                checking=false;
                try{
                    if(active.getAsBoolean()&&!installing){
                        checkResult=reached?"current":"offline";
                        if(origin==screen&&screen instanceof GenieChat&&restoreIfIdle((GenieChat)screen))return;
                        if(reached){
                            remember(app,feed);
                            if(origin==screen&&screen instanceof GenieChat)autoInstall((GenieChat)screen,feed);
                            else if(screen!=null&&enabled(app)&&development(app))checkSoon();
                        }
                    }
                    publish();
                    if(token!=generation&&enabled(app))checkSoon();
                }finally{done.run();}
            });
        });
    }
    private static boolean quiet(Activity a){
        if(a!=screen||!available()||DeviceDev.active(((GenieChat)a).surface)||!((GenieChat)a).surface.updateSafe())return false;
        return keyboardClosed(a);
    }
    static boolean keyboardClosed(Activity a){
        WindowInsets i=a.getWindow().getDecorView().getRootWindowInsets();
        if(i==null)return false;
        return Build.VERSION.SDK_INT>=30?!i.isVisible(WindowInsets.Type.ime()):
            i.getSystemWindowInsetBottom()<=i.getStableInsetBottom();
    }

    // Page readiness, not a completed download or an installer result, is the receipt.
    static void publish(){
        publish(null);
    }
    private static void publish(String feedback){
        if(!(screen instanceof GenieChat))return;
        GenieChat chat=(GenieChat)screen;
        if(!chat.surface.releaseReady())return;
        try{
            PackageInfo pkg=chat.getPackageManager().getPackageInfo(chat.getPackageName(),0);
            int base=(int)pkg.getLongVersionCode();
            int current=Math.max(base,chat.surface.currentPage());
            SharedPreferences state=prefs(chat);
            boolean on=enabled(chat);
            if(!cacheLoaded){
                cacheLoaded=true;
                ready=on?UpdateFeed.cached(state.getString(OFFER,null),base,pkg.lastUpdateTime,ARM64):null;
                if(ready==null&&state.contains(OFFER))state.edit().remove(OFFER).apply();
            }
            if(ready!=null&&(!ready.newer(base,current)||!ReleaseControlClient.offered(chat,ready.version)))remember(chat,null);
            if(!state.contains(SEEN)){
                // Existing installations upgrading to the first release with notes.
                int previous=pkg.lastUpdateTime>pkg.firstInstallTime?0:base;
                state.edit().putInt(SEEN,previous).apply();
            }
            int notes=current>state.getInt(SEEN,0)?current:0;
            int offer=on&&ready!=null?ready.version:0;
            String phase=offer==0?"idle":installing?"installing":failed==offer?"error":
                prepared==offer||permissionNeeded==offer||held(chat,ready)?"ready":
                development(chat)&&!idle(chat)?"deferred":"available";
            String check=!on?"disabled":installing?"busy":checking?"checking":feedback!=null?feedback:
                "offline".equals(checkResult)?"offline":offer>0?"available":checkResult;
            chat.surface.releaseState(base,current,offer,phase,notes,check);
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
    // Manual retry remains available even after an installer cancellation,
    // a failed download or an OTA that failed to reach the healthy-page callback.
    private static boolean held(Context app,UpdateFeed feed){
        return (feed.name+":"+feed.sha).equals(prefs(app).getString(HOLD,null));
    }
    private static void hold(Context app,UpdateFeed feed){
        prefs(app).edit().putString(HOLD,feed.name+":"+feed.sha).apply();
    }
    private static boolean restoreIfIdle(GenieChat chat){
        if(!ReleaseControlClient.recover(chat,chat.surface.currentPage())||!idle(chat)||UiUpdates.version(chat)!=0)return false;
        remember(chat,null);
        chat.recreate();
        return true;
    }
    private static void autoInstall(GenieChat chat,UpdateFeed feed){
        deferred=false;
        if(feed!=null&&ready==null&&feed.version>chat.surface.currentPage()&&
                ReleaseControlClient.mayStage(chat,feed.version)&&idle(chat)){
            preload(chat.getApplicationContext(),feed);
            return;
        }
        if(!enabled(chat)||!development(chat)||ready==null||held(chat,ready))return;
        if(permissionNeeded==ready.version&&!chat.getPackageManager().canRequestPackageInstalls())return;
        if(!idle(chat)){
            deferred=true;
            wake(IDLE_RETRY);
            return;
        }
        begin(chat,ready,ready.version,true);
    }
    private static void begin(GenieChat chat,UpdateFeed request,int revision){
        begin(chat,request,revision,false);
    }
    private static void begin(GenieChat chat,UpdateFeed request,int revision,boolean automatic){
        if(installing||request==null||!enabled(chat)||!ReleaseControlClient.offered(chat,revision)||
                !request.matches(revision,UiUpdates.installed(chat),chat.surface.currentPage())||
                !chat.surface.releaseReady())return;
        if(automatic&&(!development(chat)||!idle(chat)))return;
        if(!quiet(chat)){failed=revision;publish();return;}
        Context app=chat.getApplicationContext();
        int token=generation;
        BooleanSupplier active=()->generation==token;
        installing=true;
        automaticTransfer=automatic;
        deferred=false;
        if(automatic)wake(IDLE_RETRY);
        failed=0;
        publish();
        worker.execute(()->{
            UiUpdates.Pending pending=new UiUpdates.Pending();
            boolean handed=false;
            try{
                // Automatic requests arrive directly from a fresh foreground
                // check. A manual tap might refer to a cached or superseded offer.
                UpdateFeed feed=automatic?request:discover(app,active);
                if(!request.sameApk(feed)||!ReleaseControlClient.offered(app,revision)){
                    main.post(()->finish(app,token,feed,Result.CHANGED,null));
                    return;
                }
                Result result=prepare(app,feed,active,pending);
                if(result==Result.APK&&(automatic||feed.direct)){
                    UpdateFeed latest=discover(app,active);
                    if(!feed.sameApk(latest)){
                        main.post(()->finish(app,token,latest,Result.CHANGED,null));
                        return;
                    }
                }else if(result==Result.APK||result==Result.PAGE)ReleaseControlClient.refresh(app,active);
                handed=main.post(()->{
                    try{finish(app,token,feed,result,pending);}
                    finally{pending.close();}
                });
            }catch(Exception unavailable){
                main.post(()->finish(app,token,request,Result.ERROR,null));
            }finally{if(!handed)pending.close();}
        });
    }

    // A staged release never reaches the visible offer or the activation path.
    // Reuse only on a later foreground, authorized install after a fresh policy check.
    private static void preload(Context app,UpdateFeed feed){
        File dir=UpdateProvider.directory(app);
        if(new File(dir,feed.name).isFile()||new File(dir,feed.name+".ui").isFile())return;
        int token=generation;
        automaticTransfer=installing=true;
        wake(IDLE_RETRY);
        worker.execute(()->{
            BooleanSupplier active=new BooleanSupplier(){
                private long next;
                private boolean allowed;
                public boolean getAsBoolean(){
                    if(generation!=token)return false;
                    // Avoid a system service round trip on every 32 KiB read.
                    long now=SystemClock.elapsedRealtime();
                    if(now>=next){
                        allowed=ReleaseControlClient.mayStage(app,feed.version);
                        next=now+1000;
                    }
                    return allowed;
                }
            };
            try(UiUpdates.Pending pending=new UiUpdates.Pending()){
                if(prepare(app,feed,active,pending)==Result.PAGE&&active.getAsBoolean())pending.park();
            }catch(Exception unavailable){/* No visible offer or installer for a staged release. */}
            finally{
                main.post(()->{
                    automaticTransfer=installing=false;
                    if(token!=generation&&enabled(app))checkSoon();
                });
            }
        });
    }

    // Worker only. Recheck even cached bytes before handing a read grant to Android.
    private static Result prepare(Context app,UpdateFeed feed,BooleanSupplier active,UiUpdates.Pending pending)throws Exception{
        int current=UiUpdates.installed(app);
        if(!active.getAsBoolean()||feed.version<=current)throw new IOException();
        int staged=UiUpdates.version(app);
        if(staged==feed.version&&!feed.direct)return Result.PAGE;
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
                return Result.APK;
            }catch(IOException invalid){if(!apk.delete())throw invalid;}
        }
        pending.cache(new File(dir,feed.name+".ui"));
        if(!feed.direct&&UiUpdates.stage(app,feed,current,active,pending))return Result.PAGE;
        if(automaticTransfer&&!pm.canRequestPackageInstalls()&&!ReleaseControlClient.mayStage(app,feed.version))return Result.PERMISSION;
        if(!active.getAsBoolean()||dir.getUsableSpace()<2L*feed.bytes)throw new IOException();
        File part=new File(dir,"download.apk");
        try{
            feed.download(part,active);
            if(!active.getAsBoolean())throw new InterruptedIOException();
            validate(pm,part,feed,current);
            if(!part.renameTo(apk))throw new IOException();
            return Result.APK;
        }finally{part.delete();}
    }

    private static void finish(Context app,int token,UpdateFeed feed,Result result,UiUpdates.Pending pending){
        boolean automatic=automaticTransfer;
        installing=automaticTransfer=false;
        if(token!=generation||!enabled(app)||automatic&&!development(app)){
            if(automatic&&screen!=null&&enabled(app)&&development(app))checkSoon();
            publish();return;
        }
        if(feed!=null&&!ReleaseControlClient.offered(app,feed.version)){
            remember(app,null);publish();return;
        }
        if(result!=Result.ERROR)checkResult="current";
        remember(app,feed);
        failed=result==Result.ERROR?feed.version:0;
        permissionNeeded=result==Result.PERMISSION?feed.version:0;
        if(result==Result.ERROR)hold(app,feed);
        prepared=result==Result.PAGE||result==Result.APK?feed.version:0;
        if(automatic&&prepared>0&&screen instanceof GenieChat&&!idle((GenieChat)screen)){
            deferred=true;wake(IDLE_RETRY);
        }
        publish();
        if(deferred||prepared==0||!(screen instanceof GenieChat)||!quiet(screen))return;
        GenieChat chat=(GenieChat)screen;
        if(!chat.surface.releaseReady()||!feed.matches(feed.version,UiUpdates.installed(chat),chat.surface.currentPage()))return;
        if(result==Result.PAGE){
            hold(app,feed);
            if(pending!=null&&!pending.activate(app,feed.version)){
                failed=feed.version;publish();return;
            }
            chat.recreate();
            return;
        }
        try{
            if(!chat.getPackageManager().canRequestPackageInstalls()){
                if(automatic){permissionNeeded=feed.version;publish();return;}
                // A successful recheck can return a different object for the
                // same bytes. Bind the permission round trip to the shown offer.
                chat.requestInstallAccess(ready,new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:"+chat.getPackageName())));
            }else{
                hold(app,feed);
                UpdateReturn.arm(chat,feed.version,true,true);
                chat.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            }
        }catch(RuntimeException unavailable){
            UpdateReturn.clear(chat);
            failed=feed.version;
            hold(app,feed);
            publish();
        }
    }
}
