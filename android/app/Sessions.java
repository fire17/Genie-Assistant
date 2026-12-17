package io.akeyo.genie.qa;

import android.app.KeyguardManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.service.voice.*;
import android.view.*;
import android.widget.FrameLayout;

/** The Android callback and direct taps share one overlay geometry. */
public final class Sessions extends VoiceInteractionSessionService {
    @Override public VoiceInteractionSession onNewSession(Bundle args) {
        if(Assistant.canOverlay()&&(args==null||!args.getBoolean("systemWindow",false)))
            return new Callback(this);
        return new Floating(this);
    }

    // Do not attach Android's second voice window. On some launchers its
    // navigation-bar inset shifts the line and draws a strip over the gesture area.
    private static final class Callback extends VoiceInteractionSession {
        Callback(Context context){super(context);}
        @Override public void onCreate(){
            super.onCreate();
            setUiEnabled(false);
        }
        @Override public void onShow(Bundle args,int flags){
            super.onShow(args,flags);
            hide();
            Assistant.assistantCallback();
        }
    }

    // System gestures must still work without display-over-apps permission.
    private static final class Floating extends VoiceInteractionSession implements GenieSurface.Overlay {
        private GenieSurface surface;
        private FrameLayout root;
        private boolean shown, panel;
        private float top=.79f, bottom=.87f;

        Floating(Context context){super(context);}

        @Override public View onCreateContentView(){
            Window window=getWindow().getWindow();
            if(android.os.Build.VERSION.SDK_INT>=30){
                window.setDecorFitsSystemWindows(false);
                WindowManager.LayoutParams attrs=window.getAttributes();
                attrs.setFitInsetsTypes(0);
                attrs.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
                window.setAttributes(attrs);
            }else{
                window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    |View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            }
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.setDimAmount(0f);
            window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND
                |WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
            window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);
            window.setWindowAnimations(0);
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            window.setNavigationBarDividerColor(Color.TRANSPARENT);
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            window.setLayout(WindowManager.LayoutParams.MATCH_PARENT,WindowManager.LayoutParams.MATCH_PARENT);
            root=new FrameLayout(window.getContext());
            surface=new GenieSurface(window.getContext(),this);
            root.addView(surface.web,new FrameLayout.LayoutParams(-1,-1));
            return root;
        }

        @Override public void onShow(Bundle args,int flags){
            super.onShow(args,flags);
            Assistant.closeDirect();
            Context context=getContext();
            if(context.getSystemService(KeyguardManager.class).isKeyguardLocked()){hide();return;}
            if(context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){
                // Only Android's runtime permission dialog is allowed to interrupt a first tap.
                hide();
                Microphone.ask(context,false);
                return;
            }
            if(shown){hide();return;}
            shown=true;
            panel=false;
            float anchor=context.getSharedPreferences("magic.line",0).getFloat("height",.83f);
            top=anchor-.04f;bottom=anchor+.04f;
            surface.resume();
        }

        @Override public void rendered(){if(shown)Assistant.session(true);}
        @Override public void dismiss(){if(shown)hide();}
        @Override public void region(float start,float end,boolean expanded){
            if(!shown||!Float.isFinite(start)||!Float.isFinite(end)||end<=start)return;
            top=Math.max(0,start);bottom=Math.min(1,end);panel=expanded;
            root.requestLayout();
        }

        @Override public void onComputeInsets(Insets out){
            if(root==null){super.onComputeInsets(out);return;}
            int h=root.getHeight();
            out.contentInsets.set(0,h,0,0);
            // Empty glass lets Home receive touches. Widgets handle outside taps themselves.
            out.touchableInsets=Insets.TOUCHABLE_INSETS_REGION;
            int[] xy=new int[2];root.getLocationInWindow(xy);
            out.touchableRegion.set(xy[0],xy[1]+(panel?0:(int)(top*h)),
                xy[0]+root.getWidth(),xy[1]+(panel?h:(int)Math.ceil(bottom*h)));
        }
        @Override public void onBackPressed(){
            if(surface==null||!shown)hide();else surface.back(this::dismiss);
        }
        private void stop(){
            if(!shown)return;
            shown=false;
            surface.pause();
            Assistant.session(false);
        }
        @Override public void onHide(){stop();super.onHide();}
        @Override public void onLockscreenShown(){stop();hide();}
        @Override public void onDestroy(){
            stop();
            if(surface!=null){root.removeAllViews();surface.destroy();surface=null;}
            super.onDestroy();
        }
    }
}
