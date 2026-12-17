package io.akeyo.genie.qa;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.*;
import android.os.Bundle;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.animation.DecelerateInterpolator;
import java.util.function.IntConsumer;
import org.json.*;

/** Native cyclic time picker. Only crossings are sent to the draft controller. */
final class PanelWheel extends View {
    private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.SUBPIXEL_TEXT_FLAG);
    private final IntConsumer change;
    private final int count,color;
    private final float step;
    private final String[] digits;
    private float pos,origin,down;
    private int last;
    private VelocityTracker velocity;
    private ValueAnimator animator;
    private boolean dragging;
    PanelWheel(Context context,PanelInk art,JSONObject o,float scale,IntConsumer change)throws JSONException{
        super(context);this.change=change;
        step=55*scale;count=o.getInt("count");last=o.getInt("value");pos=last;
        digits=new String[count];
        for(int i=0;i<count;i++)digits[i]=i<10?"0"+i:Integer.toString(i);
        color=o.getInt("color");
        ink.setTextSize((float)o.getDouble("size")*scale);
        ink.setTypeface(art.font(o.getInt("weight")));ink.setTextAlign(Paint.Align.CENTER);
        setFocusable(true);setContentDescription(o.getString("label"));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }
    private int wrap(int n){return Math.floorMod(n,count);}
    private void update(float p){
        pos=p;int v=wrap(Math.round(p));
        if(v!=last){
            last=v;change.accept(v);
            performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        }
        invalidate();
    }
    void sync(int value){if(velocity==null&&(animator==null||!animator.isRunning())){last=value;pos=value;invalidate();}}
    private void settle(float goal){
        if(animator!=null)animator.cancel();
        animator=ValueAnimator.ofFloat(pos,Math.round(goal));
        animator.setDuration(Math.min(1000,155+Math.round(125*Math.sqrt(Math.abs(goal-pos)))));
        animator.setInterpolator(new DecelerateInterpolator(1.6f));
        animator.addUpdateListener(a->update((float)a.getAnimatedValue()));
        animator.start();
    }
    @Override protected void onDraw(Canvas canvas){
        int center=Math.round(pos);
        for(int i=-2;i<=2;i++){
            float delta=center+i-pos,r=Math.abs(delta),angle=delta*.62f;
            if(r>=1.57)continue;
            float y=(float)(step*Math.sin(angle)/.62);
            ink.setColor(color);ink.setAlpha(Math.max(0,Math.round(Color.alpha(color)*(1-.64f*r))));
            canvas.save();canvas.translate(getWidth()/2f,getHeight()/2f+y);
            canvas.scale(1-.41f*Math.min(1,r),Math.max(.05f,(float)Math.cos(angle)*(1-.29f*Math.min(1,r))));
            canvas.drawText(digits[wrap(center+i)],0,-(ink.ascent()+ink.descent())/2,ink);canvas.restore();
        }
    }
    @Override public boolean onTouchEvent(MotionEvent e){
        if(e.getActionMasked()==MotionEvent.ACTION_DOWN){
            if(animator!=null)animator.cancel();
            down=e.getY();origin=pos;dragging=false;
            if(velocity!=null)velocity.recycle();
            velocity=VelocityTracker.obtain();getParent().requestDisallowInterceptTouchEvent(true);
        }
        if(velocity==null)return false;
        velocity.addMovement(e);
        float d=down-e.getY();
        if(e.getActionMasked()==MotionEvent.ACTION_MOVE){
            if(Math.abs(d)>ViewConfiguration.get(getContext()).getScaledTouchSlop())dragging=true;
            if(dragging)update(origin+d/step);
        }
        if(e.getActionMasked()==MotionEvent.ACTION_UP||e.getActionMasked()==MotionEvent.ACTION_CANCEL){
            velocity.computeCurrentVelocity(1000);
            float more=dragging?Math.max(-18,Math.min(18,-velocity.getYVelocity()*.18f/step)):(down-getHeight()/2f)/step;
            velocity.recycle();velocity=null;
            settle(e.getActionMasked()==MotionEvent.ACTION_CANCEL?pos:pos+more);
        }
        return true;
    }
    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info){
        super.onInitializeAccessibilityNodeInfo(info);info.setClassName("android.widget.NumberPicker");
        info.setText(digits[last]);info.setScrollable(true);
        info.addAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD);info.addAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }
    @Override public boolean performAccessibilityAction(int action,Bundle extras){
        if(action==AccessibilityNodeInfo.ACTION_SCROLL_FORWARD||action==AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD){
            settle(pos+(action==AccessibilityNodeInfo.ACTION_SCROLL_FORWARD?1:-1));return true;
        }
        return super.performAccessibilityAction(action,extras);
    }
    @Override protected void onDetachedFromWindow(){
        if(animator!=null)animator.cancel();
        if(velocity!=null){velocity.recycle();velocity=null;}
        super.onDetachedFromWindow();
    }
}
