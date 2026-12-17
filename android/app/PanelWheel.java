package io.akeyo.genie.qa;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.*;
import android.os.Bundle;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.function.IntConsumer;
import org.json.*;

/** Native cyclic time picker. Only crossings are sent to the draft controller. */
final class PanelWheel extends View {
    private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.SUBPIXEL_TEXT_FLAG);
    private final IntConsumer change;
    private final int count,color;
    private static native void plan(float[] out,double from,double target,double velocity,boolean motion);
    private static native float ease(float fraction,float power);
    private static native void project(float[] out,double fraction);
    private final float[] cells=new float[28];
    private final float step,scale;
    private final Paint fade=new Paint();
    private boolean braking;
    private int pending;
    private final String[] digits;
    private float pos,origin,down;
    private int last;
    private VelocityTracker velocity;
    private ValueAnimator animator;
    private boolean dragging;
    PanelWheel(Context context,PanelInk art,JSONObject o,float scale,IntConsumer change)throws JSONException{
        super(context);this.change=change;
        if(!NativeLine.supported)throw new JSONException("Missing wheel core");
        this.scale=scale;
        step=55*scale;count=o.getInt("count");last=o.getInt("value");pos=last;
        digits=new String[count];
        for(int i=0;i<count;i++)digits[i]=i<10?"0"+i:Integer.toString(i);
        color=o.getInt("color");
        ink.setTextSize((float)o.getDouble("size")*scale);
        ink.setLetterSpacing((float)(o.optDouble("spacing",0)/o.getDouble("size")));
        ink.setFontFeatureSettings("tnum");
        ink.setTypeface(art.font(o.getInt("weight")));ink.setTextAlign(Paint.Align.CENTER);
        setFocusable(true);setContentDescription(o.getString("label"));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }
    private int wrap(int n){return Math.floorMod(n,count);}
    private void update(float p){
        pos=p;int v=wrap(Math.round(p));
        if(v!=last){
            last=v;pending++;change.accept(v);
            performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        }
        invalidate();
    }
    int pending(){return pending;}
    void sync(int value,int ack){
        if(ack<pending||velocity!=null||animator!=null&&animator.isRunning())return;
        pending=ack;
        if(last!=value){last=value;pos=value;invalidate();}
    }
    private void settle(float target){settle(target,0);}
    private void settle(float target,float speed){
        if(animator!=null)animator.cancel();
        plan(cells,pos,target,speed,ValueAnimator.areAnimatorsEnabled());
        float end=cells[0],power=cells[2];
        if(cells[1]==0){update(end);return;}
        animator=ValueAnimator.ofFloat(pos,end);
        animator.setDuration(Math.round(cells[1]));
        animator.setInterpolator(t->ease(t,power));
        animator.addUpdateListener(a->update((float)a.getAnimatedValue()));
        animator.start();
    }
    @Override protected void onSizeChanged(int w,int h,int oldw,int oldh){
        super.onSizeChanged(w,h,oldw,oldh);
        if(h<=0)return;
        fade.setShader(new LinearGradient(0,0,0,h,
            new int[]{0,Color.BLACK,Color.BLACK,0},new float[]{0,.25f,.75f,1},Shader.TileMode.CLAMP));
        fade.setBlendMode(BlendMode.DST_IN);
    }
    @Override protected void onDraw(Canvas canvas){
        int center=Math.round(pos);
        project(cells,pos-center);
        int save=canvas.saveLayer(0,0,getWidth(),getHeight(),null);
        for(int i=-3;i<=3;i++){
            int j=(i+3)*4;
            if(cells[j+3]<=0)continue;
            ink.setColor(color);ink.setAlpha(Math.round(Color.alpha(color)*cells[j+3]));
            canvas.save();canvas.translate(getWidth()/2f,getHeight()/2f+cells[j]*scale);
            canvas.scale(cells[j+1],cells[j+2]);
            canvas.drawText(digits[wrap(center+i)],0,-(ink.ascent()+ink.descent())/2,ink);canvas.restore();
        }
        canvas.drawRect(0,0,getWidth(),getHeight(),fade);
        canvas.restoreToCount(save);
    }
    @Override public boolean onTouchEvent(MotionEvent e){
        if(e.getActionMasked()==MotionEvent.ACTION_DOWN){
            braking=animator!=null&&animator.isRunning();
            if(braking)animator.cancel();
            down=e.getY();origin=pos;dragging=false;
            if(velocity!=null)velocity.recycle();
            velocity=VelocityTracker.obtain();getParent().requestDisallowInterceptTouchEvent(true);
        }
        if(velocity==null)return false;
        velocity.addMovement(e);
        float d=down-e.getY();
        if(e.getActionMasked()==MotionEvent.ACTION_MOVE){
            if(Math.abs(d)>=3*scale)dragging=true;
            if(dragging)update(origin+d/step);
        }
        if(e.getActionMasked()==MotionEvent.ACTION_UP||e.getActionMasked()==MotionEvent.ACTION_CANCEL){
            velocity.computeCurrentVelocity(1000);
            float speed=-velocity.getYVelocity()/(step*1000);
            velocity.recycle();velocity=null;
            if(e.getActionMasked()==MotionEvent.ACTION_CANCEL)settle(pos);
            else if(dragging)settle(pos,speed);
            else{
                float offset=(down-getHeight()/2f)/step;
                settle(Math.round(pos)+(!braking&&Math.abs(offset)>.48f?Math.signum(offset):0));
            }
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
