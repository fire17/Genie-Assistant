package io.akeyo.genie.qa;

import android.app.*;
import android.app.usage.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.provider.Settings;
import android.service.voice.VoiceInteractionService;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;

/** OS-bound lifetime. No overlay process, recording service, or access to screen contents. */
public final class Assistant extends VoiceInteractionService {
    private static final String PREFS="magic.line";
    private static Assistant active;
    private static boolean appVisible,sessionVisible;
    static void session(boolean visible){
        sessionVisible=visible;
        GenieSurface.chatCovered(visible);
        if(active==null)return;
        if(active.line!=null){
            active.line.animate().cancel();
            if(visible)active.line.animate().alpha(0f).setDuration(90).start();
            else active.line.setAlpha(1f);
        }
        active.wake();
    }
    static boolean crossfade(DirectWindow owner,View front){
        Assistant a=active;
        if(a==null||owner!=a.direct||a.line==null||appVisible||!a.unlocked()||!a.line.isAttachedToWindow())return false;
        a.line.animate().cancel();
        a.line.animate().alpha(1f).setDuration(86).start();
        front.animate().alpha(0f).setDuration(86).withEndAction(owner::removeNow).start();
        return true;
    }
    static boolean reveal(DirectWindow owner){
        Assistant a=active;
        if(a==null||owner!=a.direct||a.line==null||appVisible||!a.unlocked())return false;
        a.line.animate().cancel();
        a.line.setAlpha(1f);
        return a.line.isAttachedToWindow();
    }
    private DirectWindow direct;
    // Touch down starts local capture. Only a confirmed tap may hand the
    // bounded buffer to a session, including through the system callback.
    private Realtime tentative;
    private boolean confirmed;
    private final Runnable expire=this::discardPress;
    private void discardPress(){
        main.removeCallbacks(expire);
        if(tentative!=null)tentative.stop();
        tentative=null;confirmed=false;
    }
    private void press(){
        discardPress();
        if(!unlocked()||direct!=null||sessionVisible||appVisible||
            checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED||
            !getSharedPreferences("phone.link",0).contains("box")||!NativeLine.supported)return;
        tentative=new Realtime(window,getSharedPreferences(PREFS,0).getFloat("gain",1f),(k,v)->{});
        tentative.prime();
        main.postDelayed(expire,4000);
    }
    static Realtime takePress(){
        Assistant a=active;
        if(a==null||!a.confirmed||!a.unlocked())return null;
        Realtime mic=a.tentative;
        a.tentative=null;a.discardPress();
        return mic;
    }
    static void closeDirect(){
        if(active!=null&&active.direct!=null)active.direct.removeNow();
    }
    static boolean directTap(Context context){
        return context.getSharedPreferences(PREFS,0).getBoolean("directTap",false);
    }
    static void invoke(boolean useDirect){
        Assistant a=active;
        if(a==null||!a.unlocked()||a.direct!=null||sessionVisible)return;
        if(!useDirect){a.showSession(new Bundle(),0);return;}
        if(!openOverlay(true))a.systemWindow();
    }
    static boolean canOverlay(){
        return active!=null&&active.listening&&Settings.canDrawOverlays(active);
    }
    private void systemWindow(){
        Bundle args=new Bundle();
        args.putBoolean("systemWindow",true);
        showSession(args,0);
    }
    static void assistantCallback(){
        Assistant a=active;
        if(a!=null&&!openOverlay(false))a.systemWindow();
    }
    // The invocation route changes who starts the call, never the viewport.
    private static boolean openOverlay(boolean fromTap){
        Assistant a=active;
        if(a==null||!a.unlocked()||a.direct!=null||sessionVisible)return true;
        if(!canOverlay())return false;
        if(a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
            Microphone.ask(a,fromTap);
            return true;
        }
        try{
            a.direct=new DirectWindow(a.window,a.wm,fromTap,()->{a.direct=null;session(false);});
            a.direct.open();
            return true;
        }catch(RuntimeException failure){
            if(a.direct!=null)a.direct.removeNow();
            android.util.Log.w("Genie","Shared overlay unavailable, using system voice window");
            return false;
        }
    }
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Runnable poll=this::refresh;
    private WindowManager wm;
    private Context window;
    private MagicLine line;
    private HandlerThread worker;
    private Handler background;
    private int generation;
    private boolean listening;
    private String launcher="";
    private long cursor,lookup;
    private boolean atHome;
    private final BroadcastReceiver screen=new BroadcastReceiver(){
        @Override public void onReceive(Context c,Intent i){
            if(Intent.ACTION_USER_PRESENT.equals(i.getAction()))CallRecCapture.restore(Assistant.this);
            if(Intent.ACTION_CLOSE_SYSTEM_DIALOGS.equals(i.getAction())){
                // Home is consumed by Android before overlay views get key events.
                // The assistant, Recents and notification shade use other reasons.
                if("homekey".equals(i.getStringExtra("reason"))){
                    if(direct!=null)direct.home();
                    else {discardPress();GenieSurface.activityHome();wake();}
                }
                return;
            }
            if(!unlocked()){discardPress();closeDirect();}
            wake();
        }
    };
    static String mode(Context c){return c.getSharedPreferences(PREFS,0).getString("mode","home");}
    static void choose(Context c,String value){
        if(!"off".equals(value)&&!"home".equals(value)&&!"all".equals(value))return;
        c.getSharedPreferences(PREFS,0).edit().putString("mode",value).apply();
        if(active!=null)active.wake();
    }
    static void chatAnchor(float y){
        if(active!=null&&active.direct!=null)active.direct.chatAnchor(y);
    }
    static boolean overlayActive(){return sessionVisible||active!=null&&active.direct!=null;}
    static void foreground(boolean visible,boolean chat){
        appVisible=visible;
        if(visible&&!chat)closeDirect();
        if(active!=null)active.wake();
    }
    static boolean usage(Context c){
        AppOpsManager ops=c.getSystemService(AppOpsManager.class);
        return ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,android.os.Process.myUid(),
            c.getPackageName())==AppOpsManager.MODE_ALLOWED;
    }
    @Override public void onReady(){
        super.onReady();
        if(active==this)return;
        active=this;
        window=this;
        if(Build.VERSION.SDK_INT>=30){
            Display display=getSystemService(android.hardware.display.DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
            if(display!=null)window=createDisplayContext(display)
                .createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,null);
        }
        wm=window.getSystemService(WindowManager.class);
        worker=new HandlerThread("GenieHome",android.os.Process.THREAD_PRIORITY_BACKGROUND);
        worker.start();background=new Handler(worker.getLooper());
        IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_CLOSE_SYSTEM_DIALOGS);
        filter.addAction(Intent.ACTION_SCREEN_OFF);filter.addAction(Intent.ACTION_USER_PRESENT);
        if(Build.VERSION.SDK_INT>=33)registerReceiver(screen,filter,Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen,filter);
        listening=true;wake();
        CallRecCapture.restore(this);
    }
    private void wake(){
        generation++;
        main.removeCallbacks(poll);
        if(background!=null)background.removeCallbacksAndMessages(null);
        refresh();
    }
    private boolean unlocked(){
        return getSystemService(PowerManager.class).isInteractive()
             &&!getSystemService(KeyguardManager.class).isKeyguardLocked();
    }
    private void refresh(){
        if(active!=this||!listening||appVisible||!unlocked()||"off".equals(mode(this))){
            visible(false);return;
        }
        if(!Settings.canDrawOverlays(this)){
            visible(false);main.postDelayed(poll,4000);return;
        }
        if("all".equals(mode(this))){
            visible(true);main.postDelayed(poll,2500);return;
        }
        if(!usage(this)){
            visible(false);main.postDelayed(poll,4000);return;
        }
        int stamp=++generation;
        background.post(()->{
            boolean show=false;
            try{show=isLauncherVisible();}catch(RuntimeException ignored){atHome=false;}
            final boolean home=show;
            main.post(()->{
                if(stamp!=generation||active!=this)return;
                visible(home&&!appVisible&&unlocked());
                // The launcher can change without a Home key broadcast (swipe or Back).
                main.postDelayed(poll,direct!=null?300:home?80:120);
            });
        });
    }
    // Only retain a boolean and the system's resolved launcher. No app history is saved or relayed.
    private boolean isLauncherVisible(){
        long now=System.currentTimeMillis();
        if(launcher.isEmpty()||now-lookup>30000||now<lookup){
            Intent home=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
            ComponentName found=home.resolveActivity(getPackageManager());
            String next=found==null?"":found.getPackageName();
            if(!next.equals(launcher)){cursor=0;atHome=false;}
            lookup=now;launcher=next;
        }
        if(launcher.isEmpty()||"android".equals(launcher))return false;
        long since=(cursor<=0||cursor>now)?now-60000:Math.max(now-60000,cursor-1500);
        UsageEvents events=getSystemService(UsageStatsManager.class).queryEvents(since,now+1);
        if(events==null)return false;
        UsageEvents.Event event=new UsageEvents.Event();
        while(events.hasNextEvent()){
            events.getNextEvent(event);
            if(event.getEventType()==UsageEvents.Event.ACTIVITY_RESUMED)
                atHome=launcher.equals(event.getPackageName());
            else if(event.getEventType()==UsageEvents.Event.ACTIVITY_PAUSED&&launcher.equals(event.getPackageName()))
                atHome=false;
        }
        cursor=now;
        return atHome;
    }
    private void visible(boolean show){
        if(!show){
            discardPress();
            if(line!=null){
                try{wm.removeViewImmediate(line);}catch(IllegalArgumentException ignored){}
                line=null;
            }
            return;
        }
        // Leave an eligible resting window mounted underneath the call. Never
        // insert it above an active WebView where it could intercept a tap.
        if(line!=null||direct!=null||sessionVisible)return;
        MagicLine view=new MagicLine(window);
        WindowManager.LayoutParams lp=new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,2*view.dp(11),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE|WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT);
        DeviceViewport.edge(lp);
        if(Build.VERSION.SDK_INT<30)lp.flags|=WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        lp.gravity=Gravity.TOP|Gravity.START;
        lp.setTitle("Genie magic line");
        lp.alpha=.95f;
        try{
            view.place(lp);wm.addView(view,lp);line=view;
        }catch(RuntimeException e){android.util.Log.w("Genie","Overlay unavailable");}
    }
    private void release(){
        listening=false;if(direct!=null)direct.removeNow();generation++;main.removeCallbacks(poll);visible(false);
        if(active==this)active=null;
        if(worker!=null){worker.quitSafely();worker=null;unregisterReceiver(screen);}
        background=null;
    }
    @Override public void onShutdown(){release();super.onShutdown();}
    @Override public void onDestroy(){release();super.onDestroy();}

    private final class MagicLine extends View {
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        final int[] colors={0xff57f7ed,0xff91f8ff,0xffbac5ff,0xffefb9ff,0xffffdbc9};
        final int slop;
        float ratio,startY,startX,pressRatio;
        boolean moved;
        int height;
        MagicLine(Context c){
            super(c);setClickable(true);setContentDescription("Talk to Genie");
            slop=ViewConfiguration.get(c).getScaledTouchSlop();
            ratio=c.getSharedPreferences(PREFS,0).getFloat("height",.83f);
        }
        int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
        void place(WindowManager.LayoutParams params){
            DeviceViewport.DisplayFrame frame=new DeviceViewport.DisplayFrame(wm);
            height=frame.usable();
            params.y=frame.anchor(ratio)-params.height/2;
        }
        void update(){
            if(!isAttachedToWindow())return;
            WindowManager.LayoutParams p=(WindowManager.LayoutParams)getLayoutParams();
            place(p);wm.updateViewLayout(this,p);
        }
        @Override protected void onConfigurationChanged(android.content.res.Configuration c){
            super.onConfigurationChanged(c);post(this::update);
        }
        @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
            paint.setShader(new LinearGradient(0,0,w,0,colors,null,Shader.TileMode.CLAMP));
        }
        @Override protected void onDraw(Canvas canvas){
            float center=getHeight()*.5f;
            float unit=getResources().getDisplayMetrics().density;
            paint.setStyle(Paint.Style.STROKE);
            for(int i=10;i>0;i--){
                paint.setAlpha(4+(10-i)*2);paint.setStrokeWidth(i*1.94f*unit);
                canvas.drawLine(0,center,getWidth(),center,paint);
            }
            paint.setAlpha(255);paint.setStrokeWidth(unit*1.9f);
            canvas.drawLine(0,center,getWidth(),center,paint);
        }
        @Override public boolean onTouchEvent(MotionEvent e){
            float dy=e.getRawY()-startY;
            switch(e.getActionMasked()){
                case MotionEvent.ACTION_DOWN:
                    press();setPressed(true);startY=e.getRawY();startX=e.getRawX();pressRatio=ratio; moved=false;break;
                case MotionEvent.ACTION_MOVE:
                    if(Math.hypot(e.getRawX()-startX,dy)>slop)moved=true;
                    if(moved){
                        discardPress();setPressed(false);ratio=Math.max(.09f,Math.min(.94f,pressRatio+dy/height));update();
                    }break;
                case MotionEvent.ACTION_UP:
                    setPressed(false);
                    if(moved)getSharedPreferences(PREFS,0).edit().putFloat("height",ratio).apply();
                    else if(Math.hypot(e.getRawX()-startX,dy)<=slop){
                        confirmed=tentative!=null;
                        performClick();
                    }else discardPress();
                    break;
                case MotionEvent.ACTION_POINTER_DOWN:moved=true;discardPress();break;
                case MotionEvent.ACTION_CANCEL:discardPress();setPressed(false);ratio=pressRatio;update();break;
            }
            return true;
        }
        @Override public boolean performClick(){
            super.performClick();
            if(active==Assistant.this)invoke(directTap(getContext()));
            return true;
        }
        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
            super.onInitializeAccessibilityNodeInfo(info);info.setClassName("android.widget.Button");
        }
    }
}
