package io.akeyo.genie.qa;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.*;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore.Images.Media;
import android.util.Base64;
import android.util.Size;
import android.webkit.WebView;
import java.io.*;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Local, short-lived screenshot suggestion. The renderer gets a tiny preview and
 * an opaque one-use handle. A real tap hands the selected file to the normal
 * attachment review path. No paths, photos or contact IDs are stored here. */
final class ChatScreenshots {
    static final int PERMISSION=644;
    static final String MIME="application/x-genie-screenshot-";
    private static final long LIFE=90_000L;
    private static final String IMAGES=Build.VERSION.SDK_INT>=33?
        Manifest.permission.READ_MEDIA_IMAGES:Manifest.permission.READ_EXTERNAL_STORAGE;
    private static final Uri COLLECTION=Media.EXTERNAL_CONTENT_URI;
    private final GenieChat host;
    private final WebView web;
    private final BooleanSupplier thread;
    private final ContentResolver resolver;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ThreadPoolExecutor worker=new ThreadPoolExecutor(0,1,15,TimeUnit.SECONDS,new LinkedBlockingQueue<>());
    private String room="",id="";
    private Shot offer;
    private long expires,cutoff;
    private boolean closed,reading,again;
    private CancellationSignal session;
    private Runnable unregister;
    private final Runnable refresh=this::refresh;

    ChatScreenshots(GenieChat host,WebView web,BooleanSupplier thread){
        this.host=host;this.web=web;this.thread=thread;
        resolver=host.getContentResolver();
    }
    boolean access(){return host.checkSelfPermission(IMAGES)==PackageManager.PERMISSION_GRANTED;}
    void request(){
        if(!access()&&!closed&&host.consumeSmsGesture()){
            // Android 14's selected-photos grant does not cover future screenshots.
            String[] permissions=Build.VERSION.SDK_INT>=34?
                new String[]{IMAGES,Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}:new String[]{IMAGES};
            try{host.requestPermissions(permissions,PERMISSION);return;}
            catch(RuntimeException unavailable){}
        }
        permissionChanged();
    }
    void permissionChanged(){
        if(!closed)web.evaluateJavascript("window.dispatchEvent(new Event('genieScreenshotAccess'))",null);
    }
    void watch(String next){
        if(closed)return;
        if(next==null||next.length()>64||!next.matches("[a-z0-9]*"))next="";
        if(!room.equals(next)){
            pause();
            if(!room.isEmpty())cutoff=System.currentTimeMillis();
            clear();room=next;
        }
        update();
    }
    private boolean current(CancellationSignal token){
        return !closed&&session==token&&token!=null&&thread.getAsBoolean();
    }
    void update(){
        if(closed||room.isEmpty()||!thread.getAsBoolean()){pause();return;}
        if(session!=null)return;
        CancellationSignal token=session=new CancellationSignal();
        if(access()){
            ContentObserver observer=new ContentObserver(main){
                @Override public void onChange(boolean self){
                    if(current(token)&&!main.hasCallbacks(refresh))main.postDelayed(refresh,150);
                }
            };
            try{
                resolver.registerContentObserver(COLLECTION,true,observer);
                unregister=()->resolver.unregisterContentObserver(observer);
                main.postDelayed(refresh,120);
                return;
            }catch(RuntimeException unavailable){}
        }
        // Use exactly one source per session. Without library access Android
        // reports only that this activity was captured. No bytes are accessible.
        if(Build.VERSION.SDK_INT>=34)try{
            unregister=Capture.listen(host,()->{
                if(current(token))show(null,"",System.currentTimeMillis());
            });
        }catch(RuntimeException unavailable){}
    }
    private static final class Capture {
        static Runnable listen(Activity host,Runnable action){
            Activity.ScreenCaptureCallback callback=action::run;
            host.registerScreenCaptureCallback(host.getMainExecutor(),callback);
            return ()->host.unregisterScreenCaptureCallback(callback);
        }
    }
    void pause(){
        if(session!=null)session.cancel();
        session=null;reading=again=false;
        main.removeCallbacks(refresh);
        if(unregister!=null)try{unregister.run();}catch(RuntimeException ignored){}
        unregister=null;
    }
    void destroy(){closed=true;pause();clear();worker.shutdownNow();}
    private void clear(){
        id="";offer=null;expires=0;
    }
    void dismiss(String key){
        if(!id.isEmpty()&&id.equals(key)){
            cutoff=System.currentTimeMillis();
            clear();
        }
    }
    private void show(Shot shot,String thumbnail,long created){
        if(created<=cutoff||created+LIFE<=System.currentTimeMillis())return;
        id=UUID.randomUUID().toString().replace("-","");
        offer=shot;expires=created+LIFE;
        // Only validated ASCII identifiers and unwrapped Base64 enter this event.
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('genieScreenshot',{detail:{room:'"+room+
            "',id:'"+id+"',expires:"+expires+",mime:'"+(shot==null?"":shot.type)+"',thumbnail:'"+thumbnail+"'}}))",null);
    }
    private void refresh(){
        CancellationSignal token=session;
        if(!current(token))return;
        if(reading){again=true;return;}
        reading=true;
        long after=cutoff;
        Shot previous=offer;
        worker.execute(()->{
            Shot found=null;
            String thumbnail="";
            try{
                Shot shot=lookup(COLLECTION,token);
                if(shot!=null&&shot.created>after&&!shot.same(previous)){
                    thumbnail=preview(shot.uri,token);
                    found=shot;
                }
            }catch(IOException|RuntimeException unavailable){}
            Shot next=found;
            String image=thumbnail;
            main.post(()->{
                if(session!=token)return;
                reading=false;
                if(next!=null&&current(token)&&access())show(next,image,next.created);
                if(again){again=false;main.postDelayed(refresh,150);}
            });
        });
    }
    // Re-check the same row after a physical tap, including metadata and age.
    // Never accept a URI from script or switch to a newer photo automatically.
    void pick(String key,Consumer<Uri> done){
        CancellationSignal token=session;
        Shot shot=offer;
        if(shot==null||!id.equals(key)||!current(token)||System.currentTimeMillis()>=expires||
                !access()||!host.consumeSmsGesture()){done.accept(null);return;}
        dismiss(key);
        worker.execute(()->{
            Uri selected=null;
            try{if(shot.same(lookup(shot.uri,token)))selected=shot.uri;}
            catch(RuntimeException unavailable){}
            Uri result=selected;
            main.post(()->done.accept(current(token)&&access()&&System.currentTimeMillis()<shot.created+LIFE?result:null));
        });
    }
    private static final class Shot {
        final Uri uri;
        final long created,modified,bytes;
        final String type;
        Shot(Cursor c){
            uri=ContentUris.withAppendedId(COLLECTION,c.getLong(0));
            created=c.getLong(1)>0?c.getLong(1):c.getLong(2)*1000L;
            modified=c.getLong(3);bytes=c.getLong(4);type=c.getString(5);
        }
        boolean same(Shot other){
            return other!=null&&uri.equals(other.uri)&&created==other.created&&modified==other.modified&&
                bytes==other.bytes&&type.equals(other.type);
        }
    }
    private Shot lookup(Uri uri,CancellationSignal cancel){
        cancel.throwIfCanceled();
        long now=System.currentTimeMillis();
        String[] fields={Media._ID,Media.DATE_TAKEN,Media.DATE_ADDED,Media.DATE_MODIFIED,Media.SIZE,Media.MIME_TYPE};
        Bundle args=new Bundle();
        args.putString(ContentResolver.QUERY_ARG_SQL_SELECTION,
            "date_added BETWEEN ? AND ? AND is_pending=0 AND _size>0 AND mime_type IN ('image/jpeg','image/png','image/webp')"+
            " AND (bucket_display_name LIKE 'Screenshots' OR bucket_display_name IN ('Screen captures','צילום מסך','צילומי מסך')"+
            " OR ((relative_path LIKE 'Pictures/%' OR relative_path LIKE 'DCIM/%') AND _display_name LIKE 'Screenshot%'))");
        args.putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS,
            new String[]{Long.toString((now-LIFE)/1000),Long.toString(now/1000)});
        args.putString(ContentResolver.QUERY_ARG_SQL_SORT_ORDER,"date_added DESC, _id DESC");
        args.putInt(ContentResolver.QUERY_ARG_LIMIT,1);
        try(Cursor c=resolver.query(uri,fields,args,cancel)){
            if(c==null||!c.moveToFirst())return null;
            Shot shot=new Shot(c);
            // Some providers ignore selection arguments. Refuse an unknown
            // type even if the row was returned by the image collection.
            if(!("image/png".equals(shot.type)||"image/jpeg".equals(shot.type)||"image/webp".equals(shot.type)))return null;
            return shot.bytes>0&&shot.created>now-LIFE&&shot.created<=now?shot:null;
        }
    }
    private String preview(Uri uri,CancellationSignal cancel)throws IOException{
        Bitmap bitmap=resolver.loadThumbnail(uri,new Size(128,128),cancel);
        Bitmap scaled=bitmap;
        try{
            // Providers sample to the shorter edge, particularly for tall
            // screenshots. Preserve the whole frame within a small bounding box.
            int width=bitmap.getWidth(),height=bitmap.getHeight();
            float scale=128f/Math.max(width,height);
            if(scale<1)scaled=Bitmap.createScaledBitmap(bitmap,Math.max(1,Math.round(width*scale)),
                Math.max(1,Math.round(height*scale)),true);
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            if(!scaled.compress(Bitmap.CompressFormat.JPEG,85,bytes)||bytes.size()>48*1024)throw new IOException();
            return "data:image/jpeg;base64,"+Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP);
        }finally{if(scaled!=bitmap)scaled.recycle();bitmap.recycle();}
    }
}
