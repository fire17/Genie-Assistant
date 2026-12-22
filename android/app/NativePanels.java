package io.akeyo.genie.qa;

import android.content.Context;
import android.graphics.*;
import android.graphics.drawable.*;
import android.util.Base64;
import android.util.SparseArray;
import android.view.*;
import android.webkit.WebView;
import android.widget.*;
import java.util.*;
import org.json.*;

/** Owns Android panel controls above the shared material and motion surface.
 * The WebView remains the layout and application state authority. Scrolling,
 * drawing, wheel momentum and input are handled by Android between changes. */
final class NativePanels extends FrameLayout {
    private final WebView web;
    final PanelInk art;
    private final Map<Integer,Layer> active=new LinkedHashMap<>();
    private float scale;
    private boolean landscape;
    private int revision;
    private volatile boolean destroyed;
    private volatile String status="{}";
    private volatile String geometry="{}";
    private final Object lock=new Object();
    private JSONObject queued;
    // The bridge thread resolves references before coalescing UI frames.
    // A skipped intermediate frame can never drop a layer update.
    private SparseArray<JSONObject> accepted=new SparseArray<>();
    private int acceptedRevision;
    private int transaction;
    NativePanels(Context ctx,WebView view){
        super(ctx);web=view;art=new PanelInk(ctx);
        setLayoutDirection(LAYOUT_DIRECTION_LTR);
        setFocusableInTouchMode(true);setDescendantFocusability(FOCUS_BEFORE_DESCENDANTS);
        addView(web,new LayoutParams(-1,-1));
    }
    // A compact card button can also be the start of the shared upward
    // drag. Retain only this pointer stream and let the page own the drag
    // once it exceeds touch slop. The native button owns ordinary taps.
    private MotionEvent cardDown;
    private boolean dragging;
    private void finishPointer(){
        if(cardDown!=null){cardDown.recycle();cardDown=null;}
        dragging=false;
    }
    @Override public boolean dispatchTouchEvent(MotionEvent e){
        int action=e.getActionMasked();
        if(action==MotionEvent.ACTION_DOWN){
            finishPointer();
            Layer card=active.get(cardKey);
            if(card!=null){
                Rect hit=new Rect();
                for(View button:card.buttons){
                    button.getDrawingRect(hit);offsetDescendantRectToMyCoords(button,hit);
                    if(hit.contains((int)e.getX(),(int)e.getY())){
                        cardDown=MotionEvent.obtain(e);break;
                    }
                }
            }
        }
        if(!dragging&&cardDown!=null){
            if(!active.containsKey(cardKey)||e.getPointerCount()!=1)finishPointer();
            else if(action==MotionEvent.ACTION_MOVE){
                float dy=cardDown.getY()-e.getY(),dx=Math.abs(cardDown.getX()-e.getX());
                if(dy>Math.max(dx,Math.max(6*scale,ViewConfiguration.get(getContext()).getScaledTouchSlop()))){
                    MotionEvent cancel=MotionEvent.obtain(e);cancel.setAction(MotionEvent.ACTION_CANCEL);
                    super.dispatchTouchEvent(cancel);cancel.recycle();
                    web.dispatchTouchEvent(cardDown);dragging=true;
                }
            }
        }
        boolean consumed=dragging?web.dispatchTouchEvent(e):super.dispatchTouchEvent(e);
        if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL)finishPointer();
        return consumed;
    }
    // Replay the existing display list through two complementary clips. Only
    // the dragged row moves. No bitmaps, layout passes or JS calls per move.
    private final class HistorySurface extends FrameLayout {
        private View row;
        private float shift;
        private android.animation.ValueAnimator spring;
        private final Paint cue=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path arrow=new Path();
        HistorySurface(Context ctx){
            super(ctx);
            arrow.moveTo(-1,-6);arrow.lineTo(-8,0);arrow.lineTo(-1,6);arrow.lineTo(-1,2);
            arrow.quadTo(5,1,9,6);arrow.quadTo(8,-2,-1,-2);arrow.close();
        }
        void begin(int id){
            if(spring!=null)spring.cancel();
            row=findViewWithTag(Integer.valueOf(id));shift=0;invalidate();
        }
        void move(float dx){
            float x=Math.abs(dx)/scale;
            shift=Math.copySign(x<=48?x:48+26*(1-(float)Math.exp((48-x)/26)),dx)*scale;
            invalidate();
        }
        void release(){
            if(shift==0||!android.animation.ValueAnimator.areAnimatorsEnabled()){
                shift=0;invalidate();return;
            }
            spring=android.animation.ValueAnimator.ofFloat(shift,0);
            spring.setDuration(280);
            spring.setInterpolator(new android.view.animation.PathInterpolator(.2f,.85f,.26f,1.18f));
            spring.addUpdateListener(a->{shift=(float)a.getAnimatedValue();invalidate();});
            spring.start();
        }
        @Override protected boolean drawChild(Canvas c,View child,long time){
            if(shift==0||child!=getChildAt(0)||row==null||row.getParent()!=this)
                return super.drawChild(c,child,time);
            int top=row.getTop(),bottom=row.getBottom(),width=getWidth();
            c.save();c.clipOutRect(0,top,width,bottom);
            boolean more=super.drawChild(c,child,time);c.restore();
            c.save();c.clipRect(0,top,width,bottom);
            float progress=Math.min(1,Math.abs(shift)/(48*scale));
            if(progress>.08f){
                c.save();
                c.translate(shift>0?row.getLeft()+24*scale:row.getRight()-24*scale,(top+bottom)*.5f);
                float size=scale*(.55f+.45f*progress);
                c.scale(shift>0?-size:size,size);
                cue.setColor(progress>=1?0xffa0fff3:0xff13263f);cue.setAlpha(Math.round(255*progress));
                c.drawCircle(0,0,16,cue);
                cue.setColor(progress>=1?0xff162b42:0xffd8edff);cue.setAlpha(Math.round(255*progress));
                c.drawPath(arrow,cue);c.restore();
            }
            c.translate(shift,0);
            more|=super.drawChild(c,child,time);c.restore();
            return more;
        }
    }
    // A swipe owns only horizontal movement. Android still handles vertical
    // list drags, taps, and accessibility long presses.
    private final class HorizontalSwipe implements OnTouchListener {
        final boolean inbox;
        final int id,bubble;
        final HistorySurface history;
        float x,y;
        boolean locked,ignore;
        HorizontalSwipe(int id,HistorySurface history,int bubble){
            this.id=id;this.history=history;this.bubble=bubble;this.inbox=history==null;
        }
        @Override public boolean onTouch(View v,MotionEvent e){
            int action=e.getActionMasked();
            if(action==MotionEvent.ACTION_DOWN){
                x=e.getRawX();y=e.getRawY();locked=ignore=false;return false;
            }
            if(ignore)return locked;
            if(e.getPointerCount()!=1||action==MotionEvent.ACTION_CANCEL){
                if(locked&&!inbox)history.release();
                ignore=true;return locked;
            }
            float dx=Math.abs(e.getRawX()-x),dy=Math.abs(e.getRawY()-y);
            if(action==MotionEvent.ACTION_MOVE&&!locked){
                if(dy>=dx&&dy>9*scale){ignore=true;return false;}
                if(dx>Math.max((inbox?12:7)*scale,dy*1.5f)){
                    locked=true;
                    if(!inbox)history.begin(bubble);
                    v.getParent().requestDisallowInterceptTouchEvent(true);
                    MotionEvent cancel=MotionEvent.obtain(e);cancel.setAction(MotionEvent.ACTION_CANCEL);
                    v.onTouchEvent(cancel);cancel.recycle();
                }
            }
            if(locked&&!inbox){
                if(action==MotionEvent.ACTION_MOVE)history.move(e.getRawX()-x);
                if(action==MotionEvent.ACTION_UP)history.release();
            }
            if(locked&&action==MotionEvent.ACTION_UP&&dx>=(inbox?50:48)*scale&&(!inbox||dx>=dy*1.6f)&&v.isAttachedToWindow()){
                v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                if(inbox)event(id,"chatSwipe",e.getRawX()<x?-1:1);
                else event(id,"quote",0);
            }
            return locked;
        }
    }
    // The shared compose button sits above scrolling rows. Keep one painter
    // for its icon and material, with a transparent native hit target above it.
    private final Path composeCutout=new Path();
    private View inboxList;
    @Override protected boolean drawChild(Canvas canvas,View child,long time){
        if(child!=inboxList||composeCutout.isEmpty())return super.drawChild(canvas,child,time);
        canvas.save();
        canvas.clipOutPath(composeCutout);
        boolean more=super.drawChild(canvas,child,time);
        canvas.restore();
        return more;
    }
    private int cardKey=-1;
    void event(int key,String action,float value){
        if(!destroyed)web.evaluateJavascript("window.panelClient?.action("+key+",'"+action+"',"+value+")",null);
    }
    void input(int key,String text,int v,int a,int b,boolean done){
        if(!destroyed)web.evaluateJavascript("window.panelClient?.input("+key+","+JSONObject.quote(text)+","+v+","+a+","+b+","+done+")",null);
    }
    // Decode bounded local artwork off the UI thread. Never decode the full
    // media viewer's contents or an arbitrary remote image in the list.
    void asset(String key,String bytes){
        if("purge".equals(key)){art.purge();return;}
        if(key==null||bytes==null||!key.matches("i[0-9]{1,3}|[ap][0-9]{1,10}"))return;
        boolean avatar=key.charAt(0)=='a',preview=key.charAt(0)=='p';
        if(bytes.length()>(avatar?174764:preview?349528:215000))return;
        try{
            byte[] raw=Base64.decode(bytes,Base64.DEFAULT);
            BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(raw,0,raw.length,opts);
            int edge=Math.max(opts.outWidth,opts.outHeight),limit=avatar?144:preview?640:192;
            if(opts.outWidth<=0||opts.outHeight<=0||edge>(avatar?512:preview?2048:192))return;
            opts.inJustDecodeBounds=false;opts.inSampleSize=1;
            while(edge>=2*opts.inSampleSize*limit)opts.inSampleSize*=2;
            Bitmap decoded=BitmapFactory.decodeByteArray(raw,0,raw.length,opts);
            if(decoded==null)return;
            float ratio=limit/(float)Math.max(decoded.getWidth(),decoded.getHeight());
            Bitmap b=ratio>=1?decoded:Bitmap.createScaledBitmap(decoded,Math.max(1,Math.round(decoded.getWidth()*ratio)),
                Math.max(1,Math.round(decoded.getHeight()*ratio)),true);
            // Publish before the synchronous bridge call returns. A queued
            // animation callback may consume the next scene before a UI post.
            if(!destroyed)art.icon(key,b);
        }catch(IllegalArgumentException ignored){}
    }
    boolean offer(String raw){
        if(raw==null||raw.length()>768000)return false;
        try{
            JSONObject scene=new JSONObject(raw);
            synchronized(lock){
                int rev=scene.getInt("rev"),base=scene.getInt("base");
                if(rev<=acceptedRevision||base!=0&&base!=acceptedRevision)return false;
                JSONArray layers=scene.getJSONArray("layers");
                SparseArray<JSONObject> next=new SparseArray<>();
                boolean same=queued!=null&&layers.length()==accepted.size();
                for(int i=0;i<layers.length();i++){
                    JSONObject spec=layers.optJSONObject(i);
                    if(spec==null){
                        if(base==0)return false;
                        spec=accepted.get(layers.getInt(i));
                        if(spec==null)return false;
                        layers.put(i,spec);
                    }
                    if(spec.has("boundsOf")){
                        // A new immutable envelope can share the old drawing and buttons.
                        // Never mutate a scene already being presented on the UI thread.
                        if(base==0)return false;
                        JSONObject src=accepted.get(spec.getInt("boundsOf"));
                        if(src==null||src.optDouble("content",0)<=0)return false;
                        JSONArray box=spec.getJSONArray("b");
                        if(box.length()!=4||box.getDouble(2)!=src.getJSONArray("b").getDouble(2))return false;
                        JSONObject moved=new JSONObject();
                        for(String name:new String[]{"id","kind","content","paint","taps","edit","dials"})
                            moved.put(name,src.get(name));
                        moved.put("natural",src.opt("natural"));
                        moved.put("b",box).put("top",spec.getDouble("top"));
                        spec=moved;layers.put(i,spec);
                    }
                    int key=spec.getInt("id");
                    if(next.get(key)!=null)return false;
                    JSONObject before=accepted.get(key);
                    same=same&&before!=null&&before.optString("kind").equals(spec.optString("kind"));
                    next.put(key,spec);
                }
                boolean superseded=queued!=null;
                accepted=next;acceptedRevision=rev;
                queued=scene;
                // Only coalesce updates for the same masked elements. A callback
                // posted for an old page cannot present a newer page's controls.
                if(!same){
                    int ticket=++transaction;
                    post(()->commitFrame(ticket,superseded));
                }
            }
            return true;
        }catch(JSONException e){return false;}
    }
    // The dock contributes native hit targets only. Its artwork stays with
    // the shared surface, so adding/removing it changes no paint ownership.
    // A visual-state fence here could strand buttons under an open keyboard.
    private boolean dockOnlyChange(JSONArray next){
        if(next==null||Math.abs(next.length()-active.size())!=1)return false;
        boolean hadDock=false,hasDock=false,search=false;
        for(Layer layer:active.values()){
            if(layer.bound==null)return false;
            if("dock".equals(layer.bound.optString("kind"))){
                if(hadDock||!touchDock(layer.bound))return false;
                hadDock=true;
            }
        }
        for(int i=0;i<next.length();i++){
            JSONObject spec=next.optJSONObject(i);
            if(spec==null)return false;
            String kind=spec.optString("kind");
            if("dock".equals(kind)){
                if(hasDock||!touchDock(spec))return false;
                hasDock=true;
            }else{
                Layer current=active.get(spec.optInt("id",-1));
                if(current==null||!kind.equals(current.bound.optString("kind")))return false;
                if("search".equals(kind))search=true;
            }
        }
        // offer() rejects duplicate IDs. Equal counts of matched non-dock
        // layers therefore rule out a simultaneous navigation or mask change.
        return search&&hadDock!=hasDock&&next.length()-(hasDock?1:0)==active.size()-(hadDock?1:0);
    }
    private static boolean touchDock(JSONObject layer){
        JSONArray paint=layer.optJSONArray("paint");
        return paint!=null&&paint.length()==0&&layer.optDouble("content")==0;
    }
    private void commitFrame(int ticket,boolean superseded){
        if(destroyed)return;
        // For an already masked thread an IME resize does not change
        // surface ownership. The WebView may skip that draw entirely.
        // Apply its layout directly instead of waiting for an uncued draw.
        boolean same;
        synchronized(lock){
            if(ticket!=transaction||queued==null)return;
            JSONArray next=queued.optJSONArray("layers");
            same=!superseded&&next!=null&&next.length()==active.size();
            for(int i=0;same&&i<next.length();i++){
                JSONObject spec=next.optJSONObject(i);
                Layer layer=spec==null?null:active.get(spec.optInt("id",-1));
                same=layer!=null&&layer.bound!=null&&layer.bound.optString("kind").equals(spec.optString("kind"));
            }
            if(!same)same=dockOnlyChange(next);
        }
        // Already on the UI thread. No renderer handoff, so avoid a second
        // frame of input latency. Never call apply while holding the lock.
        if(same){drain(ticket);return;}
        // Hold the last complete frame during a mask handoff. The browser's
        // compositor and the Android view hierarchy can otherwise present the
        // same content twice, or both hide it for one vsync. Never stall the
        // window if the web renderer is suspended.
        if(isShown()&&isAttachedToWindow()){
            final long deadline=android.os.SystemClock.uptimeMillis()+48;
            final ViewTreeObserver tree=getViewTreeObserver();
            tree.addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
                @Override public boolean onPreDraw(){
                    boolean takeOver=false,needsLayout=false;
                    synchronized(lock){
                        if(!destroyed&&ticket==transaction){
                            if(queued!=null&&android.os.SystemClock.uptimeMillis()<deadline){
                                postInvalidateOnAnimation();
                                return false;
                            }
                            // The DOM can already be masked when the WebView
                            // callback runs late. Never draw that empty frame.
                            // For a release, keep the old controls until the
                            // shared surface confirms it can draw again.
                            if(accepted.size()!=0){
                                takeOver=queued!=null;
                                needsLayout=isLayoutRequested();
                            }
                        }
                    }
                    if(tree.isAlive())tree.removeOnPreDrawListener(this);
                    // drain rechecks the ticket. The new views need one
                    // layout before draw, even if the callback just ran.
                    if(takeOver)drain(ticket);
                    if(takeOver||needsLayout){
                        postInvalidateOnAnimation();
                        return false;
                    }
                    return true;
                }
            });
        }
        web.invalidate();
        web.postVisualStateCallback(ticket,new WebView.VisualStateCallback(){
            @Override public void onComplete(long id){drain((int)id);}
        });
    }
    private void drain(int ticket){
        JSONObject data;
        synchronized(lock){
            if(ticket!=transaction)return;
            data=queued;queued=null;
        }
        if(destroyed||data==null)return;
        try{apply(data);}catch(Exception invalid){
            android.util.Log.w("Genie","Using shared layout fallback ("+invalid.getClass().getSimpleName()+")");
            clear();web.evaluateJavascript("window.panelClient?.fallback()",null);
        }
    }
    // IME animation belongs to the display thread. Cache only the handful
    // of moving surfaces, never individual messages or a bitmap of the screen.
    private final ArrayList<Layer> movingFields=new ArrayList<>(4);
    private Layer movingHistory;
    private int imeStart,imeOffset,startHeight,startScroll,naturalHeight;
    private float imeScale;
    // Aggregate counters for the isolated Android lab. No input or chat data.
    private volatile int imeMoves,imePeakUs;
    private float chatLine=-1,startLine=-1;
    boolean lineCovered;
    private boolean pinned,hasTray;
    boolean ownsIme(){return hasTray&&movingHistory!=null&&lineCovered&&startLine>=0;}
    void chatAnchor(float center){
        if(!movingFields.isEmpty())return;
        chatLine=center;
        Assistant.chatAnchor(center);
    }
    private int imeEdge(int keyboard,int bar){
        // Keep the moving native composer on the same edge as threadBottom.
        int edge=Math.max(keyboard,bar);
        return landscape?edge+Math.round(5*imeScale):
            Math.max(Math.round(31*imeScale),edge+Math.round(7*imeScale));
    }
    void beginIme(int keyboard,int bar,int sides){
        finishIme();
        if(destroyed||scale<=0||getHeight()<=0||reference)return;
        boolean draft=false;
        for(Layer layer:active.values()){
            if(layer.bound==null)continue;
            String kind=layer.bound.optString("kind");
            if("history".equals(kind))movingHistory=layer;
            if("draft".equals(kind))draft=true;
            if("tray".equals(kind))hasTray=true;
            if("tray".equals(kind)||"draft".equals(kind)||"emoji".equals(kind)||"send".equals(kind)||"returnJump".equals(kind))
                movingFields.add(layer);
        }
        if(!draft){finishIme();return;}
        imeScale=landscape?scale:(getWidth()-sides)/390f;
        imeStart=imeEdge(keyboard,bar);
        startLine=chatLine;
        if(movingHistory!=null){
            ScrollView list=movingHistory.scroll;
            startHeight=list.getHeight();
            startScroll=list.getScrollY();
            naturalHeight=Math.round((float)movingHistory.bound.optDouble("natural",
                movingHistory.bound.optDouble("content"))*scale);
            pinned=naturalHeight-startHeight-startScroll<=4*scale;
        }
    }
    boolean moveIme(int keyboard,int bar){
        if(movingFields.isEmpty()||destroyed)return false;
        int next=imeEdge(keyboard,bar)-imeStart;
        if(next==imeOffset)return true;
        long began=System.nanoTime();
        int delta=imeOffset-next;
        imeOffset=next;
        for(int i=0;i<movingFields.size();i++){
            View v=movingFields.get(i).outer;
            ((LayoutParams)v.getLayoutParams()).topMargin+=delta;
            v.offsetTopAndBottom(delta);
        }
        if(movingHistory!=null){
            ScrollView v=movingHistory.scroll;
            int h=Math.max(1,startHeight-next);
            int end=Math.max(0,naturalHeight-h);
            int y=pinned?end:Math.min(end,startScroll);
            ((LayoutParams)v.getLayoutParams()).height=h;
            // Reuse the measured content and all child controls. No parent
            // requestLayout, bridge round trip or new row bindings per frame.
            v.layout(v.getLeft(),v.getTop(),v.getRight(),v.getTop()+h);
            v.scrollTo(0,y);
            movingHistory.top=v.getScrollY();
        }
        if(lineCovered&&startLine>=0&&getHeight()>0){
            chatLine=startLine-(float)next/getHeight();
            Assistant.chatAnchor(chatLine);
        }
        imeMoves++;
        imePeakUs=Math.max(imePeakUs,(int)((System.nanoTime()-began)/1000));
        return true;
    }
    void finishIme(){
        movingFields.clear();movingHistory=null;imeOffset=0;hasTray=false;
    }
    void flushEdit(){
        View focused=findFocus();
        if(focused instanceof PanelEdit)((PanelEdit)focused).publish(false);
    }
    boolean editingAtSend(MotionEvent down){
        View editor=findFocus();
        if(!(editor instanceof PanelEdit))return false;
        Layer draft=active.get(((PanelEdit)editor).key);
        if(draft==null||draft.sendHit==null)return false;
        if(!draft.sendHit.contains((down.getX()-draft.outer.getX())/scale,
            (down.getY()-draft.outer.getY())/scale))return false;
        // A raw Send gesture can arrive in the same loop as the final IME edit.
        ((PanelEdit)editor).flushComposer();
        return true;
    }
    void abandon(){
        synchronized(lock){transaction++;queued=null;accepted.clear();}
        clear();
    }
    void clear(){
        for(Layer layer:active.values())removeView(layer.outer);
        finishIme();active.clear();inboxList=null;composeCutout.rewind();status="{}";
    }
    void destroy(){finishPointer();destroyed=true;abandon();removeAllViews();}
    private boolean reference;
    private volatile int referenceFrame;
    private int request;
    void reference(boolean enabled){
        int seq=++request;referenceFrame=0;
        web.evaluateJavascript("window.panelClient.reference("+enabled+")",result->{
            if(destroyed||seq!=request||!"true".equals(result))return;
            web.postVisualStateCallback(seq,new WebView.VisualStateCallback(){
                @Override public void onComplete(long id){
                    if(destroyed||seq!=request)return;
                    reference=enabled;
                    for(Layer l:active.values())l.outer.setAlpha(enabled?0:1);
                    web.invalidate();
                    postOnAnimation(()->postOnAnimation(()->{
                        if(seq==request)referenceFrame=enabled?1:-1;
                    }));
                }
            });
        });
    }
    @Override protected void onLayout(boolean changed,int l,int t,int r,int b){
        super.onLayout(changed,l,t,r,b);
        for(Layer layer:active.values())if(layer.scroll!=null){
            geometry="["+layer.scroll.getHeight()+","+layer.content.getHeight()+","+layer.scroll.getScrollY()+","+layer.buttons.size()+","+(layer.artwork==null?0:layer.artwork.getHeight())+","+layer.primitives+"]";
        }
    }
    String stats(){
        String s=status;
        return s.equals("{}")?s:s.substring(0,s.length()-1)+",\"imeMoves\":"+imeMoves+",\"imePeakUs\":"+imePeakUs+",\"geometry\":"+geometry+",\"referenceFrame\":"+referenceFrame+"}";
    }
    private LayoutParams place(RectF b){
        int x=Math.round(b.left*scale),y=Math.round(b.top*scale);
        LayoutParams p=new LayoutParams(Math.max(1,Math.round(b.right*scale)-x),Math.max(1,Math.round(b.bottom*scale)-y),Gravity.TOP|Gravity.LEFT);
        p.leftMargin=x;p.topMargin=y;return p;
    }
    private static float panelScale(float width,float paintWidth,float density,float layoutWidth){
        // WebView reports an integer CSS width but paints with the actual
        // pixel ratio. Ignore stale widths during rotation or resizing.
        if(paintWidth>0&&Math.abs(width-paintWidth)<density)width=paintWidth;
        return width/layoutWidth;
    }
    private void apply(JSONObject scene)throws JSONException{
        if(scene.getInt("rev")<=revision)return;
        revision=scene.getInt("rev");

        if(getWidth()<1){web.evaluateJavascript("window.panelClient?.refresh()",null);return;}
        float layoutWidth=(float)scene.optDouble("layoutWidth",390);
        if(!Float.isFinite(layoutWidth)||layoutWidth<=0)throw new JSONException("Invalid layout width");
        float ratio=panelScale(getWidth(),(float)scene.optDouble("cssWidthPx",getWidth()),
            getResources().getDisplayMetrics().density,layoutWidth);
        boolean wide=scene.optBoolean("landscape");
        if(ratio!=scale||wide!=landscape){
            finishIme();scale=ratio;landscape=wide;
            // Keep live EditTexts attached so a rotation does not dismiss the
            // keyboard, lose a composing span or roll back a pending edit.
            for(Layer layer:active.values())layer.rescale();
        }
        JSONArray layers=scene.getJSONArray("layers");
        Set<Integer> obsolete=new HashSet<>(active.keySet());
        JSONObject counts=new JSONObject();
        cardKey=-1;inboxList=null;composeCutout.rewind();
        int editCount=0,scrollCount=0,tapCount=0,wheelCount=0;
        for(int i=0;i<layers.length();i++){
            JSONObject spec=layers.getJSONObject(i);int id=spec.getInt("id");
            if("card".equals(spec.optString("kind")))cardKey=id;
            obsolete.remove(id);
            Layer l=active.get(id);
            if(l!=null&&(l.scroll!=null)!=(spec.getDouble("content")>0)){
                removeView(l.outer);l=null;
            }
            if(l==null){
                l=new Layer(spec);active.put(id,l);addView(l.outer);
            }
            if(l.bound!=spec){l.bind(spec);l.bound=spec;}
            if("contacts".equals(spec.optString("kind")))inboxList=l.outer;
            if("compose".equals(spec.optString("kind"))&&spec.has("radius")){
                RectF b=PanelInk.rect(spec.getJSONArray("b"));
                // Cover the antialiased edge as well as the solid fill.
                float r=(float)spec.getDouble("radius")*scale+.5f;
                composeCutout.addRoundRect(b.left*scale-.5f,b.top*scale-.5f,
                    b.right*scale+.5f,b.bottom*scale+.5f,r,r,Path.Direction.CW);
            }
            l.outer.setAlpha(reference?0:1);
            if(l.scroll!=null)scrollCount++;
            counts.put(spec.getString("kind"),true);
            editCount+=l.fields.size();wheelCount+=l.wheels.size();
            tapCount+=spec.getJSONArray("taps").length();
        }
        for(int id:obsolete){
            Layer gone=active.remove(id);
            if(gone==movingHistory||movingFields.contains(gone))finishIme();
            removeView(gone.outer);
        }
        // Layers may become available after an SVG finishes decoding.
        // Once a layer is out of order, move its entire suffix. Moving
        // just a mismatched view can strand Compose underneath the inbox.
        boolean reorder=false;
        for(int i=0;i<layers.length();i++){
            View v=active.get(layers.getJSONObject(i).getInt("id")).outer;
            if(indexOfChild(v)!=i+1)reorder=true;
            if(reorder)v.bringToFront();
        }
        status=counts.put("scrolls",scrollCount).put("inputs",editCount).put("buttons",tapCount).put("wheels",wheelCount).toString();
    }
    private final class Layer {
        final int key;
        final FrameLayout content;
        final ScrollView scroll;
        final View outer;
        final SparseArray<PanelEdit> fields=new SparseArray<>();
        final SparseArray<PanelWheel> wheels=new SparseArray<>();
        final ArrayList<View> buttons=new ArrayList<>();
        private String signature="";
        private int top=-1;
        private View artwork;
        private int primitives;
        private JSONObject bound;
        private RectF sendHit;
        Layer(JSONObject spec)throws JSONException{
            key=spec.getInt("id");content="history".equals(spec.optString("kind"))?
                new HistorySurface(getContext()):new FrameLayout(getContext());
            if(spec.getDouble("content")>0){
                scroll=new ScrollView(getContext());scroll.setVerticalScrollBarEnabled(false);
                scroll.setDescendantFocusability(FOCUS_BEFORE_DESCENDANTS);
                scroll.setFillViewport(true);scroll.setClipToPadding(true);
                scroll.setVerticalFadingEdgeEnabled(!"history".equals(spec.optString("kind")));
                scroll.setFadingEdgeLength(Math.round(12*scale));
                scroll.setOnScrollChangeListener((v,x,y,ox,oy)->{
                    if(active.get(key)!=this)return;
                    if(movingHistory==Layer.this||top==y)return; // do not echo a programmatic scroll to its source
                    top=y;event(key,"scroll",y/scale);
                });
                scroll.addView(content);outer=scroll;
            }else{scroll=null;outer=content;}
        }
        void rescale(){
            bound=null;signature="";top=-1;
            if(scroll!=null)scroll.setFadingEdgeLength(Math.round(12*scale));
            for(int j=0;j<wheels.size();j++)content.removeView(wheels.valueAt(j));
            wheels.clear();
        }
        void bind(JSONObject spec)throws JSONException{
            sendHit=spec.has("sendHit")?PanelInk.rect(spec.getJSONArray("sendHit")):null;
            LayoutParams p=place(PanelInk.rect(spec.getJSONArray("b")));
            LayoutParams old=(LayoutParams)outer.getLayoutParams();
            // A delayed focus echo must not reset the current IME position.
            // Reconcile bounds on the final inset, keeping live edits below.
            boolean tracked=movingHistory==this||movingFields.contains(this);
            if(tracked){p.topMargin=old.topMargin;p.height=old.height;}
            if(old.width!=p.width||old.height!=p.height)outer.setLayoutParams(p);
            else if(old.topMargin!=p.topMargin||old.leftMargin!=p.leftMargin){
                // Keep the editor and buttons out of the measure path for
                // translation-only changes. Retain margins for future layouts.
                old.topMargin=p.topMargin;old.leftMargin=p.leftMargin;
                outer.offsetTopAndBottom(p.topMargin-outer.getTop());
                outer.offsetLeftAndRight(p.leftMargin-outer.getLeft());
            }
            if(scroll!=null){
                int height=Math.max(p.height,Math.round(scale*(float)spec.getDouble("content")));
                if(content.getMinimumHeight()!=height){
                    content.setMinimumHeight(height);content.setLayoutParams(new LayoutParams(-1,height));
                }
                int y=tracked?top:Math.round(scale*(float)spec.getDouble("top"));
                if(top<0||Math.abs(top-y)>Math.ceil(scale*1.5)){
                    top=y;
                    final ViewTreeObserver tree=scroll.getViewTreeObserver();
                    tree.addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener(){
                        public boolean onPreDraw(){
                            if(tree.isAlive())tree.removeOnPreDrawListener(this);
                            if(active.get(key)==Layer.this&&top==y)scroll.scrollTo(0,y);
                            return true;
                        }
                    });
                }
            }
            JSONArray display=spec.getJSONArray("paint"),taps=spec.getJSONArray("taps");
            // Resizing for the IME should never serialize or reconstruct an
            // entire conversation on the UI thread.
            if(scroll!=null&&bound!=null&&bound.optJSONArray("paint")==display&&
                bound.optJSONArray("taps")==taps&&artwork!=null&&
                artwork.getLayoutParams().height==content.getMinimumHeight())return;
            String sig=display.toString();
            int inkHeight=scroll==null?-1:content.getMinimumHeight();
            if(!signature.equals(sig)||artwork==null||artwork.getLayoutParams().height!=inkHeight){
                primitives=display.length();
                signature=sig;if(artwork!=null)content.removeView(artwork);
                artwork=art.content(getContext(),display,scale);content.addView(artwork,0,new LayoutParams(-1,inkHeight));
            }
            // A countdown changes the accessible label every second. Keep
            // the same hit surface and ripple throughout a press or drag.
            // Keep pressed controls, accessibility focus and ripple state on
            // surviving rows. Never repurpose one message's handler for another.
            boolean changed=taps.length()!=buttons.size();
            for(int j=0;!changed&&j<taps.length();j++){
                View b=buttons.get(j);
                JSONObject t=taps.getJSONObject(j);
                changed=!b.getTag().equals(t.getInt("id"))||b.isLongClickable()!=t.optBoolean("hold");
            }
            if(changed){
                int[] before=new int[buttons.size()],after=new int[taps.length()];
                for(int j=0;j<before.length;j++){
                    View b=buttons.get(j);
                    before[j]=TapSlots.token((Integer)b.getTag(),b.isLongClickable());
                }
                for(int j=0;j<after.length;j++){
                    JSONObject t=taps.getJSONObject(j);
                    after[j]=TapSlots.token(t.getInt("id"),t.optBoolean("hold"));
                }
                TapSlots plan=new TapSlots(before,after);
                for(int j=before.length-1;j>=0;j--)if(!plan.retained[j])content.removeViewAt(1+j);
                ArrayList<View> next=new ArrayList<>(after.length);
                for(int source:plan.previous)next.add(source<0?null:buttons.get(source));
                buttons.clear();buttons.addAll(next);
            }
            for(int j=0;j<taps.length();j++){
                JSONObject t=taps.getJSONObject(j);
                View button=buttons.get(j);
                if(button==null){
                    int id=t.getInt("id");
                    Button b=new Button(getContext(),null,0);
                    b.setMinimumWidth(0);b.setMinimumHeight(0);b.setPadding(0,0,0,0);b.setStateListAnimator(null);
                    GradientDrawable mask=new GradientDrawable();mask.setColor(Color.WHITE);mask.setCornerRadius(18*scale);
                    b.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x36aeffff),null,mask));
                    if(t.optBoolean("hold")&&(t.has("bubble")||"contacts".equals(spec.optString("kind"))))
                        b.setOnTouchListener(new HorizontalSwipe(id,content instanceof HistorySurface?
                            (HistorySurface)content:null,t.optInt("bubble")));
                    boolean send="send".equals(spec.optString("kind"));
                    b.setTag(id);b.setOnClickListener(v->{
                        // Preserve the IME's last committed character even if the
                        // coalesced edit callback is queued behind the click.
                        if(send){
                            View editor=NativePanels.this.findFocus();
                            if(editor instanceof PanelEdit)((PanelEdit)editor).flushComposer();
                        }
                        event(id,"tap",0);
                    });
                    // Let Android use the system long-press timeout, accessibility
                    // action and touch slop. ScrollView cancels the press on drag.
                    if(t.optBoolean("hold"))b.setOnLongClickListener(v->{
                        if(active.get(key)==this&&v.isAttachedToWindow())event(id,"hold",0);
                        return true; // consume release, including on a media button
                    });
                    else b.setLongClickable(false);
                    buttons.set(j,b);button=b;content.addView(b,1+j);
                }else if(changed&&content.getChildAt(1+j)!=button){
                    content.removeView(button);content.addView(button,1+j);
                }
                String label=t.optString("label");
                if(!label.equals(button.getContentDescription()))button.setContentDescription(label);
                button.setSelected(t.optBoolean("checked",false));
                position(button,t);
            }
            JSONArray a=spec.getJSONArray("edit");
            for(int j=fields.size()-1;j>=0;j--)if(!has(a,fields.keyAt(j))){content.removeView(fields.valueAt(j));fields.removeAt(j);}
            for(int j=0;j<a.length();j++){
                JSONObject o=a.getJSONObject(j);int id=o.getInt("id");
                PanelEdit field=fields.get(id);
                if(field==null){field=new PanelEdit(getContext(),NativePanels.this,o,scale);fields.put(id,field);content.addView(field);}
                position(field,o);field.sync(o,scale);
            }
            JSONArray dials=spec.getJSONArray("dials");
            for(int j=wheels.size()-1;j>=0;j--)if(!has(dials,wheels.keyAt(j))){content.removeView(wheels.valueAt(j));wheels.removeAt(j);}
            for(int j=0;j<dials.length();j++){
                JSONObject o=dials.getJSONObject(j);int id=o.getInt("id");
                PanelWheel wheel=wheels.get(id);
                if(wheel==null){
                    wheel=new PanelWheel(getContext(),art,o,scale,value->{
                        PanelWheel current=wheels.get(id);
                        if(!destroyed&&current!=null)web.evaluateJavascript("window.panelClient?.action("+id+",'dial',"+value+","+current.pending()+")",null);
                    });
                    wheels.put(id,wheel);content.addView(wheel);
                }
                position(wheel,o);wheel.sync(o.getInt("value"),o.optInt("v"));
            }
        }
        void position(View view,JSONObject data)throws JSONException{
            LayoutParams next=place(PanelInk.rect(data.getJSONArray("b")));
            LayoutParams old=(LayoutParams)view.getLayoutParams();
            if(old.width!=next.width||old.height!=next.height||old.leftMargin!=next.leftMargin||old.topMargin!=next.topMargin)
                view.setLayoutParams(next);
        }
        boolean has(JSONArray a,int id)throws JSONException{
            for(int j=0;j<a.length();j++)if(a.getJSONObject(j).getInt("id")==id)return true;
            return false;
        }
    }
}
