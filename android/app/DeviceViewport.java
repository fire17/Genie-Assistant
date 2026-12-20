package io.akeyo.genie.qa;

import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.view.*;
import android.webkit.WebView;
import java.util.List;

/** One display coordinate space for the app, voice session and floating window.
 * Backgrounds fill the display. Only interactive content avoids bars and IME. */
final class DeviceViewport {
    private final WebView web;
    private final NativePanels panels;
    private boolean heldByNative;
    private final InsetFrames frames;
    private Insets safe=Insets.NONE;
    private int keyboard, displayWidth, displayHeight, anchor=-1;
    private boolean ready, cropped;

    // The resting View, cropped assistant and canvas share this exact screen pixel.
    static final class DisplayFrame {
        final int width,height;
        final Insets bars;
        DisplayFrame(WindowManager manager){
            if(Build.VERSION.SDK_INT>=30){
                WindowMetrics m=manager.getCurrentWindowMetrics();
                bars=safeBars(m.getWindowInsets());
                width=m.getBounds().width();height=m.getBounds().height();
            }else{
                android.util.DisplayMetrics real=new android.util.DisplayMetrics();
                manager.getDefaultDisplay().getRealMetrics(real);
                width=real.widthPixels;height=real.heightPixels;
                bars=Insets.NONE;
            }
        }
        int usable(){return height-bars.top-bars.bottom;}
        int anchor(float ratio){return bars.top+Math.round(ratio*usable());}
    }

    static void edge(WindowManager.LayoutParams attrs){
        attrs.flags|=WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN;
        if(Build.VERSION.SDK_INT>=30){
            attrs.setFitInsetsTypes(0);
            attrs.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            attrs.softInputMode=WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING;
        }else{
            attrs.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            attrs.softInputMode=WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        }
    }
    static void edge(Window window){
        if(Build.VERSION.SDK_INT>=30)window.setDecorFitsSystemWindows(false);
        else window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            |View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        WindowManager.LayoutParams attrs=window.getAttributes();
        edge(attrs);
        window.setAttributes(attrs);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        window.setNavigationBarDividerColor(Color.TRANSPARENT);
        window.setNavigationBarContrastEnforced(false);
        window.setStatusBarContrastEnforced(false);
    }

    DeviceViewport(WebView web,NativePanels panels){
        this.web=web;this.panels=panels;
        frames=new InsetFrames((data,done)->web.evaluateJavascript("window.deviceInsets("+data+")",
            done==null?null:result->done.run()));
        // Android can deliver the new insets before measuring the new
        // window, or deliver no new insets at all for a split-screen resize.
        // Always send the measured bounds, even when the bars did not move.
        web.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if(!ready||cropped||r<=l||b<=t||(r-l==or-ol&&b-t==ob-ot))return;
            panels.finishIme();
            WindowInsets current=web.getRootWindowInsets();
            if(current==null)publish();
            else apply(current,false);
        });
        if(Build.VERSION.SDK_INT>=30)animateInsets();
        else web.setOnApplyWindowInsetsListener((v,in)->{
            apply(in,false);
            return in.consumeSystemWindowInsets();
        });
    }
    static Insets safeBars(WindowInsets in){
        if(Build.VERSION.SDK_INT>=30)return in.getInsetsIgnoringVisibility(
            WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
        Insets bars=in.getStableInsets();
        DisplayCutout cutout=in.getDisplayCutout();
        return cutout==null?bars:Insets.max(bars,Insets.of(cutout.getSafeInsetLeft(),cutout.getSafeInsetTop(),
            cutout.getSafeInsetRight(),cutout.getSafeInsetBottom()));
    }
    static int imeBottom(WindowInsets in,int bar){
        if(Build.VERSION.SDK_INT>=30)return in.getInsets(WindowInsets.Type.ime()).bottom;
        return in.getSystemWindowInsetBottom()>bar?in.getSystemWindowInsetBottom():0;
    }
    private void animateInsets(){
        // onApply reports the end state before the first animation frame.
        // Let onProgress own the moving edge to avoid a jump to the end and back.
        class Animation extends WindowInsetsAnimation.Callback {
            int moving;
            Animation(){super(DISPATCH_MODE_STOP);}
            @Override public void onPrepare(WindowInsetsAnimation a){
                if((a.getTypeMask()&WindowInsets.Type.ime())!=0&&moving++==0&&ready&&!cropped)
                    panels.beginIme(keyboard,safe.bottom,safe.left+safe.right);
            }
            @Override public WindowInsets onProgress(WindowInsets in,List<WindowInsetsAnimation> running){
                apply(in,moving>0);
                return in;
            }
            @Override public void onEnd(WindowInsetsAnimation a){
                if((a.getTypeMask()&WindowInsets.Type.ime())!=0&&moving>0&&--moving==0){
                    panels.finishIme();
                    WindowInsets end=web.getRootWindowInsets();
                    if(end!=null)apply(end,false);
                    else publish();
                    web.requestApplyInsets();
                    if(ready)web.evaluateJavascript("window.panelClient?.travel()",null);
                }
            }
        }
        Animation animation=new Animation();
        web.setWindowInsetsAnimationCallback(animation);
        web.setOnApplyWindowInsetsListener((v,in)->{
            if(animation.moving==0)apply(in,false);
            return WindowInsets.CONSUMED;
        });
    }
    private void apply(WindowInsets in,boolean moving){
        if(cropped)return;
        safe=safeBars(in);
        keyboard=imeBottom(in,safe.bottom);
        publish(moving&&ready&&panels.moveIme(keyboard,safe.bottom),moving);
    }
    void display(DisplayFrame frame,int anchor,boolean cropped){
        displayWidth=frame.width;displayHeight=frame.height;this.anchor=anchor;
        this.cropped=cropped;
        safe=frame.bars;
        if(cropped)keyboard=0;
        publish();
    }
    void ready(){ready=true;frames.reset();publish();web.requestApplyInsets();}
    void stop(){ready=false;heldByNative=false;frames.reset();panels.finishIme();}
    private void publish(){publish(false,false);}
    private void publish(boolean tracking,boolean moving){
        if(!ready)return;
        int width=displayWidth>0?displayWidth:web.getWidth(),height=displayHeight>0?displayHeight:web.getHeight();
        if(width<=0||height<=0)return;
        String data=width+","+height+","+safe.top+","+safe.bottom+","+keyboard+","+safe.left+","+safe.right+","+anchor+","+tracking;
        // With the entire stationary backdrop masked correctly, the list,
        // input, tray artwork and line all follow Android directly. Inform
        // the shared layout only at entry and settlement, never every vsync.
        boolean owned=tracking&&panels.ownsIme();
        if(owned&&heldByNative)return;
        heldByNative=owned;
        frames.offer(data,moving);
    }
}
