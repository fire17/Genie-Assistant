package io.akeyo.genie.qa;

/** Single launcher. No incoming intent can choose a recipient or start audio. */
public final class GenieChat extends Genie {
    volatile boolean restoring;
    DevLiveReturn outgoingLive;
    // OTA handoffs stay entirely in process and only survive this recreation.
    @Override public Object onRetainNonConfigurationInstance(){
        DevLiveReturn out=outgoingLive;outgoingLive=null;
        return out!=null&&out.page?out:null;
    }
    // Android may recreate the Activity and its WebView in the same process.
    // Preserve only the onboarding page, never a pending action or form data.
    private static final String SETUP_PAGE="genie.welcome.page";
    private final java.util.concurrent.atomic.AtomicInteger pendingSetup=new java.util.concurrent.atomic.AtomicInteger();
    private volatile int setupPage;
    private static int validSetupPage(int page){return page==1||page==2?page:0;}
    void rememberSetupPage(int page){setupPage=validSetupPage(page);}
    int takeSetupPage(){return pendingSetup.getAndSet(0);}
    private final java.util.concurrent.atomic.AtomicBoolean linkSettings=new java.util.concurrent.atomic.AtomicBoolean();
    private final java.util.concurrent.atomic.AtomicBoolean chatLaunch=new java.util.concurrent.atomic.AtomicBoolean();
    private void route(android.content.Intent intent){
        // The browser fallback only brings the existing screen forward. Ignore
        // the URI and all extras, including any purported notification ticket.
        if(android.content.Intent.ACTION_VIEW.equals(intent.getAction()))return;
        surface.sourceAlerts.accept(intent);
        ChatNotifications.accept(intent);
        boolean link="io.akeyo.genie.qa.LINK_SETTINGS".equals(intent.getAction());
        linkSettings.set(link);
        chatLaunch.set(!link&&android.content.Intent.ACTION_MAIN.equals(intent.getAction()));
        surface.dispatch("chatRoute","");
    }
    boolean takeLinkSettings(){return linkSettings.getAndSet(false);}
    boolean takeChatLaunch(){return chatLaunch.getAndSet(false);}
    // Observe actual activity dispatch, including controls painted by the
    // native panel. A script-generated click never refreshes this timestamp.
    private long released;
    private boolean obscured;
    @Override public void onConfigurationChanged(android.content.res.Configuration config){
        // Keep the page, live media, input connection and pending chooser in
        // this Activity. A prior tap cannot authorize a newly placed control.
        released=0;obscured=true;
        super.onConfigurationChanged(config);
        if(surface!=null)surface.web.requestApplyInsets();
    }
    @Override public boolean dispatchTouchEvent(android.view.MotionEvent e){
        int action=e.getActionMasked();
        if(action==android.view.MotionEvent.ACTION_DOWN){obscured=false;released=0;}
        obscured|=(e.getFlags()&(android.view.MotionEvent.FLAG_WINDOW_IS_OBSCURED|
            android.view.MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED))!=0;
        if(action==android.view.MotionEvent.ACTION_UP&&!obscured){
            released=android.os.SystemClock.uptimeMillis();
            if(e.getDeviceId()>0)MacInbox.interacted(this);
        }
        return super.dispatchTouchEvent(e);
    }
    @Override public boolean dispatchKeyEvent(android.view.KeyEvent e){
        int key=e.getKeyCode();
        if(e.getAction()==android.view.KeyEvent.ACTION_UP&&!e.isCanceled()&&
           (key==android.view.KeyEvent.KEYCODE_ENTER||key==android.view.KeyEvent.KEYCODE_DPAD_CENTER||
            key==android.view.KeyEvent.KEYCODE_SPACE)){
            released=android.os.SystemClock.uptimeMillis();
            if(e.getDeviceId()>0)MacInbox.interacted(this);
        }
        return super.dispatchKeyEvent(e);
    }
    boolean consumeSmsGesture(){
        long at=released;released=0;
        return at>0&&hasWindowFocus()&&android.os.SystemClock.uptimeMillis()-at<1300;
    }
    // Permission is optional. Never resume a permission handoff across a new
    // Activity, a denial, an unrelated return or a long absence.
    private static final int INSTALL_ACCESS=588;
    private UpdateFeed accessRequest;
    private long requestedAt;
    private boolean returned;
    void requestInstallAccess(UpdateFeed feed,android.content.Intent intent){
        returned=false;
        accessRequest=feed;
        requestedAt=android.os.SystemClock.elapsedRealtime();
        startActivityForResult(intent,INSTALL_ACCESS);
    }
    @Override protected void onActivityResult(int code,int result,android.content.Intent data){
        if(code==ChatSms.PICK_PHONE&&surface!=null){surface.smsContact(result,data);return;}
        if(code!=INSTALL_ACCESS){super.onActivityResult(code,result,data);return;}
        returned=true;
        continueUpdate();
    }
    private void continueUpdate(){
        if(!returned||accessRequest==null||!hasWindowFocus())return;
        UpdateFeed feed=accessRequest;
        accessRequest=null;
        if(UpdateFeed.fresh(requestedAt,android.os.SystemClock.elapsedRealtime(),true))AppUpdates.granted(this,feed);
    }
    @Override public void onWindowFocusChanged(boolean focus){
        super.onWindowFocusChanged(focus);
        if(!focus&&surface!=null)DeviceDev.suspend(surface);
        AppUpdates.focus(this,focus);
        if(focus)CallRecCapture.restore(this);
        if(focus&&surface!=null){surface.chatFocused();continueUpdate();DeviceDev.resume(surface);}
    }
    @Override protected void onRestart(){
        super.onRestart();
        // The assistant service can keep the process alive indefinitely. Only a stopped
        // inbox can take a staged page here. Never replace an editor or a live call.
        if(surface.idleInbox()&&AppUpdates.canRefresh(this)){
            surface.destroy();
            surface=new GenieSurface(this,null);
            setContentView(surface.panels);
        }
    }
    @Override protected void onResume(){super.onResume();AppUpdates.resume(this);MacPhotos.resumed(this);if(surface!=null)DeviceDev.resume(surface);}
    @Override public void onPause(){released=0;MacPhotos.paused(this);AppUpdates.pause(this);super.onPause();}
    @Override protected void onStop(){AppUpdates.stopped(this);super.onStop();}
    @Override public void onCreate(android.os.Bundle state){
        // A completed developer install returns to a fresh launch. Do not
        // replay a saved setup page, a notification target or any extras.
        DevLiveReturn installed=DevLiveReturn.claim(getIntent());
        if(installed!=null||UpdateReturn.inbox(getIntent())){
            setIntent(android.content.Intent.makeMainActivity(getComponentName()));
            state=null;
        }
        restoring=state!=null&&android.content.Intent.ACTION_MAIN.equals(getIntent().getAction());
        if(restoring)pendingSetup.set(validSetupPage(state.getInt(SETUP_PAGE,0)));
        super.onCreate(state);
        Object previous=getLastNonConfigurationInstance();
        surface.liveReturn=previous instanceof DevLiveReturn?(DevLiveReturn)previous:installed;
        if(state==null){
            if(android.content.Intent.ACTION_MAIN.equals(getIntent().getAction()))ChatNotifications.accept(getIntent());
            else route(getIntent());
        }
    }
    @Override protected void onSaveInstanceState(android.os.Bundle state){
        super.onSaveInstanceState(state);
        // A second configuration change can precede the first page of the new WebView.
        int pending=pendingSetup.get();
        state.putInt(SETUP_PAGE,pending!=0?pending:setupPage);
    }
    @Override protected void onNewIntent(android.content.Intent intent){
        super.onNewIntent(intent);
        DevLiveReturn.cancel(surface,null);
        // If Android already restored us, leave the owner's current screen alone.
        if(UpdateReturn.inbox(intent))return;
        restoring=false;pendingSetup.set(0);setupPage=0;
        route(intent);
    }
}
