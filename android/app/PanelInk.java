package io.akeyo.genie.qa;

import android.content.Context;
import android.content.res.AssetManager;
import android.graphics.*;
import android.graphics.fonts.Font;
import android.graphics.fonts.FontFamily;
import android.text.*;
import android.util.*;
import android.view.View;
import org.json.*;
import java.io.*;
import java.util.*;

/** Native Android drawing primitives for a single shared layout. No HTML,
 * screenshot buffers or offscreen WebView drawing in a scrolling list. */
final class PanelInk {
    private final AssetManager assets;
    // Share only packaged typography across surfaces. Typeface is immutable,
    // LruCache is thread-safe, and a cold miss never holds the lock during IO.
    private static final LruCache<Integer,Typeface> faces=new LruCache<>(16);
    private static final java.util.concurrent.atomic.AtomicBoolean warming=new java.util.concurrent.atomic.AtomicBoolean();
    private final Map<String,Bitmap> images=new HashMap<>();
    // Insertion order matches the scene adapter. Keep room for one complete
    // replacement generation while the last accepted list is still visible.
    private final Map<String,Bitmap> avatars=new LinkedHashMap<>(),previews=new LinkedHashMap<>();
    private final TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG|Paint.SUBPIXEL_TEXT_FLAG);
    private final Paint brush=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    PanelInk(Context ctx){assets=ctx.getAssets();}
    void warmChat(){
        if(faces.get(400)!=null&&faces.get(605)!=null&&faces.get(430)!=null)return;
        if(!warming.compareAndSet(false,true))return;
        new Thread(()->{
            try{
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
                font(400);font(605);font(430);
            }finally{warming.set(false);}
        },"Genie-Chat-Fonts").start();
    }
    Typeface font(int weight){
        weight=Math.max(100,Math.min(900,weight));
        Typeface f=faces.get(weight);
        if(f!=null)return f;
        try{
            FontFamily latin=family("latin",weight),hebrew=family("hebrew",weight);
            f=new Typeface.CustomFallbackBuilder(latin).addCustomFallback(hebrew).setSystemFallback("sans-serif")
                .setStyle(new android.graphics.fonts.FontStyle(weight,0)).build();
        }catch(Exception e){f=Typeface.create(Typeface.DEFAULT,weight,false);}
        faces.put(weight,f);return f;
    }
    // The chat editor, its placeholder and message text share Android's
    // sans-serif family and script fallbacks, including Hebrew and emoji.
    Typeface textFace(JSONObject spec){
        int weight=spec.optInt("weight",400);
        return spec.optBoolean("composer")?Typeface.create(Typeface.DEFAULT,Math.max(100,Math.min(900,weight)),false):font(weight);
    }
    private FontFamily family(String lang,int weight)throws IOException{
        Font font=new Font.Builder(assets,"fonts/"+lang+".ttf").setWeight(weight)
            .setFontVariationSettings("'wght' "+weight).build();
        return new FontFamily.Builder(font).build();
    }
    synchronized void icon(String key,Bitmap b){
        if(key.startsWith("a")||key.startsWith("p")){
            boolean avatar=key.startsWith("a");
            Map<String,Bitmap> cache=avatar?avatars:previews;
            cache.put(key,b);
            if(cache.size()>(avatar?192:18))cache.remove(cache.keySet().iterator().next());
            return;
        }
        if(b!=null&&b.getWidth()<=192&&b.getHeight()<=192&&images.size()<180)images.put(key,b);
    }
    private synchronized Bitmap bitmap(String key){
        if(images.containsKey(key))return images.get(key);
        if(avatars.containsKey(key))return avatars.get(key);
        if(previews.containsKey(key))return previews.get(key);
        if(!key.matches("[a-z]{1,18}"))return null;
        try(InputStream stream=assets.open("photos/"+key+".jpg")){
            Bitmap b=BitmapFactory.decodeStream(stream);images.put(key,b);return b;
        }catch(IOException missing){return null;}
    }
    synchronized void purge(){avatars.clear();previews.clear();}
    static RectF rect(JSONArray a)throws JSONException{
        float x=(float)a.getDouble(0),y=(float)a.getDouble(1);
        return new RectF(x,y,x+(float)a.getDouble(2),y+(float)a.getDouble(3));
    }
    private static Shader gradient(RectF r,JSONArray g)throws JSONException{
        double angle=Math.toRadians(g.getDouble(0));
        float dx=(float)Math.sin(angle),dy=(float)-Math.cos(angle),cx=r.centerX(),cy=r.centerY();
        float v=(Math.abs(dx)*r.width()+Math.abs(dy)*r.height())*.5f;
        JSONArray c=g.getJSONArray(1),s=g.getJSONArray(2);
        int[] colors=new int[c.length()];float[] stops=new float[c.length()];
        for(int i=0;i<colors.length;i++){
            colors[i]=c.getInt(i);
            stops[i]=(float)Math.min(1,Math.max(i==0?0:stops[i-1],s.getDouble(i)));
        }
        return new LinearGradient(cx-v*dx,cy-v*dy,cx+v*dx,cy+v*dy,colors,stops,Shader.TileMode.CLAMP);
    }
    interface Draw {void draw(Canvas c);}
    // Match a single CSS border-inline-start on a rounded reply. The outer
    // and inner arcs meet at the top and bottom, on either writing side.
    private static Path quoteRail(RectF r,float radius){
        float width=r.width(),height=r.height();
        float cap=Math.min(Math.abs(radius),height/2);
        boolean left=radius>0;
        if(left)r.right=r.left+cap;else r.left=r.right-cap;
        float[] radii=new float[8];
        Path rail=new Path();
        RectF arc=new RectF(r);
        int top=left?0:2,bottom=left?6:4;
        radii[top]=radii[bottom]=radii[top+1]=radii[bottom+1]=cap;
        rail.addRoundRect(arc,radii,Path.Direction.CW);
        if(cap>width){
            if(left)arc.left+=width;else arc.right-=width;
            radii[top]=radii[bottom]=cap-width;
            rail.addRoundRect(arc,radii,Path.Direction.CCW);
        }
        return rail;
    }
    private Draw item(JSONObject o)throws JSONException{
        RectF r=rect(o.getJSONArray("b"));
        int color=o.optInt("color"),stroke=o.optInt("stroke");
        switch(o.getString("k")){
            case "text":{
                String value=o.getString("value");
                float size=(float)o.getDouble("size"),spacing=(float)o.getDouble("spacing")/Math.max(1,size);
                Typeface face=textFace(o);
                ink.setTypeface(face);ink.setTextSize(size);ink.setLetterSpacing(spacing);
                boolean truncate=o.optBoolean("ellipsis");
                String text=truncate?TextUtils.ellipsize(value,ink,r.width(),TextUtils.TruncateAt.END).toString():value;
                float natural=ink.measureText(text);
                float adjust=natural==0||truncate?1:Math.max(.85f,Math.min(1.15f,r.width()/natural));
                float left=truncate&&o.optBoolean("rtl")?r.right-natural:r.left;
                float baseline=r.centerY()-(ink.ascent()+ink.descent())*.5f;
                return c->{
                    if(c.quickReject(r,Canvas.EdgeType.AA))return;
                    ink.setTypeface(face);ink.setTextSize(size);ink.setLetterSpacing(spacing);ink.setColor(color);
                    c.save();c.translate(left,baseline);c.scale(adjust,1);
                    c.drawText(text,0,0,ink);c.restore();
                };
            }
            case "chevron":{
                float tip=o.optBoolean("rtl")?r.left:r.right,start=r.left+r.right-tip;
                Path arrow=new Path();arrow.moveTo(start,r.top);arrow.lineTo(tip,r.centerY());arrow.lineTo(start,r.bottom);
                return c->{
                    brush.setColor(color);brush.setStyle(Paint.Style.STROKE);brush.setStrokeWidth(1.5f);
                    c.drawPath(arrow,brush);brush.setStyle(Paint.Style.FILL);
                };
            }
            case "image":{
                Bitmap b=bitmap(o.getString("src"));
                if(b==null)throw new JSONException("Missing local art");
                float size=(float)o.getDouble("rad");
                Path clip=new Path();clip.addRoundRect(r,size,size,Path.Direction.CW);
                boolean flip=o.optBoolean("flip");
                int alpha=Math.round((float)o.getDouble("opacity")*255);
                float x=r.width()/b.getWidth(),y=r.height()/b.getHeight();
                float scale=o.optBoolean("contain")?Math.min(x,y):Math.max(x,y);
                float w=b.getWidth()*scale*.5f,h=b.getHeight()*scale*.5f;
                RectF dst=new RectF(r.centerX()-w,r.centerY()-h,r.centerX()+w,r.centerY()+h);
                return c->{
                    if(c.quickReject(r,Canvas.EdgeType.AA))return;
                    c.save();if(flip)c.scale(-1,1,r.centerX(),r.centerY());
                    c.clipPath(clip);brush.setAlpha(alpha);c.drawBitmap(b,null,dst,brush);c.restore();
                };
            }
            case "dot":return c->{
                brush.setColor(stroke);c.drawCircle(r.centerX(),r.centerY(),r.width()/2,brush);
                brush.setColor(color);c.drawCircle(r.centerX(),r.centerY(),r.width()/2-2,brush);
            };
            default:{
                float rail=(float)o.optDouble("rail",0);
                if(rail!=0){
                    Path accent=quoteRail(r,rail);
                    return c->{
                        if(c.quickReject(r,Canvas.EdgeType.AA))return;
                        brush.setColor(color);c.drawPath(accent,brush);
                    };
                }
                JSONArray a=o.optJSONArray("radii");
                float[] rad=new float[8];
                if(a!=null)for(int j=0;j<4;j++)rad[j*2]=rad[j*2+1]=(float)a.getDouble(j);
                Path shape=new Path();shape.addRoundRect(r,rad,Path.Direction.CW);
                // CSS inset rings paint entirely inside the measured box.
                // Centering a stroke on the edge enlarges the button and
                // clips the top and bottom of the composer in its tray.
                boolean inset=stroke!=0&&o.optBoolean("inset")&&r.width()>1&&r.height()>1;
                Path outline=inset?new Path():shape;
                if(inset){
                    RectF inner=new RectF(r);inner.inset(.5f,.5f);
                    for(int j=0;j<rad.length;j++)rad[j]=Math.max(0,rad[j]-.5f);
                    outline.addRoundRect(inner,rad,Path.Direction.CW);
                }
                Shader material=o.optJSONArray("gradient")==null?null:gradient(r,o.getJSONArray("gradient"));
                return c->{
                    if(c.quickReject(r,Canvas.EdgeType.AA))return;
                    if(color!=0){brush.setColor(color);c.drawPath(shape,brush);}
                    if(material!=null){brush.setColor(Color.WHITE);brush.setShader(material);c.drawPath(shape,brush);brush.setShader(null);}
                    if(stroke!=0){
                        brush.setColor(stroke);brush.setStyle(Paint.Style.STROKE);brush.setStrokeWidth(1);
                        c.drawPath(outline,brush);brush.setStyle(Paint.Style.FILL);
                    }
                };
            }
        }
    }
    View content(Context context,JSONArray primitives,float scale)throws JSONException{
        Draw[] draw=new Draw[primitives.length()];
        for(int j=0;j<draw.length;j++)draw[j]=item(primitives.getJSONObject(j));
        View view=new View(context){
            @Override protected void onDraw(Canvas c){
                c.save();c.scale(scale,scale);
                for(Draw op:draw)op.draw(c);
                c.restore();
            }
        };
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);return view;
    }
}
