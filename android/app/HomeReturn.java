package io.akeyo.genie.qa;

import android.animation.*;
import android.graphics.Rect;
import android.view.View;
import android.view.animation.PathInterpolator;
import android.view.inputmethod.InputMethodManager;

/** Uncover the launcher from both edges, keeping every glyph at its original scale. */
final class HomeReturn {
    private ValueAnimator motion;
    void start(View root,int anchor,Runnable finish){
        if(motion!=null)return;
        root.getContext().getSystemService(InputMethodManager.class)
            .hideSoftInputFromWindow(root.getWindowToken(),0);
        int w=root.getWidth(),h=root.getHeight();
        if(!ValueAnimator.areAnimatorsEnabled()||!root.isAttachedToWindow()||h==0){
            finish.run();return;
        }
        int y=Math.max(0,Math.min(h,anchor));
        Rect clip=new Rect();
        motion=ValueAnimator.ofFloat(0,1);
        motion.setDuration(295);
        motion.setInterpolator(new PathInterpolator(.32f,0,.18f,1));
        motion.addUpdateListener(a->{
            float f=(float)a.getAnimatedValue();
            clip.set(0,Math.round(y*f),w,h-Math.round((h-y)*f));
            root.setClipBounds(clip);
            root.setAlpha(1-f*f*f);
        });
        motion.addListener(new AnimatorListenerAdapter(){
            @Override public void onAnimationEnd(Animator a){if(a==motion)finish.run();}
        });
        motion.start();
    }
    void reset(View root){
        if(motion!=null){
            ValueAnimator a=motion;motion=null;
            a.cancel();root.setClipBounds(null);root.setAlpha(1);
        }
    }
}
