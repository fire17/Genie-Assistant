package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.text.TextUtils;
import android.view.*;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.content.*;
import android.content.pm.*;
import android.net.*;
import android.os.*;
import android.provider.Settings;
import android.widget.Toast;
import java.io.*;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Foreground and scheduled checks share one worker. Installation is never exposed to web content. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private static View prompt;
    private static boolean busy;
    private static long nextCheck;
    private static UpdateFeed afterSettings,submitted;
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
        afterSettings=submitted=null;
        main.removeCallbacks(tick);
        hide();
        schedule(app);
        if(enabled)retryManual();
    }
    static void retryManual(){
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
        schedule(activity);
        screen=activity;
        main.removeCallbacks(tick);
        if(enabled(activity))main.postDelayed(tick,1500);
    }
    static void pause(Activity activity){
        if(screen!=activity)return;
        pausedEditing=!((GenieChat)activity).surface.updateSafe()||!keyboardClosed(activity);
        screen=null;
        main.removeCallbacks(tick);
        hide();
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
        if(!available()||busy||prompt!=null||UpdateInstaller.pending(screen))return;
        if(afterSettings!=null){
            UpdateFeed requested=afterSettings;
            afterSettings=null;
            if(screen.getPackageManager().canRequestPackageInstalls())start(requested,false);
            else later(screen,requested,10*MINUTE);
            return;
        }
        // A pending callback can arrive after connectivity was lost. Recheck the same cached
        // APK locally before offering the manual installer, without granting metered consent.
        if(submitted!=null){
            if(!quiet(screen))return;
            UpdateFeed requested=submitted;
            submitted=null;
            if(new File(UpdateProvider.directory(screen),requested.name).isFile()){
                start(requested,false);
                return;
            }
        }
        if(now<nextCheck)return;
        nextCheck=now+MINUTE;
        start(null,false);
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
    // A manual retry uses exactly the offering the user saw, even if a newer release is published.
    private static UpdateFeed prepare(Context app,UpdateFeed requested,boolean meteredApproved,BooleanSupplier active)throws Exception{
        PackageManager pm=app.getPackageManager();
        if(!UpdateFeed.PACKAGE.equals(app.getPackageName()))return null;
        PackageInfo installed=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
        if(!UpdateFeed.SIGNER.equals(signer(installed)))return null;
        long current=installed.getLongVersionCode();
        File dir=UpdateProvider.directory(app);
        ConnectivityManager network=app.getSystemService(ConnectivityManager.class);
        UpdateFeed feed=requested;
        if(feed==null){
            if(network.getActiveNetwork()==null)return null;
            feed=UpdateFeed.latest(Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a"),active);
        }
        if(!active.getAsBoolean())return null;
        if(!feed.newer(current,UiUpdates.version(app))){clear(dir,null);return null;}
        if(requested==null&&deferred(app,feed))return null;
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File apk=new File(dir,feed.name);
        clear(dir,feed.name);
        if(apk.isFile()){
            try{
                feed.verify(apk);
                validate(pm,apk,feed,current);
                return feed;
            }catch(IOException invalid){if(!apk.delete())throw invalid;}
        }
        if(!UpdateFeed.downloadAllowed(network.isActiveNetworkMetered(),meteredApproved))return feed;
        if(!active.getAsBoolean())return null;
        // A foreground transfer may outlive the Wi-Fi connection that authorized it.
        BooleanSupplier transfer=meteredApproved?active:new BooleanSupplier(){
            private long nextNetworkCheck;
            public boolean getAsBoolean(){
                if(!active.getAsBoolean())return false;
                long now=SystemClock.elapsedRealtime();
                if(now<nextNetworkCheck)return true;
                if(network.isActiveNetworkMetered())return false;
                nextNetworkCheck=now+500;
                return true;
            }
        };
        File part=new File(dir,"download.apk");
        try{
            if(UiUpdates.stage(app,feed,current,transfer)||!active.getAsBoolean())return null;
            if(!UpdateFeed.downloadAllowed(network.isActiveNetworkMetered(),meteredApproved))return feed;
            if(dir.getUsableSpace()<2L*feed.bytes)throw new IOException();
            feed.download(part,transfer);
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
        if(!enabled(app)||busy||prompt!=null||screen!=null||UpdateInstaller.pending(app)
            ||!audioIdle(app)||GenieSurface.synthetic())return false;
        // The next scheduled refresh may supersede an older manual install option.
        submitted=null;
        start(app,null,false,running,done);
        return true;
    }
    private static void start(UpdateFeed requested,boolean meteredApproved){
        start(screen.getApplicationContext(),requested,meteredApproved,()->true,()->{});
    }
    private static boolean installSafe(Context app){
        if(screen!=null)return quiet(screen);
        return !pausedEditing&&audioIdle(app)&&!GenieSurface.synthetic();
    }
    private static void start(Context app,UpdateFeed requested,boolean meteredApproved,BooleanSupplier running,Runnable done){
        busy=true;
        int version=generation;
        BooleanSupplier active=()->generation==version&&running.getAsBoolean();
        Runnable finish=()->{busy=false;done.run();};
        worker.execute(()->{
            try{
                UpdateFeed feed=prepare(app,requested,meteredApproved,active);
                main.post(()->{
                    if(feed==null||!active.getAsBoolean()||!installSafe(app)){finish.run();return;}
                    File apk=new File(UpdateProvider.directory(app),feed.name);
                    if(!apk.isFile()||apk.length()!=feed.bytes||!UpdateInstaller.canAttempt(app,feed,true)){
                        if(available())offer(feed);
                        finish.run();return;
                    }
                    worker.execute(()->{
                        int staged;
                        try{staged=UpdateInstaller.write(app,feed,active);}
                        catch(Exception failed){staged=-1;}
                        int id=staged;
                        main.post(()->{
                            // A call, editor, or opt-out may have arrived during the copy.
                            if(!active.getAsBoolean()||!UpdateInstaller.canAttempt(app,feed,installSafe(app))){
                                if(id>=0)UpdateInstaller.abandon(app,id);
                            }else if(UpdateInstaller.submit(app,feed,id))submitted=feed;
                            else if(available())offer(feed);
                            finish.run();
                        });
                    });
                });
            }catch(Exception failure){
                main.post(()->{
                    if(active.getAsBoolean()&&requested!=null&&available())
                        Toast.makeText(screen,"Update unavailable. Try again later.",Toast.LENGTH_LONG).show();
                    finish.run();
                });
            }
        });
    }
    private static void hide(){
        if(prompt!=null&&prompt.getParent() instanceof ViewGroup)((ViewGroup)prompt.getParent()).removeView(prompt);
        prompt=null;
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
    private static TextView label(Activity a,String text,int color,int padding){
        TextView t=new TextView(a);
        t.setText(text);
        t.setTextColor(color);
        t.setTextSize(14);
        t.setSingleLine();
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setGravity(Gravity.CENTER);
        t.setPadding(padding,0,padding,0);
        return t;
    }
    private static void offer(UpdateFeed feed){
        Activity activity=screen;
        if(!quiet(activity))return;
        File apk=new File(UpdateProvider.directory(activity),feed.name);
        boolean ready=apk.isFile()&&apk.length()==feed.bytes;
        boolean allowed=activity.getPackageManager().canRequestPackageInstalls();
        String lang=activity.getResources().getConfiguration().getLocales().get(0).getLanguage();
        boolean he="he".equals(lang)||"iw".equals(lang);
        int unit=Math.round(activity.getResources().getDisplayMetrics().density*4);
        int height=12*unit;
        LinearLayout bar=new LinearLayout(activity);
        bar.setLayoutDirection(he?View.LAYOUT_DIRECTION_RTL:View.LAYOUT_DIRECTION_LTR);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setClickable(true); // A tap on the label must not trigger a covered control.
        bar.setFocusable(false);
        bar.setPaddingRelative(3*unit,0,unit,0);
        GradientDrawable bg=new GradientDrawable();
        bg.setColor(0xff202943);
        bg.setStroke(1,0xff50678a);
        bg.setCornerRadius(unit*5);
        bar.setBackground(bg);
        bar.setElevation(2*unit);
        String title=(he?"עדכון ":"Genie update ")+feed.version;
        if(!ready)title+=" · "+((feed.bytes+999999)/1000000)+" MB";
        TextView name=label(activity,title,0xfff3f5ff,0);
        name.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        bar.addView(name,new LinearLayout.LayoutParams(0,height,1));
        String action=!ready?(he?"הורדה":"Download"):!allowed?(he?"הגדרות":"Settings"):(he?"התקנה":"Install");
        TextView button=label(activity,action,0xff80ebda,2*unit);
        button.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        button.setFilterTouchesWhenObscured(true);
        bar.addView(button,ViewGroup.LayoutParams.WRAP_CONTENT,height);
        TextView close=label(activity,"×",0xffcbd4e9,0);
        close.setTextSize(22);
        close.setContentDescription(he?"להזכיר בעוד שעה":"Remind me in an hour");
        bar.addView(close,height,height);
        close.setOnClickListener(v->{later(activity,feed,60*MINUTE);hide();});
        button.setOnClickListener(v->{
            if(!quiet(activity)){hide();return;}
            hide();
            try{
                if(!ready){
                    Toast.makeText(activity,he?"מוריד עדכון…":"Downloading Genie Chat…",Toast.LENGTH_SHORT).show();
                    start(feed,true);
                }else if(!allowed){
                    afterSettings=feed;
                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:"+activity.getPackageName())));
                }else{
                    later(activity,feed,10*MINUTE);
                    activity.startActivity(new Intent(Intent.ACTION_INSTALL_PACKAGE,UpdateProvider.uri(feed.name))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                }
            }catch(RuntimeException unavailable){
                afterSettings=null;
                later(activity,feed,10*MINUTE);
                Toast.makeText(activity,he?"לא ניתן לפתוח את ההתקנה":"Android could not open the installer.",Toast.LENGTH_LONG).show();
            }
        });
        WindowInsets in=activity.getWindow().getDecorView().getRootWindowInsets();
        FrameLayout.LayoutParams layout=new FrameLayout.LayoutParams(-1,height,Gravity.TOP);
        layout.setMargins(in.getStableInsetLeft()+3*unit,in.getStableInsetTop()+2*unit,in.getStableInsetRight()+3*unit,0);
        prompt=bar;
        activity.addContentView(bar,layout);
        bar.setAlpha(0f);
        bar.animate().alpha(1f).setDuration(160).start();
        bar.postDelayed(new Runnable(){
            public void run(){
                if(prompt!=bar)return;
                if(!quiet(activity))hide();
                else bar.postDelayed(this,200);
            }
        },200);
        bar.postDelayed(()->{if(prompt==bar){later(activity,feed,15*MINUTE);hide();}},6500);
    }
}
