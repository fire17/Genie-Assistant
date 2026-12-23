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

/** Discovery is shared. Only the local development opt-in allows automatic transfer and Android review. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private enum Result { CHANGED, PAGE, APK, PERMISSION, ERROR }
    private static boolean checking,installing;
    private static boolean automaticTransfer,deferred,preloading,wakeQueued;
    private static int prepared,failed,permissionNeeded;
    private static final String DEVELOPMENT="development", HOLD="developmentHold";
    private static final String SEEN="releaseSeen", OFFER="releaseOffer";
    private static long nextCheck,nextManual,nextWake;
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
    // Keep only the focused Genie content awake. Child views and call or video
    // windows retain their own independent requests when development ends.
    private static void developmentScreen(Activity activity,boolean focused){
        if(activity instanceof GenieChat){
            GenieSurface owner=((GenieChat)activity).surface;
            if(owner!=null)owner.panels.setKeepScreenOn(focused&&screen==activity&&development(activity));
        }
    }
    static void setDevelopment(GenieChat chat,boolean on){
        if(screen!=chat||!chat.surface.releaseReady())return;
        synchronized(AppUpdates.class){prefs(chat).edit().putBoolean(DEVELOPMENT,on).apply();}
        developmentScreen(chat,chat.hasWindowFocus());
        // Invalidate any in-flight lookup or manual retry from the previous mode.
        generation++;wakeQueued=false;
        if(!on){
            DevelopmentReview.cancel(chat);DeviceDevReturn.cancel(chat);
            if(ready!=null&&ready.early)remember(chat,null);
        }
        deferred=false;
        publish();
        checkSoon();
    }
    static void directChanged(Context app){
        DevelopmentReview.cancel(app);DeviceDevReturn.cancel(app);
        generation++;wakeQueued=false;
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
        if(!enabled){DevelopmentReview.cancel(app);DeviceDevReturn.cancel(app);}
        prefs(app).edit().putBoolean("automatic",enabled).remove(OFFER).apply();
        generation++;wakeQueued=false;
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
        return chat.surface.devLive==null&&!DeviceDev.active(chat.surface)&&staged>chat.surface.currentPage()&&enabled(chat)&&!pausedEditing&&audioIdle(chat)&&!GenieSurface.synthetic();
    }
    static void resume(Activity activity){
        UpdateReturn.resumed(activity);
        schedule(activity);
        if(screen!=activity)developmentScreen(screen,false);
        screen=activity;
        developmentScreen(activity,activity.hasWindowFocus());
        publish();
        if(development(activity)&&enabled(activity))checkSoon();
        else wake(1500);
    }
    static void pause(Activity activity){
        developmentScreen(activity,false);
        if(screen!=activity)return;
        pausedEditing=!((GenieChat)activity).surface.updateSafe()||!keyboardClosed(activity);
        UpdateReturn.focus(activity,false);
        screen=null;
        main.removeCallbacks(tick);
    }
    static void focus(Activity activity,boolean focused){
        developmentScreen(activity,focused);
        if(screen==activity)UpdateReturn.focus(activity,focused);
    }
    static void stopped(Activity activity){
        if(screen==null)UpdateReturn.stopped(activity);
    }
    static boolean audioIdle(Context context){
        AudioManager audio=context.getSystemService(AudioManager.class);
        return !Assistant.overlayActive()&&!ChatCallService.inCall()&&!GeniePhone.inCall()&&audio!=null&&audio.getMode()==AudioManager.MODE_NORMAL;
    }
    private static boolean foreground(){
        return screen!=null&&!screen.isFinishing()&&!screen.isDestroyed()&&screen.hasWindowFocus()&&!GenieSurface.synthetic();
    }
    private static boolean available(){
        // Only the developer's Live session may yield to an automatic
        // update. Real calls still own their audio until hangup.
        return foreground()&&audioIdle(screen)&&(!(screen instanceof GenieChat)||
            ((GenieChat)screen).surface.devLive==null||development(screen));
    }
    private static long interval(Context app){
        return development(app)?DEVELOPMENT_INTERVAL:MINUTE;
    }
    private static boolean idle(GenieChat chat){
        return DeviceDev.canUpdate(chat.surface)&&chat.surface.releaseReady()&&chat.surface.idleInbox()&&quiet(chat);
    }
    // Android reviews are allowed on any ready development screen. Recreating
    // an OTA page still waits for a safe inbox so a draft cannot be lost.
    private static boolean reviewReady(GenieChat chat){
        return available()&&chat==screen&&DeviceDev.canUpdate(chat.surface)&&chat.surface.releaseReady()&&chat.surface.reviewSafe();
    }
    private static void check(){
        if(!(screen instanceof GenieChat)||!enabled(screen))return;
        GenieChat chat=(GenieChat)screen;
        long now=SystemClock.elapsedRealtime();
        boolean dev=development(chat);
        // Poll only the local idle gate while an offer is waiting. Refresh the
        // signed channel on becoming idle, never transfer from a cached offer.
        // A call gates activation, not development discovery or cache-only work.
        boolean busy=dev?!foreground():!available();
        if(automaticTransfer&&!preloading&&!reviewReady(chat))generation++;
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
        if(development(chat)?!foreground():!available()){publish("busy");return;}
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
        UpdateFeed feed=UpdateFeed.latest(ARM64,active,DirectUpdates.key(app),enabled(app)&&development(app),version->{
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
    // Authenticated presence can request a normal channel check, never supply an artifact.
    static String wakeFromLink(Context app){
        if(!enabled(app)||!development(app)||GenieSurface.synthetic())return "disabled";
        long now=SystemClock.elapsedRealtime();
        if(now<nextWake)return checking||installing?"busy":"limited";
        if(installing&&!preloading)return "busy";
        nextWake=now+10000;
        // A check already on the wire may have read the previous manifest.
        // Keep at most one new request. Never promote the older result first.
        wakeQueued=true;
        drainWake(app);
        return "checking";
    }
    private static boolean drainWake(Context app){
        if(!wakeQueued||checking||installing)return false;
        wakeQueued=false;
        if(!enabled(app)||!development(app)||GenieSurface.synthetic())return false;
        nextCheck=SystemClock.elapsedRealtime()+interval(app);
        start(app,()->true,()->{});
        return true;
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
        if(feed!=null&&(feed.early&&!development(app)||!ReleaseControlClient.offered(app,feed.version)))feed=null;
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
                boolean transferred=false;
                try{
                    if(drainWake(app))return;
                    if(active.getAsBoolean()&&!installing){
                        checkResult=reached?"current":"offline";
                        if(origin==screen&&screen instanceof GenieChat&&restoreIfIdle((GenieChat)screen))return;
                        if(reached){
                            remember(app,feed);
                            if(origin==screen&&screen instanceof GenieChat)autoInstall((GenieChat)screen,feed);
                            else if(screen!=null&&enabled(app)&&development(app))checkSoon();
                            else if(screen==null&&ready!=null&&enabled(app)&&development(app)&&
                                    !held(app,ready)&&audioIdle(app)&&!GenieSurface.synthetic()&&
                                    !DevelopmentReview.waiting(ready)){
                                transfer(app,ready,true,running,done);
                                transferred=true;
                            }
                        }
                    }
                    publish();
                    if(token!=generation&&enabled(app))checkSoon();
                }finally{if(!transferred)done.run();}
            });
        });
    }
    private static boolean quiet(Activity a){
        if(a!=screen||!available()||!DeviceDev.canUpdate(((GenieChat)a).surface)||!((GenieChat)a).surface.updateSafe())return false;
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
            String phase=offer==0?"idle":preloading?"deferred":installing?"installing":failed==offer?"error":
                prepared==offer||permissionNeeded==offer||held(chat,ready)?"ready":
                development(chat)&&!idle(chat)?"deferred":"available";
            String check=!on?"disabled":installing?"busy":checking?"checking":feedback!=null?feedback:
                "offline".equals(checkResult)?"offline":offer>0?"available":checkResult;
            chat.surface.releaseState(base,current,offer,phase,notes,check,state.getInt(SEEN,0));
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
    static boolean acceptReview(Context app,UpdateFeed feed){
        if(feed==null||!feed.sameApk(ready)||held(app,feed)||!enabled(app)||!development(app)||
                !feed.newer(UiUpdates.installed(app),UiUpdates.version(app))||
                !ReleaseControlClient.offered(app,feed.version)||!audioIdle(app)||GenieSurface.synthetic()||
                !app.getPackageManager().canRequestPackageInstalls()||
                !new File(UpdateProvider.directory(app),feed.name).isFile())return false;
        hold(app,feed);
        return true;
    }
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
        if(feed!=null&&ready==null&&feed.version>chat.surface.currentPage()&&
                ReleaseControlClient.mayStage(chat,feed.version)&&idle(chat)){
            preload(chat.getApplicationContext(),feed,false);
            return;
        }
        if(!enabled(chat)||!development(chat)||ready==null||held(chat,ready))return;
        if(permissionNeeded==ready.version&&!chat.getPackageManager().canRequestPackageInstalls())return;
        if(!reviewReady(chat)||prepared==ready.version&&deferred&&!idle(chat)){
            deferred=true;
            // Only the current signed offer may warm the cache. Unlike a
            // transfer, this path cannot present a permission or install UI.
            if(foreground()&&chat.surface.releaseReady()&&DeviceDev.canUpdate(chat.surface)&&
                    (DeviceDev.active(chat.surface)||chat.surface.devLive!=null||!chat.surface.updateSafe()||!audioIdle(chat))&&
                    !DevelopmentReview.waiting(ready))preload(chat.getApplicationContext(),ready,true);
            wake(IDLE_RETRY);
            return;
        }
        begin(chat,ready,ready.version,true);
    }
    private static void begin(GenieChat chat,UpdateFeed request,int revision){
        begin(chat,request,revision,false);
    }
    private static void begin(GenieChat chat,UpdateFeed request,int revision,boolean automatic){
        if(installing||request==null||!enabled(chat)||request.early&&!development(chat)||!ReleaseControlClient.offered(chat,revision)||
                !request.matches(revision,UiUpdates.installed(chat),chat.surface.currentPage())||
                !chat.surface.releaseReady())return;
        if(automatic&&(!development(chat)||!reviewReady(chat)))return;
        if(!automatic&&!quiet(chat)){failed=revision;publish();return;}
        transfer(chat.getApplicationContext(),request,automatic,()->true,()->{});
    }
    // Keep the scheduler's job alive through verification. A cancelled job or
    // revoked preference invalidates the same checks as a foreground transfer.
    private static void transfer(Context app,UpdateFeed request,boolean automatic,BooleanSupplier running,Runnable done){
        int revision=request.version;
        int token=generation;
        BooleanSupplier active=()->generation==token&&running.getAsBoolean();
        installing=true;
        automaticTransfer=automatic;
        deferred=false;
        if(automatic)wake(IDLE_RETRY);
        failed=0;
        publish();
        worker.execute(()->{
            UiUpdates.Pending pending=new UiUpdates.Pending();
            UpdateFeed candidate=request;
            Result outcome=Result.ERROR;
            try{
                if(!automatic)candidate=discover(app,active);
                UpdateFeed feed=candidate;
                if(!request.sameApk(feed)||!ReleaseControlClient.offered(app,revision))outcome=Result.CHANGED;
                else{
                    Result verified=prepare(app,feed,active,pending);
                    if(verified==Result.APK&&(automatic||feed.direct||feed.early)){
                        candidate=discover(app,active);
                        if(!feed.sameApk(candidate))verified=Result.CHANGED;
                    }else if(verified==Result.APK||verified==Result.PAGE)ReleaseControlClient.refresh(app,active);
                    outcome=verified;
                }
            }catch(Exception unavailable){candidate=request;}
            UpdateFeed result=candidate;
            Result status=outcome;
            if(!main.post(()->{
                try{
                    if(active.getAsBoolean())finish(app,token,result,status,pending);
                    else{
                        installing=automaticTransfer=false;
                        if(enabled(app))checkSoon();
                        publish();
                    }
                }finally{pending.close();done.run();drainWake(app);}
            }))pending.close();
        });
    }

    // Neither a hidden stage nor a visible busy offer may activate here.
    // The real transfer rechecks the manifest, policy and every cached byte.
    private static void preload(Context app,UpdateFeed feed,boolean offered){
        File dir=UpdateProvider.directory(app);
        if(new File(dir,feed.name).isFile()||new File(dir,feed.name+".ui").isFile())return;
        int token=generation;
        preloading=automaticTransfer=installing=true;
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
                        allowed=offered?development(app)&&!held(app,feed)&&ReleaseControlClient.offered(app,feed.version):
                            ReleaseControlClient.mayStage(app,feed.version);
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
                    preloading=automaticTransfer=installing=false;
                    if(drainWake(app))return;
                    if(token!=generation&&enabled(app))checkSoon();
                    else if(offered)publish();
                });
            }
        });
    }

    // Worker only. Recheck even cached bytes before handing a read grant to Android.
    private static Result prepare(Context app,UpdateFeed feed,BooleanSupplier active,UiUpdates.Pending pending)throws Exception{
        int current=UiUpdates.installed(app);
        if(!active.getAsBoolean()||feed.version<=current)throw new IOException();
        int staged=UiUpdates.version(app);
        if(staged==feed.version&&!feed.early&&!feed.direct)return Result.PAGE;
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
        if(!feed.early&&!feed.direct&&UiUpdates.stage(app,feed,current,active,pending))return Result.PAGE;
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
        if(token!=generation||!enabled(app)||(automatic||feed!=null&&feed.early)&&!development(app)){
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
        if(result==Result.ERROR&&screen!=null)hold(app,feed);
        prepared=result==Result.PAGE||result==Result.APK?feed.version:0;
        if(automatic&&screen==null&&feed!=null&&ready!=null&&feed.sameApk(ready)&&
                audioIdle(app)&&!GenieSurface.synthetic()&&!held(app,feed)){
            if(result==Result.PAGE&&pending!=null){
                if(pending.activate(app,feed.version))hold(app,feed);
            }else if(result==Result.APK&&feed.newer(UiUpdates.installed(app),UiUpdates.version(app))){
                DevelopmentReview.offer(app,feed);
            }else if(result==Result.PERMISSION)DevelopmentReview.permission(app,feed);
            return;
        }
        boolean review=automatic&&result==Result.APK;
        if(automatic&&prepared>0&&screen instanceof GenieChat&&
                !(review?reviewReady((GenieChat)screen):idle((GenieChat)screen))){
            deferred=true;wake(IDLE_RETRY);
        }
        publish();
        if(deferred||prepared==0||!(screen instanceof GenieChat)||!review&&!quiet(screen))return;
        GenieChat chat=(GenieChat)screen;
        if(!chat.surface.releaseReady()||!feed.matches(feed.version,UiUpdates.installed(chat),chat.surface.currentPage()))return;
        if(result==Result.PAGE){
            hold(app,feed);
            if(pending!=null&&!pending.activate(app,feed.version)){
                failed=feed.version;publish();return;
            }
            DeviceDev.handoff(chat.surface,feed.version,true);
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
                DevelopmentReview.cancel(chat);
                DeviceDev.handoff(chat.surface,feed.version,false);
                if(automatic)UpdateReturn.armDevelopment(chat,feed.version,true);
                else UpdateReturn.arm(chat,feed.version,true,true);
                chat.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            }
        }catch(RuntimeException unavailable){
            DeviceDevReturn.cancel(chat);
            UpdateReturn.clear(chat);
            failed=feed.version;
            hold(app,feed);
            publish();
        }
    }
}
