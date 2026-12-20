package io.akeyo.genie.qa;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.*;
import android.os.SystemClock;
import android.util.SparseArray;
import android.view.SurfaceView;
import android.view.SurfaceHolder;
import android.view.Choreographer;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import java.nio.ByteBuffer;
import org.json.JSONArray;

/** Overlay renderer. The C instance and display list belong to this view, never a session or account. */
final class NativeLine extends SurfaceView implements SurfaceHolder.Callback {
    static final boolean supported;
    static {
        boolean loaded=false;
        try { System.loadLibrary("genie"); loaded=size()>0; }
        catch(LinkageError missing){ android.util.Log.w("Genie","Native renderer unavailable"); }
        supported=loaded;
    }
    private static native int size();
    private static native void init(ByteBuffer data,float[] preset);
    private static native int render(ByteBuffer data,float[] out,double time,double dt,double age,
                                     float amount,float input,float output,boolean motion);
    private final ByteBuffer data=ByteBuffer.allocateDirect(size());
    private final float[] q=new float[32768];
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    private final Path line=new Path(),occlusion=new Path();
    private volatile float[] card;
    private volatile float verticalLimit;
    void cover(float x,float y,float right,float bottom,float radius){
        card=right>x&&bottom>y&&radius>=0?new float[]{x,y,right,bottom,radius}:null;
    }
    private final Shader[] ramps=new Shader[13];
    private final float[] heights=new float[13];
    private final SparseArray<Shader> lights=new SparseArray<>();
    private final Rect firstRow=new Rect(0,0,936,1);
    private final RectF rect=new RectF();
    private Bitmap bloom;
    private final boolean motion=ValueAnimator.areAnimatorsEnabled();
    private long started,last;
    private volatile long sampled,frames;
    private float amount;
    private volatile float input,output;
    private volatile boolean closing;
    private volatile Runnable painted,finished;
    private HandlerThread thread;
    private volatile int generation;
    private final Object state=new Object();
    long frameCount(){return frames;}

    NativeLine(Context context,Runnable painted){
        super(context);
        updateScale(getResources().getConfiguration());
        this.painted=painted;
        setZOrderOnTop(true);
        getHolder().setFormat(PixelFormat.TRANSLUCENT);
        getHolder().addCallback(this);
        float[] values=null;
        try {
            JSONArray a=new JSONArray(context.getSharedPreferences("magic.line",0).getString("preset","[]"));
            float[] floats=new float[a.length()];
            for(int i=0;i<floats.length;i++)floats[i]=(float)a.getDouble(i);
            values=floats;
        } catch(Exception ignored){}
        init(data,values);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        setContentDescription("סיום שיחה עם ג׳יני");
    }
    // Read once on the UI thread. Carry both envelopes through panel loading,
    // including the accumulated phase of each voice and the preset speed.
    String phase(){synchronized(state){
        java.nio.FloatBuffer p=data.order(java.nio.ByteOrder.nativeOrder()).asFloatBuffer();
        StringBuilder state=new StringBuilder("[");
        for(int j=0;j<15;j++){
            if(j>0)state.append(',');
            state.append(p.get(j));
        }
        return state.append(']').toString();}
    }
    void meter(float user,float ai){
        input=user;output=ai;sampled=SystemClock.uptimeMillis();
    }
    void close(Runnable callback){
        finished=callback;input=output=0;closing=true;
    }
    // A separate surface and vsync queue keep JNI drawing independent of
    // WebView startup, bitmap decode, UI layout and native panel binding.
    @Override public void surfaceCreated(SurfaceHolder holder){
        final int epoch=++generation;
        thread=new HandlerThread("GenieLine",Process.THREAD_PRIORITY_DISPLAY);
        thread.start();
        new Handler(thread.getLooper()).post(()->{
            Choreographer clock=Choreographer.getInstance();
            Choreographer.FrameCallback frame=new Choreographer.FrameCallback(){
                @Override public void doFrame(long time){
                    if(epoch!=generation)return;
                    Canvas canvas=null;
                    try{
                        canvas=holder.lockHardwareCanvas();
                        if(canvas!=null&&epoch==generation){
                            canvas.drawColor(Color.TRANSPARENT,PorterDuff.Mode.CLEAR);
                            synchronized(state){renderFrame(canvas,time/1000000);}
                        }
                    }catch(IllegalStateException|IllegalArgumentException unavailable){
                        // The window may have been detached during a display change.
                    }finally{
                        if(canvas!=null)holder.unlockCanvasAndPost(canvas);
                    }
                    if(epoch!=generation)return;
                    if(canvas!=null){
                        frames++;
                        Runnable first=painted;
                        if(first!=null){painted=null;post(first);}
                        if(closing&&amount==0){
                            Runnable end=finished;finished=null;
                            if(end!=null)post(end);
                            return;
                        }
                    }
                    clock.postFrameCallback(this);
                }
            };
            clock.postFrameCallback(frame);
        });
    }
    private void updateScale(Configuration config){
        // This SurfaceView is only as tall as the animated strip. Use the
        // display orientation, never the shape of this deliberately short view.
        verticalLimit=config.orientation==Configuration.ORIENTATION_LANDSCAPE?
            getResources().getDisplayMetrics().density:Float.MAX_VALUE;
    }
    @Override protected void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);updateScale(config);
    }
    @Override public void surfaceChanged(SurfaceHolder h,int format,int width,int height){
        updateScale(getResources().getConfiguration());
    }
    @Override public void surfaceDestroyed(SurfaceHolder holder){
        generation++;
        if(thread!=null){thread.quitSafely();thread=null;}
    }
    private void renderFrame(Canvas canvas,long now){
        if(started==0)started=now;
        double dt=last==0?1./60:Math.max(0,Math.min(.066,(now-last)*.001));
        last=now;
        amount=motion?Math.max(0,Math.min(1,amount+(float)(closing?-dt/.43:dt/.34))):closing?0:1;
        float decay=(float)Math.exp(-Math.max(0,now-sampled-32)/190.);
        int count=render(data,q,(now-started)*.001,dt,(now-started)*.001,amount,input*decay,output*decay,motion);
        float[] mask=card;
        int center=canvas.getHeight()/2;
        float scale=canvas.getWidth();
        if(mask!=null){
            // A dedicated SurfaceView is above the web window. Subtract the
            // visible rounded card so waves pass behind it while it moves.
            float radius=mask[4]*scale;
            occlusion.reset();
            occlusion.addRoundRect(mask[0]*scale,center+mask[1]*scale,mask[2]*scale,
                center+mask[3]*scale,radius,radius,Path.Direction.CW);
            canvas.save();canvas.clipOutPath(occlusion);
        }
        drawFrame(canvas,count,(int)scale,center);
        if(mask!=null)canvas.restore();
    }
    private void gradient(int id,int n,float h,int pos){
        // The first two gradients drift only during the opening and closing.
        if(ramps[id]!=null&&heights[id]==h&&(id>1||(amount==1&&locked)))return;
        int[] colors=new int[n];float[] stops=new float[n];
        for(int k=0;k<n;k++){
            colors[k]=(int)q[pos++]|((int)q[pos++]<<24);stops[k]=q[pos++];
        }
        heights[id]=h;
        ramps[id]=new LinearGradient(0,-h,h==0?390:0,h,colors,stops,Shader.TileMode.CLAMP);
    }
    private boolean locked;
    private void ink(Shader shader,float alpha){
        paint.setShader(shader);paint.setColor(Color.WHITE);paint.setAlpha(Math.round(255*alpha));
    }
    private void halo(Canvas canvas,float h,float diffusion,float alpha){
        if(bloom==null){
            bloom=Bitmap.createBitmap(936,65,Bitmap.Config.ARGB_8888);
            Canvas c=new Canvas(bloom);c.scale(2.4f,2.4f);
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setShader(ramps[12]);p.setBlendMode(BlendMode.SCREEN);
            for(int k=0;k<63;k++){
                double z=k*.3;
                p.setAlpha((int)Math.round(255*(.092*Math.exp(-z/3.38)+.011*Math.exp(-z/7))*.294*.91));
                c.drawRect(0,0,390,(float)(1.12+z*.97),p);
            }
        }
        ink(null,alpha);
        rect.set(0,-h,390,h);canvas.drawBitmap(bloom,firstRow,rect,paint);
        rect.set(0,h,390,h+64/2.4f*diffusion);
        canvas.drawBitmap(bloom,null,rect,paint);
        canvas.save();canvas.scale(1,-1);canvas.drawBitmap(bloom,null,rect,paint);canvas.restore();
    }
    private void drawFrame(Canvas c,int count,int width,int center){
        c.save();c.translate(0,center);c.scale(width/390f,Math.min(width/390f,verticalLimit));
        paint.setBlendMode(BlendMode.SRC_OVER);
        for(int i=0;i<count;){
            int op=(int)q[i++];
            if(op==0)break;
            switch(op){
                case 1:{
                    int id=(int)q[i++],n=(int)q[i++];float h=q[i++];
                    gradient(id,n,h,i);i+=n*3;break;
                }
                case 2:{
                    int id=(int)q[i++];float y=q[i++],height=q[i++];
                    ink(ramps[id],q[i++]);c.drawRect(-1,y,391,y+height,paint);break;
                }
                case 3:{
                    int color=(int)q[i++]|((int)q[i++]<<24);
                    Shader light=lights.get(color);
                    if(light==null){
                        light=new RadialGradient(0,0,1,color,color&0xffffff,Shader.TileMode.CLAMP);
                        lights.put(color,light);
                    }
                    ink(light,q[i++]);c.save();c.translate(q[i++],q[i++]);c.scale(q[i++],q[i++]);
                    c.drawRect(-1,-1,1,1,paint);c.restore();break;
                }
                case 4:{
                    int color=(int)q[i++];paint.setShader(null);paint.setColor(color|(Math.round(q[i++]*255)<<24));
                    c.drawCircle(q[i++],q[i++],q[i++],paint);break;
                }
                case 5:{float h=q[i++];c.save();c.clipRect(-1,-h,391,h);break;}
                case 6:c.restore();break;
                case 7:case 9:{
                    if(op==9)ink(ramps[(int)q[i++]],q[i++]);
                    line.rewind();line.moveTo(0,q[i++]);
                    for(int j=1;j<=260;j++)line.lineTo(j*1.5f,q[i++]);
                    if(op==9){
                        for(int j=260;j>=0;j--)line.lineTo(j*1.5f,q[i++]);
                        line.close();c.drawPath(line,paint);
                    }
                    break;
                }
                case 8:{
                    ink(ramps[(int)q[i++]],q[i++]);paint.setStyle(Paint.Style.STROKE);
                    paint.setStrokeWidth(q[i++]);c.drawPath(line,paint);paint.setStyle(Paint.Style.FILL);break;
                }
                case 10:halo(c,q[i++],q[i++],q[i++]);break;
                case 11:{int mode=(int)q[i++];paint.setBlendMode(mode==0?BlendMode.SRC_OVER:mode==1?BlendMode.SCREEN:BlendMode.PLUS);break;}
                default:throw new IllegalStateException("Frame format");
            }
        }
        locked=amount==1;
        c.restore();
    }
    // The pre-pair lab exercises the packaged ABI, both meters and real Android
    // Canvas rasterization. No microphone, user data or network connection.
    static boolean probe(Context context){
        if(!supported)return false;
        NativeLine test=new NativeLine(context,null);
        init(test.data,null);test.amount=1;
        Bitmap sample=Bitmap.createBitmap(936,240,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(sample);
        int n=0;
        for(int j=0;j<12;j++)n=render(test.data,test.q,2+j*.05,.05,2,1,.8f,.7f,true);
        test.drawFrame(canvas,n,936,120);
        boolean ok=n>15000&&Color.alpha(sample.getPixel(468,120))>150&&Color.alpha(sample.getPixel(468,0))==0;
        sample.recycle();return ok;
    }
}
