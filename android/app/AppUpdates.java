package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.drawable.GradientDrawable;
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

/** Only the resumed chat launcher schedules checks. No WebView or deep link can request installation. */
final class AppUpdates {
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    private static final Runnable tick=AppUpdates::check;
    private static Activity screen;
    private static View prompt;
    private static boolean busy;
    private static long nextCheck;
    private static UpdateFeed afterSettings;
    private static final long MINUTE=60_000;

    static void resume(Activity activity){
        screen=activity;
        main.removeCallbacks(tick);
        main.postDelayed(tick,1500);
    }
    static void pause(Activity activity){
        if(screen!=activity)return;
        screen=null;
        main.removeCallbacks(tick);
        hide();
    }
    private static boolean available(){
        return screen!=null&&!screen.isFinishing()&&!screen.isDestroyed()&&screen.hasWindowFocus()&&
            !Assistant.overlayActive()&&!ChatCallService.inCall()&&!GenieSurface.synthetic();
    }
    private static void check(){
        if(screen==null)return;
        long now=SystemClock.elapsedRealtime();
        main.postDelayed(tick,nextCheck>now?nextCheck-now:MINUTE);
        if(!available()||busy||prompt!=null)return;
        if(afterSettings!=null){
            UpdateFeed requested=afterSettings;
            afterSettings=null;
            if(screen.getPackageManager().canRequestPackageInstalls())start(requested);
            else later(screen,requested,10*MINUTE);
            return;
        }
        if(now<nextCheck)return;
        nextCheck=now+MINUTE;
        start(null);
    }
    private static String signer(PackageInfo info){
        if(info==null||info.signingInfo==null)return "";
        Signature[] keys=info.signingInfo.getApkContentsSigners();
        return keys!=null&&keys.length==1?UpdateFeed.hex(UpdateFeed.digest().digest(keys[0].toByteArray())):"";
    }
    private static SharedPreferences prefs(Context context){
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
    private static UpdateFeed prepare(Context app,UpdateFeed requested)throws Exception{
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
            feed=UpdateFeed.latest(Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a"));
        }
        if(feed.version<=current){clear(dir,null);return null;}
        if(requested==null&&deferred(app,feed))return null;
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File apk=new File(dir,feed.name);
        clear(dir,feed.name);
        if(apk.isFile()){
            try{
                feed.verify(apk);
                validate(pm,apk,feed,current);
                return feed;
            }catch(IOException invalid){apk.delete();}
        }
        if(!UpdateFeed.downloadAllowed(network.isActiveNetworkMetered(),requested!=null))return feed;
        File part=new File(dir,"download.apk");
        try{
            if(dir.getUsableSpace()<2L*feed.bytes)throw new IOException();
            feed.download(part);
            validate(pm,part,feed,current);
            if(!part.renameTo(apk))throw new IOException();
            return feed;
        }catch(Exception failed){
            later(app,feed,5*MINUTE);
            throw failed;
        }finally{part.delete();}
    }
    private static void start(UpdateFeed requested){
        busy=true;
        Context app=screen.getApplicationContext();
        worker.execute(()->{
            try{
                UpdateFeed feed=prepare(app,requested);
                main.post(()->{
                    busy=false;
                    if(feed!=null&&available())offer(feed);
                });
            }catch(Exception failure){
                main.post(()->{
                    busy=false;
                    if(requested!=null&&available())Toast.makeText(screen,"Update unavailable. Try again later.",Toast.LENGTH_LONG).show();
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
                    start(feed);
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
