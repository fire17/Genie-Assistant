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
    private final GenieSurface surface;
    private boolean done,panel,closing;
    private int available;
    private final float center;

    DirectWindow(Context context,WindowManager manager,boolean fromTap,Runnable closed){
        super(context);
        this.manager=manager;
        this.closed=closed;
        center=context.getSharedPreferences("magic.line",0).getFloat("height",.83f);
        surface=new GenieSurface(context,this);
        addView(surface.web);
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
        surface.resume();
    }
    private void size(){
        DisplayMetrics metrics=getResources().getDisplayMetrics();
        DeviceViewport.DisplayFrame frame=new DeviceViewport.DisplayFrame(manager);
        available=frame.height;
        int anchor=frame.anchor(center);
        if(Build.VERSION.SDK_INT<30)params.flags|=WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        surface.viewport.display(frame,anchor,!panel);
        params.height=panel?-1:Math.min(available,Math.round(142*metrics.density));
        params.y=panel?0:Math.max(0,Math.min(available-params.height,anchor-params.height/2));
        if(panel)params.flags&=~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        else params.flags|=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if(isAttachedToWindow())manager.updateViewLayout(this,params);
    }
    @Override protected void onMeasure(int w,int h){
        setMeasuredDimension(MeasureSpec.getSize(w),MeasureSpec.getSize(h));
        surface.web.measure(MeasureSpec.makeMeasureSpec(getMeasuredWidth(),MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(available,MeasureSpec.EXACTLY));
    }
    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
        surface.web.layout(0,-params.y,r-l,surface.web.getMeasuredHeight()-params.y);
    }
    @Override protected void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        post(()->{if(!done)size();});
    }
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        if(event.getKeyCode()!=KeyEvent.KEYCODE_BACK)return super.dispatchKeyEvent(event);
        if(event.getAction()==KeyEvent.ACTION_UP)surface.back(this::dismiss);
        return true;
    }
    @Override public void region(float top,float bottom,boolean full){
        if(done||closing||!Float.isFinite(top)||!Float.isFinite(bottom))return;
        if(panel==full)return;
        panel=full;size();
        if(panel){surface.web.requestFocus();surface.web.requestApplyInsets();}
    }
    @Override public void rendered(){if(!done&&!closing)Assistant.session(true);}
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
        surface.pause();
        if(isAttachedToWindow())manager.removeViewImmediate(this);
        removeAllViews();surface.destroy();
        closed.run();
    }
}
