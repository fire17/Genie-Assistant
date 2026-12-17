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
    private Insets safe=Insets.NONE;
    private int keyboard, displayWidth, displayHeight, anchor=-1;
    private boolean ready, cropped;
    private String last="";

    // The resting View, cropped assistant and canvas share this exact screen pixel.
    static final class DisplayFrame {
        final int width,height;
        final Insets bars;
        DisplayFrame(WindowManager manager){
            if(Build.VERSION.SDK_INT>=30){
                WindowMetrics m=manager.getCurrentWindowMetrics();
                bars=m.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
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

    DeviceViewport(WebView web){
        this.web=web;
        if(Build.VERSION.SDK_INT>=30)animateInsets();
        else web.setOnApplyWindowInsetsListener((v,in)->{
            if(!cropped){
                safe=in.getStableInsets();
                keyboard=in.getSystemWindowInsetBottom()>safe.bottom?in.getSystemWindowInsetBottom():0;
                publish();
            }
            return in.consumeSystemWindowInsets();
        });
    }
    private void animateInsets(){
        // onApply reports the end state before the first animation frame.
        // Let onProgress own the moving edge to avoid a jump to the end and back.
        class Animation extends WindowInsetsAnimation.Callback {
            int moving;
            Animation(){super(DISPATCH_MODE_STOP);}
            @Override public void onPrepare(WindowInsetsAnimation a){
                if((a.getTypeMask()&WindowInsets.Type.ime())!=0)moving++;
            }
            @Override public WindowInsets onProgress(WindowInsets in,List<WindowInsetsAnimation> running){
                apply(in);
                return in;
            }
            @Override public void onEnd(WindowInsetsAnimation a){
                if((a.getTypeMask()&WindowInsets.Type.ime())!=0&&moving>0&&--moving==0){
                    web.requestApplyInsets();
                    // The WebView can stop producing frames once the IME
                    // covers its native editor. Flush the final geometry.
                    web.postOnAnimation(()->{
                        if(ready)web.evaluateJavascript("window.panelClient?.travel()",null);
                    });
                }
            }
        }
        Animation animation=new Animation();
        web.setWindowInsetsAnimationCallback(animation);
        web.setOnApplyWindowInsetsListener((v,in)->{
            if(animation.moving==0)apply(in);
            return WindowInsets.CONSUMED;
        });
    }
    private void apply(WindowInsets in){
        if(cropped)return;
        safe=in.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
        keyboard=in.getInsets(WindowInsets.Type.ime()).bottom;
        publish();
    }
    void display(DisplayFrame frame,int anchor,boolean cropped){
        displayWidth=frame.width;displayHeight=frame.height;this.anchor=anchor;
        this.cropped=cropped;
        safe=frame.bars;
        if(cropped)keyboard=0;
        publish();
    }
    void ready(){ready=true;last="";publish();web.requestApplyInsets();}
    void stop(){ready=false;}
    private void publish(){
        if(!ready)return;
        int width=displayWidth>0?displayWidth:web.getWidth(),height=displayHeight>0?displayHeight:web.getHeight();
        if(width<=0||height<=0)return;
        String data=width+","+height+","+safe.top+","+safe.bottom+","+keyboard+","+safe.left+","+safe.right+","+anchor;
        if(data.equals(last))return;
        last=data;
        web.evaluateJavascript("window.deviceInsets("+data+")",null);
    }
}
