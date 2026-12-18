package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.widget.*;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Locale;
import java.util.function.BooleanSupplier;
import okhttp3.*;
import org.json.JSONObject;

/** Drive results stay native. Only a foreground tap on a preview or save
 * option can start content authorization. No URLs from file metadata. */
final class WorkspaceFiles {
    interface Read {void request(JSONObject file,String format);}
    static final class TooLarge extends IOException {}
    private static final int LIMIT=10_000_000, TEXT_LIMIT=512*1024;
    private static final String GOOGLE="application/vnd.google-apps.";
    private static final String OFFICE="application/vnd.openxmlformats-officedocument.";
    private static final String PREVIEW="preview";
    private enum Type {
        PDF("application/pdf"),DOCX(OFFICE+"wordprocessingml.document"),
        XLSX(OFFICE+"spreadsheetml.sheet"),PPTX(OFFICE+"presentationml.presentation"),
        TXT("text/plain"),CSV("text/csv"),JPG("image/jpeg"),PNG("image/png"),WEBP("image/webp"),
        MP3("audio/mpeg"),M4A("audio/mp4"),WAV("audio/wav"),OGG("audio/ogg"),
        MP4("video/mp4"),WEBM("video/webm");
        final String mime;
        Type(String mime){this.mime=mime;}
        boolean image(){return mime.startsWith("image/");}
        boolean text(){return mime.startsWith("text/");}
        String extension(){return "."+name().toLowerCase(Locale.ROOT);}
    }
    private static final class File {
        final String id,title,editor;
        final Type preview,save;
        final boolean downloadable;
        final long size;
        File(JSONObject item){
            id=item.optString("id","");
            if(!(item.opt("id") instanceof String)||!id.matches("[A-Za-z0-9_-]{1,256}"))throw new IllegalArgumentException();
            String clean=item.optString("name","").replaceAll("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}/\\\\]"," ").trim();
            title=clean.isEmpty()?"Drive":clean.substring(0,Math.min(clean.length(),80));
            JSONObject caps=item.optJSONObject("capabilities");
            downloadable=caps!=null&&Boolean.TRUE.equals(caps.opt("canDownload"));
            size=item.optLong("size",-1);
            String mime=item.optString("mimeType","");
            switch(mime){
                case GOOGLE+"document":editor="document";preview=Type.TXT;save=Type.DOCX;break;
                case GOOGLE+"spreadsheet":editor="spreadsheets";preview=Type.CSV;save=Type.XLSX;break;
                case GOOGLE+"presentation":editor="presentation";preview=Type.TXT;save=Type.PPTX;break;
                default:
                    editor=null;
                    Type blob=null;
                    for(Type t:Type.values())if(t.mime.equals(mime))blob=t;
                    save=blob;preview=blob!=null&&(blob.text()||blob.image())?blob:null;
            }
        }
        String original(){
            return editor==null?"https://drive.google.com/open?id="+id:
                "https://docs.google.com/"+editor+"/d/"+id+"/edit";
        }
        String name(Type type){
            String ext=type.extension();
            String base=title.replaceFirst("^\\.+","").replaceAll("[:*?\"<>|]","_").trim();
            if(base.toLowerCase(Locale.ROOT).endsWith(ext))base=base.substring(0,base.length()-ext.length());
            return (base.isEmpty()?"Drive":base)+ext;
        }
    }
    static final class Content {
        final String name,mime,text;
        final byte[] bytes;
        final Bitmap image;
        Content(File file,Type type,byte[] raw,boolean preview)throws IOException{
            name=file.name(type);mime=type.mime;
            bytes=preview?null:raw;
            image=preview&&type.image()?thumbnail(raw):null;
            if(preview&&type.text()){
                String value=new String(raw,StandardCharsets.UTF_8);
                text=value.length()>16000?value.substring(0,16000)+"\n…":value;
            }else text=null;
        }
        private static Bitmap thumbnail(byte[] raw)throws IOException{
            BitmapFactory.Options opts=new BitmapFactory.Options();
            opts.inJustDecodeBounds=true;
            BitmapFactory.decodeByteArray(raw,0,raw.length,opts);
            int longest=Math.max(opts.outWidth,opts.outHeight);
            if(opts.outWidth<=0||opts.outHeight<=0||longest>16384)throw new IOException();
            opts.inJustDecodeBounds=false;
            opts.inSampleSize=1;
            while(longest>1024*opts.inSampleSize)opts.inSampleSize*=2;
            Bitmap bitmap=BitmapFactory.decodeByteArray(raw,0,raw.length,opts);
            if(bitmap==null)throw new IOException();
            return bitmap;
        }
        void clear(){if(bytes!=null)Arrays.fill(bytes,(byte)0);}
    }
    static Content fetch(JSONObject item,String format,String token,OkHttpClient client)throws Exception{
        File file=new File(item);
        boolean preview=PREVIEW.equals(format);
        Type type=preview?file.preview:file.editor!=null&&"PDF".equals(format)?Type.PDF:file.save;
        if(!file.downloadable||type==null||!preview&&!type.name().equals(format))throw new IllegalAccessException();
        if(token==null||token.isEmpty()||client.followRedirects()||client.followSslRedirects()||
            client.retryOnConnectionFailure())throw new SecurityException();
        int limit=preview&&type.text()?TEXT_LIMIT:LIMIT;
        if(file.editor==null&&file.size>limit)throw new TooLarge();
        HttpUrl.Builder url=new HttpUrl.Builder().scheme("https").host("www.googleapis.com")
            .addPathSegments("drive/v3/files").addPathSegment(file.id);
        if(file.editor==null)url.addQueryParameter("alt","media").addQueryParameter("supportsAllDrives","true");
        else url.addPathSegment("export").addQueryParameter("mimeType",type.mime);
        Request request=new Request.Builder().url(url.build()).header("Authorization","Bearer "+token).build();
        try(Response response=client.newCall(request).execute()){
            if(response.code()==401)throw new SecurityException();
            if(response.code()==403)throw new IllegalAccessException();
            ResponseBody body=response.body();
            if(response.code()!=200||body==null)throw new IOException();
            MediaType mime=body.contentType();
            if(mime==null||!type.mime.equals(mime.type()+"/"+mime.subtype()))throw new IOException();
            if(body.contentLength()>limit||body.source().request(limit+1L))throw new TooLarge();
            byte[] raw=body.bytes();
            try{return new Content(file,type,raw,preview);}
            finally{if(preview)Arrays.fill(raw,(byte)0);}
        }
    }

    private final Activity host;
    private final BooleanSupplier ready;
    private AlertDialog dialog;
    private Content pending;
    private Uri destination;
    private int picker=64100;
    WorkspaceFiles(Activity host,BooleanSupplier ready){this.host=host;this.ready=ready;}
    private static String label(String english,String hebrew){
        String language=Locale.getDefault().getLanguage();
        return ("he".equals(language)||"iw".equals(language))?hebrew:english;
    }
    private void error(){Toast.makeText(host,label("Cannot open or save this file","לא ניתן לפתוח או לשמור את הקובץ"),Toast.LENGTH_SHORT).show();}
    private void button(LinearLayout menu,String title,Runnable action){
        Button button=new Button(host);
        button.setText(title);
        button.setOnTouchListener((v,e)->(e.getFlags()&(MotionEvent.FLAG_WINDOW_IS_OBSCURED|
            MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED))!=0);
        button.setOnClickListener(v->{
            if(dialog==null||!dialog.isShowing()||!ready.getAsBoolean()||pending!=null)return;
            pause();
            try{action.run();}catch(RuntimeException failure){error();}
        });
        menu.addView(button);
    }
    private void present(AlertDialog.Builder builder){
        pause();
        dialog=builder.setNegativeButton(android.R.string.cancel,null).create();
        dialog.setOnDismissListener(d->{if(dialog==d)dialog=null;});
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }
    // File identifiers are private. Never offer the link to arbitrary URI handlers.
    private void openOriginal(File file){
        String drive="com.google.android.apps.docs";
        String editor=file.save==Type.DOCX?"docs":file.save==Type.XLSX?"sheets":"slides";
        Intent open=new Intent(Intent.ACTION_VIEW,Uri.parse(file.original())).addCategory(Intent.CATEGORY_BROWSABLE);
        for(String app:new String[]{file.editor==null?null:drive+".editors."+editor,drive,"com.android.chrome"}){
            if(app==null)continue;
            try{host.startActivity(open.setPackage(app));return;}
            catch(android.content.ActivityNotFoundException|SecurityException ignored){}
        }
        error();
    }
    void show(JSONObject item,Read read){
        if(!ready.getAsBoolean()||pending!=null)return;
        File file;
        try{file=new File(item);}catch(IllegalArgumentException invalid){error();return;}
        LinearLayout menu=new LinearLayout(host);
        menu.setOrientation(LinearLayout.VERTICAL);
        button(menu,file.editor==null?label("Open in Drive","פתיחה ב־Drive"):
            label("Open in Google to review or edit","פתיחה ב־Google לעיון או לעריכה"),
            ()->openOriginal(file));
        if(file.downloadable&&file.save!=null&&(file.editor!=null||file.size<=LIMIT)){
            TextView info=new TextView(host);
            info.setText(label("Preview and save request read-only access to your Drive. Saves up to 10 MB.",
                "תצוגה מקדימה ושמירה דורשות גישת קריאה לכל ה־Drive שלך. שמירה עד 10 MB."));
            menu.addView(info);
            if(file.preview!=null&&(!file.preview.text()||file.editor!=null||file.size<=TEXT_LIMIT))
                button(menu,file.save==Type.XLSX?label("Preview first sheet (CSV)","תצוגת הגיליון הראשון (CSV)"):
                    label("Preview","תצוגה מקדימה"),()->read.request(item,PREVIEW));
            if(file.editor!=null)button(menu,label("Save PDF","שמירת PDF"),()->read.request(item,"PDF"));
            button(menu,label("Save ","שמירת ")+file.save.name(),()->read.request(item,file.save.name()));
        }
        ScrollView scroll=new ScrollView(host);
        int padding=Math.round(20*host.getResources().getDisplayMetrics().density);
        scroll.setPadding(padding,padding/2,padding,0);
        scroll.addView(menu);
        present(new AlertDialog.Builder(host).setTitle("\u2068"+file.title+"\u2069").setView(scroll));
    }
    void display(Content data){
        if(!ready.getAsBoolean()||pending!=null){data.clear();return;}
        if(data.bytes==null){
            AlertDialog.Builder builder=new AlertDialog.Builder(host).setTitle("\u2068"+data.name+"\u2069");
            if(data.image!=null){
                ImageView image=new ImageView(host);image.setAdjustViewBounds(true);
                image.setImageBitmap(data.image);builder.setView(image);
            }else builder.setMessage(data.text.isEmpty()?label("Empty file","קובץ ריק"):data.text);
            present(builder);
            return;
        }
        pending=data;
        if(++picker>65000)picker=64101;
        try{
            host.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType(data.mime).putExtra(Intent.EXTRA_TITLE,data.name),picker);
        }catch(RuntimeException failure){discard();error();}
    }
    boolean chosen(int code,int result,Intent intent){
        if(code!=picker||pending==null)return false;
        Uri uri=intent==null?null:intent.getData();
        if(result!=Activity.RESULT_OK||uri==null||!"content".equals(uri.getScheme())||
           uri.getAuthority()==null||uri.getAuthority().contains(host.getPackageName())){discard();return true;}
        destination=uri;
        if(ready.getAsBoolean())resume();
        return true;
    }
    void resume(){
        if(destination==null)return;
        if(!ready.getAsBoolean()){discard();return;}
        Uri uri=destination;
        Content data=pending;
        destination=null;pending=null;
        new Thread(()->{
            boolean saved=false;
            try(OutputStream out=host.getContentResolver().openOutputStream(uri,"wt")){
                if(out==null)throw new IOException();
                out.write(data.bytes);
                saved=true;
            }catch(Exception failure){saved=false;}
            finally{data.clear();}
            boolean ok=saved;
            host.runOnUiThread(()->{
                if(!ready.getAsBoolean())return;
                if(ok)Toast.makeText(host,label("Saved","נשמר"),Toast.LENGTH_SHORT).show();else error();
            });
        },"Drive save").start();
    }
    private void discard(){if(pending!=null)pending.clear();pending=null;destination=null;}
    void pause(){if(dialog!=null)dialog.dismiss();dialog=null;}
    void destroy(){pause();discard();}
}
