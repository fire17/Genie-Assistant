package io.akeyo.genie.qa;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.*;
import android.widget.FrameLayout;

/** Shared display surface for system callbacks and direct taps. Crop the transparent renderer to the animated band until a card appears. */
final class DirectWindow extends FrameLayout implements GenieSurface.Overlay {
    private final WindowManager manager;
    private final WindowManager.LayoutParams params;
    private final Runnable closed;
    private GenieSurface surface;
    private NativeLine nativeLine;
    private VoiceBridge bridge;
    private boolean cancelling,painted;
    private final PhoneLink link;
    private boolean done,panel,closing;
    private int available;
    private final float center;
    private final HomeReturn fold=new HomeReturn();
    private boolean returning;

    DirectWindow(Context context,WindowManager manager,boolean fromTap,Runnable closed){
        super(context);
        this.manager=manager;
        this.closed=closed;
        center=context.getSharedPreferences("magic.line",0).getFloat("height",.83f);
        link=new PhoneLink(context);
        if(link.paired()&&NativeLine.supported){
            nativeLine=new NativeLine(context,()->{if(!done&&!closing)Assistant.session(true);});
            nativeLine.setOnClickListener(v->cancelCall());
            addView(nativeLine);
        }else createSurface(context);
        params=new WindowManager.LayoutParams(-1,-1,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        params.gravity=Gravity.TOP|Gravity.START;
        DeviceViewport.edge(params);
        params.flags|=WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        params.setTitle(fromTap?"Genie direct voice":"Genie assistant voice");
    }
    void open(){
        size();
        manager.addView(this,params);
        if(nativeLine!=null)bridge=new VoiceBridge(getContext(),this,nativeLine,link);
        else surface.resume();
    }
    private void createSurface(Context context){
        surface=new GenieSurface(context,this);
        addView(surface.panels,0);
    }
    void mountPanel(){
        if(done||closing||cancelling||surface!=null)return;
        try {
            createSurface(getContext());
            surface.panels.setAlpha(.01f);
            size();surface.resume();
        } catch(RuntimeException unavailable){cancelCall();}
    }
    @Override public Realtime attach(GenieSurface host,float gain){
        return !cancelling&&bridge!=null&&host==surface?bridge.attach(host,gain):null;
    }
    @Override public boolean warm(){return bridge!=null&&!painted;}
    void home(){
        if(done||closing||cancelling)return;
        if(nativeLine!=null&&!panel){cancelCall();return;}
        cancelling=true;closing=true;returning=true;
        if(bridge!=null)bridge.stop();
        if(surface!=null)surface.prepareHome();
        Assistant.reveal(this);
        int y=new DeviceViewport.DisplayFrame(manager).anchor(center)-params.y;
        fold.start(this,y,this::removeNow);
        // A suspended choreographer must never leave a touch-blocking window.
        if(!done)postDelayed(this::removeNow,550);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent e){
        return closing||super.dispatchTouchEvent(e);
    }
    void cancelCall(){
        if(done||closing||cancelling)return;
        cancelling=true;
        if(bridge!=null)bridge.stop();
        if(surface!=null)surface.pause();
        if(nativeLine==null||panel){dismiss();return;}
        nativeLine.close(this::dismiss);
        postDelayed(this::dismiss,550);
    }
    private void size(){
        DisplayMetrics metrics=getResources().getDisplayMetrics();
        DeviceViewport.DisplayFrame frame=new DeviceViewport.DisplayFrame(manager);
        available=frame.height;
        int anchor=frame.anchor(center);
        if(Build.VERSION.SDK_INT<30)params.flags|=WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if(surface!=null)surface.viewport.display(frame,anchor,!panel);
        params.height=panel?-1:Math.min(available,Math.round(142*metrics.density));
        params.y=panel?0:Math.max(0,Math.min(available-params.height,anchor-params.height/2));
        if(panel)params.flags&=~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        else params.flags|=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if(isAttachedToWindow())manager.updateViewLayout(this,params);
    }
    @Override protected void onMeasure(int w,int h){
        setMeasuredDimension(MeasureSpec.getSize(w),MeasureSpec.getSize(h));
        if(nativeLine!=null)nativeLine.measure(w,h);
        if(surface!=null)surface.panels.measure(MeasureSpec.makeMeasureSpec(getMeasuredWidth(),MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(available,MeasureSpec.EXACTLY));
    }
    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
        if(nativeLine!=null)nativeLine.layout(0,0,r-l,b-t);
        if(surface!=null)surface.panels.layout(0,-params.y,r-l,surface.panels.getMeasuredHeight()-params.y);
    }
    @Override protected void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        post(()->{if(!done)size();});
    }
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        if(closing)return true;
        if(event.getKeyCode()!=KeyEvent.KEYCODE_BACK)return super.dispatchKeyEvent(event);
        if(event.getAction()==KeyEvent.ACTION_UP){
            if(surface==null)cancelCall();else surface.back(this::dismiss);
        }
        return true;
    }
    @Override public void region(float top,float bottom,boolean full){
        if(done||closing||!Float.isFinite(top)||!Float.isFinite(bottom))return;
        if(panel==full)return;
        if(cancelling)return;
        if(full)rendered();
        panel=full;size();
        if(panel){surface.web.requestFocus();surface.web.requestApplyInsets();}
    }
    @Override public void rendered(){
        if(done||closing||cancelling||painted)return;
        painted=true;
        if(nativeLine==null){Assistant.session(true);return;}
        surface.panels.setAlpha(1);
        removeView(nativeLine);nativeLine=null;
    }
    @Override public void dismiss(){
        if(done||closing)return;
        closing=true;
        // Keep the last canvas frame on screen until the native line below it
        // has been submitted. A lock, shutdown or task change bypasses the fade.
        if(!panel&&Assistant.reveal(this)){
            postOnAnimation(()->{
                if(!done)animate().alpha(0f).setDuration(80).withEndAction(this::removeNow).start();
            });
            postDelayed(this::removeNow,200);
        }else removeNow();
    }
    void removeNow(){
        if(done)return;
        done=true;
        if(bridge!=null)bridge.stop();
        if(surface!=null){if(returning)surface.finishHome();else surface.pause();}
        if(isAttachedToWindow())manager.removeViewImmediate(this);
        fold.reset(this);
        removeAllViews();if(surface!=null)surface.destroy();
        closed.run();
    }
}
