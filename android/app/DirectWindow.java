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
    // The transparent call strip and the panel never trade buffers. Reusing
    // a 142dp surface at y=0 can expose its last frame in the status bar.
    private WindowManager.LayoutParams strip;
    private boolean mounted,requested,showLine=true;
    private float panelY=-1,chatY=-1;
    void chatAnchor(float y){
        if(done||closing||strip==null||!Float.isFinite(y)||y>1)return;
        chatY=y;
        if(!panel&&strip.height>0&&nativeLine.isAttachedToWindow()){
            int next=stripTop(strip.height);
            if(strip.y!=next){strip.y=next;manager.updateViewLayout(nativeLine,strip);}
        }
    }
    @Override public NativeLine strip(){return nativeLine;}
    @Override public void displayLine(boolean visible){
        if(nativeLine==null||done||closing||cancelling||showLine==visible)return;
        showLine=visible;
        nativeLine.setVisibility(visible?VISIBLE:INVISIBLE);
    }
    private int change;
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
        if((link.paired()||GenieSurface.synthetic())&&NativeLine.supported){
            nativeLine=new NativeLine(context,()->{if(!done&&!closing)Assistant.session(true);});
            nativeLine.setOnClickListener(v->cancelCall());
            strip=new WindowManager.LayoutParams();
        }else createSurface(context);
        params=new WindowManager.LayoutParams(-1,-1,WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,PixelFormat.TRANSLUCENT);
        params.gravity=Gravity.TOP|Gravity.START;
        DeviceViewport.edge(params);
        params.flags|=WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        params.setTitle(fromTap?"Genie direct voice":"Genie assistant voice");
        if(strip!=null){
            strip.copyFrom(params);
            strip.flags|=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            params.setTitle("Genie panels");
        }
    }
    void open(){
        size();
        if(nativeLine==null){
            manager.addView(this,params);surface.resume();return;
        }
        // Keep the transparent panel below the independent voice strip. The
        // panel owns taps once visible, including the web line's hit target.
        manager.addView(this,params);
        manager.addView(nativeLine,strip);
        if(GenieSurface.synthetic()&&!link.paired()){
            mountPanel();return;
        }
        bridge=new VoiceBridge(getContext(),this,nativeLine,link);
        // Prepare the shared layout during the user's first turn. No voice
        // subscription or screen action until an actual tool request.
        nativeLine.postDelayed(()->{
            if(!done&&!closing&&!cancelling&&surface==null){
                try{preparePanel();}catch(RuntimeException unavailable){cancelCall();}
            }
        },180);
    }
    private void createSurface(Context context){
        surface=new GenieSurface(context,this);
        addView(surface.panels,0);
    }
    private void preparePanel(){
        createSurface(getContext());size();
        requestLayout();
    }
    void mountPanel(){
        if(done||closing||cancelling||mounted)return;
        try {
            if(surface==null)preparePanel();
            mounted=true;
            surface.resume();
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
        if(nativeLine!=null)nativeLine.setVisibility(INVISIBLE);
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
        nativeLine.postDelayed(this::dismiss,550);
    }
    private void size(){
        DisplayMetrics metrics=getResources().getDisplayMetrics();
        DeviceViewport.DisplayFrame frame=new DeviceViewport.DisplayFrame(manager);
        available=frame.height;
        int anchor=frame.anchor(center);
        if(Build.VERSION.SDK_INT<30)params.flags|=WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if(surface!=null)surface.viewport.display(frame,anchor,strip==null&&!panel);
        int h=Math.min(available,Math.round(142*metrics.density));
        int y=Math.max(0,Math.min(available-h,anchor-h/2));
        if(strip!=null){
            strip.height=h;
            if(panel)strip.flags|=WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            else strip.flags&=~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            strip.y=panel&&panelY>=0||chatY>=0?stripTop(h):y;
            if(nativeLine.isAttachedToWindow())manager.updateViewLayout(nativeLine,strip);
            params.alpha=panel?1:0;
            if(panel)params.flags&=~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            else params.flags|=WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        }
        params.height=panel||strip!=null?-1:h;
        params.y=panel||strip!=null?0:y;
        if(panel)params.flags&=~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        else params.flags|=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if(isAttachedToWindow())manager.updateViewLayout(this,params);
    }
    @Override protected void onMeasure(int w,int h){
        setMeasuredDimension(MeasureSpec.getSize(w),MeasureSpec.getSize(h));
        if(surface!=null)surface.panels.measure(MeasureSpec.makeMeasureSpec(getMeasuredWidth(),MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(available,MeasureSpec.EXACTLY));
    }
    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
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
    private int stripTop(int h){
        int anchor=panel&&panelY>=0?Math.round(panelY*available):chatY>=0?
            Math.round(chatY*available):new DeviceViewport.DisplayFrame(manager).anchor(center);
        return Math.max(0,Math.min(available-h,anchor-h/2));
    }
    @Override public void region(float top,float bottom,boolean full){
        if(done||closing||!Float.isFinite(top)||!Float.isFinite(bottom))return;
        if(cancelling)return;
        if(strip!=null&&full){
            panelY=(top+bottom)/2;
            if(panel&&strip.y!=stripTop(strip.height)){
                strip.y=stripTop(strip.height);
                manager.updateViewLayout(nativeLine,strip);
            }
        }
        if(requested==full)return;
        requested=full;
        int seq=++change;
        if(strip!=null){
            if(!full){present(false);return;}
            surface.web.postVisualStateCallback(seq,new android.webkit.WebView.VisualStateCallback(){
                @Override public void onComplete(long id){
                    if(id==change&&!done&&!closing&&!cancelling)present(true);
                }
            });
        }else{
            // Single-window fallback for unpaired devices. Commit a clear
            // frame before changing coordinates, in either direction.
            setAlpha(0);Assistant.reveal(this);
            Runnable commit=()->{
                if(seq!=change||done||closing||cancelling)return;
                change++;
                present(full);setAlpha(1);Assistant.session(true);
            };
            if(isHardwareAccelerated())getViewTreeObserver().registerFrameCommitCallback(()->post(commit));
            // Software compositors and a lost frame have no commit callback.
            postDelayed(commit,isHardwareAccelerated()?96:32);
            invalidate();
        }
    }
    private void present(boolean full){
        panel=full;
        if(!full)displayLine(true);
        size();
        if(full){surface.web.requestFocus();surface.web.requestApplyInsets();}
        else if(nativeLine!=null)nativeLine.invalidate();
    }
    @Override public void rendered(){
        if(done||closing||cancelling||painted)return;
        painted=true;
        if(nativeLine==null)Assistant.session(true);
    }
    @Override public void dismiss(){
        if(done||closing)return;
        closing=true;
        // Keep the last canvas frame on screen until the native line below it
        // has been submitted. A lock, shutdown or task change bypasses the fade.
        View front=nativeLine==null?this:nativeLine;
        if(!panel&&Assistant.crossfade(this,front)){
            front.postDelayed(this::removeNow,180);
        }else removeNow();
    }
    void removeNow(){
        if(done)return;
        done=true;
        if(bridge!=null)bridge.stop();
        if(surface!=null){if(returning)surface.finishHome();else surface.pause();}
        if(nativeLine!=null&&nativeLine.isAttachedToWindow())manager.removeViewImmediate(nativeLine);
        if(isAttachedToWindow())manager.removeViewImmediate(this);
        fold.reset(this);
        removeAllViews();if(surface!=null)surface.destroy();
        closed.run();
    }
}
