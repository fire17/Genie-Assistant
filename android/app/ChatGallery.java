package io.akeyo.genie.qa;

import android.Manifest;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Size;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.json.*;

/** Foreground chat only. Query one page at a time and decode thumbnails only
 * when requested by visible tiles. Original files use WebView's file chooser
 * after a real tap, one-use MIME ticket and a fresh MediaStore row check. */
final class ChatGallery {
    static final int PERMISSION=645;
    static final String PREFIX="https://appassets.androidplatform.net/genie-gallery/";
    static final String MIME="application/x-genie-gallery-";
    private static final Uri FILES=MediaStore.Files.getContentUri("external");
    private static final int PAGE=36;
    private static final String[] PROJECTION=Build.VERSION.SDK_INT>=30?
            new String[]{"_id","date_added","date_modified","_size","mime_type","duration","generation_modified"}:
            new String[]{"_id","date_added","date_modified","_size","mime_type","duration"};
    private static final String VISIBLE="is_pending=0 AND _size>0"+
        (Build.VERSION.SDK_INT>=30?" AND is_trashed=0":"");
    private final GenieChat host;
    private final WebView web;
    private final BooleanSupplier thread;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ThreadPoolExecutor worker=new ThreadPoolExecutor(0,1,10,TimeUnit.SECONDS,new ArrayBlockingQueue<>(4));
    private final Semaphore thumbnails=new Semaphore(2);
    private volatile Session session;
    private boolean destroyed,refresh;
    private static final class Session {
        final CancellationSignal signal=new CancellationSignal();
        volatile GalleryTicket tickets;
        final AtomicReference<Offer> offer=new AtomicReference<>();
    }
    private static final class Offer {
        final String token=UUID.randomUUID().toString().replace("-","");
        final String selection;
        Offer(String selection){this.selection=selection;}
    }
    ChatGallery(GenieChat host,WebView web,BooleanSupplier thread){
        this.host=host;this.web=web;this.thread=thread;
    }
    private boolean granted(String permission){
        return host.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    private String access(){
        if(Build.VERSION.SDK_INT<33)return granted(Manifest.permission.READ_EXTERNAL_STORAGE)?"all":"none";
        boolean images=granted(Manifest.permission.READ_MEDIA_IMAGES),video=granted(Manifest.permission.READ_MEDIA_VIDEO);
        if(images&&video)return "all";
        if(Build.VERSION.SDK_INT>=34&&granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED))return "selected";
        return images?"images":video?"videos":"none";
    }
    void request(){
        if(destroyed||!thread.getAsBoolean()||!host.consumeSmsGesture())return;
        if(!"all".equals(access()))try{
            String[] permissions=Build.VERSION.SDK_INT>=34?
                new String[]{Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VIDEO,
                        Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}:
                Build.VERSION.SDK_INT==33?new String[]{Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_VIDEO}:
                new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
            host.requestPermissions(permissions,PERMISSION);
            return;
        }catch(RuntimeException unavailable){}
        permissionChanged();
    }
    void permissionChanged(){close();refresh=true;resume();}
    void resume(){
        if(!destroyed&&refresh&&thread.getAsBoolean()){
            refresh=false;
            web.evaluateJavascript("window.dispatchEvent(new Event('genieGalleryAccess'))",null);
        }
    }
    void pause(){if(session!=null){close();refresh=true;}}
    void close(){
        refresh=false;
        Session old=session;session=null;
        if(old!=null){old.offer.set(null);old.signal.cancel();}
    }
    void destroy(){destroyed=true;close();worker.shutdownNow();}

    private static GalleryTicket.Row row(Cursor c){
        return new GalleryTicket.Row(c.getLong(0),c.getLong(1),c.getLong(2),c.getLong(3),
                Build.VERSION.SDK_INT>=30?c.getLong(6):0,c.getString(4));
    }
    private static Uri uri(GalleryTicket.Row row){
        return ContentUris.withAppendedId(row.video()?MediaStore.Video.Media.EXTERNAL_CONTENT_URI:
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,row.id);
    }
    private static boolean allows(String grant,boolean video){
        return "all".equals(grant)||"selected".equals(grant)||(video?"videos":"images").equals(grant);
    }
    private String query(Session s,int ticket,String filter,String cursor)throws Exception{
        s.signal.throwIfCanceled();
        String grant=access();
        JSONObject page=new JSONObject().put("ticket",ticket).put("access",grant).put("next","");
        JSONArray items=new JSONArray();page.put("items",items);
        boolean photos=allows(grant,false)&&!"videos".equals(filter);
        boolean videos=allows(grant,true)&&!"screenshots".equals(filter);
        if(!photos&&!videos)return page.toString();
        String image="(media_type=1 AND mime_type IN ('image/jpeg','image/png','image/webp'))";
        String video="(media_type=3 AND mime_type='video/mp4')";
        String condition=VISIBLE+" AND ("+(photos&&videos?image+" OR "+video:photos?image:video)+")";
        if("camera".equals(filter))condition+=" AND (bucket_display_name LIKE 'Camera' OR relative_path LIKE 'DCIM/Camera/%')";
        if("screenshots".equals(filter))condition+=" AND (bucket_display_name LIKE 'Screenshots' OR "+
                "bucket_display_name IN ('Screen captures','צילום מסך','צילומי מסך') OR _display_name LIKE 'Screenshot%')";
        Bundle args=new Bundle();
        if(s.tickets==null)s.tickets=new GalleryTicket();
        if(cursor!=null&&!cursor.isEmpty()){
            GalleryTicket.Row last=s.tickets.open(cursor);
            condition+=" AND (date_added<? OR (date_added=? AND _id<?))";
            args.putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS,
                new String[]{Long.toString(last.added),Long.toString(last.added),Long.toString(last.id)});
        }
        args.putString(ContentResolver.QUERY_ARG_SQL_SELECTION,condition);
        args.putString(ContentResolver.QUERY_ARG_SQL_SORT_ORDER,"date_added DESC, _id DESC");
        args.putInt(ContentResolver.QUERY_ARG_LIMIT,PAGE+1);
        try(Cursor c=host.getContentResolver().query(FILES,PROJECTION,args,s.signal)){
            if(c==null)throw new IOException();
            String next="";
            while(c.moveToNext()){
                s.signal.throwIfCanceled();
                if(items.length()==PAGE){page.put("next",next);break;}
                GalleryTicket.Row row=row(c);
                if(row.video()?!videos:!photos)throw new IOException();
                next=s.tickets.seal(row);
                items.put(new JSONObject().put("id",next).put("key",s.tickets.key(row))
                    .put("video",row.video()).put("mime",row.mime)
                    .put("seconds",row.video()?Math.max(0,Math.round(c.getLong(5)/1000.0)):0)
                    .put("thumb",PREFIX+next));
            }
        }
        return page.toString();
    }
    private void report(Session s,int ticket,String json){
        if(destroyed||session!=s||!thread.getAsBoolean())return;
        if(json==null)json="{\"ticket\":"+ticket+",\"items\":[],\"next\":\"\",\"access\":\""+access()+"\",\"error\":\"unavailable\"}";
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('genieGalleryPage',{detail:"+json+"}))",null);
    }
    void page(int ticket,String filter,String cursor){
        if(destroyed||!thread.getAsBoolean())return;
        if(session==null)session=new Session();
        Session s=session;
        if(!Arrays.asList("recent","camera","videos","screenshots").contains(filter)||cursor!=null&&cursor.length()>160){
            report(s,ticket,null);return;
        }
        try{
            worker.execute(()->{
                try{
                    String result=query(s,ticket,filter,cursor);
                    main.post(()->report(s,ticket,result));
                }catch(Exception missing){main.post(()->report(s,ticket,null));}
            });
        }catch(RejectedExecutionException busy){report(s,ticket,null);}
    }

    // Called on Chromium's resource thread. Avoid a gallery-sized bitmap cache.
    WebResourceResponse thumbnail(WebResourceRequest request){
        Session s=session;
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, no-store");
        headers.put("Cross-Origin-Resource-Policy","same-origin");
        headers.put("X-Content-Type-Options","nosniff");
        try{
            if(s==null||s.tickets==null||!"GET".equals(request.getMethod()))throw new IOException();
            GalleryTicket.Row row=s.tickets.open(request.getUrl().toString().substring(PREFIX.length()));
            thumbnails.acquire();
            try{
                s.signal.throwIfCanceled();
                if(!allows(access(),row.video()))throw new IOException();
                Bitmap bitmap=host.getContentResolver().loadThumbnail(uri(row),new Size(192,192),s.signal);
                Bitmap scaled=bitmap;
                try{
                    int w=bitmap.getWidth(),h=bitmap.getHeight();
                    float ratio=256f/Math.max(w,h);
                    if(ratio<1)scaled=Bitmap.createScaledBitmap(bitmap,Math.max(1,Math.round(w*ratio)),
                            Math.max(1,Math.round(h*ratio)),true);
                    ByteArrayOutputStream data=new ByteArrayOutputStream();
                    if(!scaled.compress(Bitmap.CompressFormat.JPEG,83,data)||session!=s)throw new IOException();
                    return new WebResourceResponse("image/jpeg",null,200,"OK",headers,new ByteArrayInputStream(data.toByteArray()));
                }finally{if(scaled!=bitmap)scaled.recycle();bitmap.recycle();}
            }finally{thumbnails.release();}
        }catch(Exception unavailable){
            return new WebResourceResponse("text/plain","utf-8",404,"Not Found",headers,new ByteArrayInputStream(new byte[0]));
        }
    }
    // Runs on the JS interface thread. Do not inspect content or the UI here.
    String prepare(String json){
        Session s=session;
        if(s==null||s.tickets==null||json==null||json.length()<4||json.length()>2*1024*1024)return "";
        Offer offer=new Offer(json);
        String token=offer.token;
        AtomicReference<Offer> slot=s.offer;
        slot.set(offer);
        if(session!=s){slot.compareAndSet(offer,null);return "";}
        // The timeout retains only the token. The selection can be released
        // immediately on handoff and old timers cannot clear a newer request.
        main.postDelayed(()->{
            Offer current=slot.get();
            if(current!=null&&token.equals(current.token))slot.compareAndSet(current,null);
        },1500);
        return MIME+token;
    }
    private Uri[] resolve(Session s,Offer offer)throws Exception{
        JSONArray choices=new JSONArray(offer.selection);
        if(choices.length()==0)throw new IOException();
        Uri[] uris=new Uri[choices.length()];
        Set<Long> ids=new HashSet<>();
        String grant=access();
        // Validate in bounded groups to avoid a provider round trip for each tile.
        // A missing, modified, duplicated or inaccessible file rejects the whole
        // group, so no caption can silently move to a different picture.
        for(int first=0;first<uris.length;first+=PAGE){
            s.signal.throwIfCanceled();
            Map<Long,GalleryTicket.Row> expected=new HashMap<>();
            String[] args=new String[Math.min(PAGE,uris.length-first)];
            StringBuilder sql=new StringBuilder(VISIBLE+" AND _id IN (");
            for(int i=0;i<args.length;i++){
                GalleryTicket.Row original=s.tickets.open(choices.getString(first+i));
                if(!ids.add(original.id)||!allows(grant,original.video()))throw new IOException();
                expected.put(original.id,original);
                uris[first+i]=uri(original);
                args[i]=Long.toString(original.id);sql.append(i==0?"?":",?");
            }
            try(Cursor c=host.getContentResolver().query(FILES,PROJECTION,sql.append(')').toString(),args,null,s.signal)){
                if(c==null)throw new IOException();
                while(c.moveToNext()){
                    GalleryTicket.Row actual=row(c);
                    if(!actual.same(expected.remove(actual.id)))throw new IOException();
                }
            }
            if(!expected.isEmpty())throw new IOException();
        }
        return uris;
    }
    void pick(String mime,Consumer<Uri[]> done){
        Session s=session;
        Offer offer=s==null?null:s.offer.getAndSet(null);
        if(offer==null||!mime.equals(MIME+offer.token)||!thread.getAsBoolean()||!host.consumeSmsGesture()){
            done.accept(null);return;
        }
        try{
            worker.execute(()->{
                Uri[] selected;
                try{selected=resolve(s,offer);}catch(Exception unavailable){selected=null;}
                Uri[] result=selected;
                main.post(()->done.accept(session==s&&!destroyed&&thread.getAsBoolean()?result:null));
            });
        }catch(RejectedExecutionException busy){done.accept(null);}
    }
}
