package io.akeyo.genie.qa;

import android.content.*;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.webkit.*;
import java.io.*;
import java.util.*;

/** The signed WebView sees one revocable playback URL. Never serialize audio into JS. */
final class CallRecMedia {
    static final String PREFIX="https://appassets.androidplatform.net/callrec/";
    private static final class Lease {
        final String url=PREFIX+UUID.randomUUID().toString();
        final long start=SystemClock.elapsedRealtime();
        final CallRecLibrary.Item item;
        Lease(CallRecLibrary.Item item){this.item=item;}
    }
    private volatile Lease current;
    String select(CallRecLibrary.Item item){
        Lease next=new Lease(item);current=next;return next.url;
    }
    void clear(String id){
        Lease t=current;
        if(t!=null&&(id==null||id.equals(t.item.id)))current=null;
    }
    WebResourceResponse open(WebResourceRequest req){
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, no-store");
        headers.put("X-Content-Type-Options","nosniff");
        headers.put("Cross-Origin-Resource-Policy","same-origin");
        Lease lease=current;
        boolean head="HEAD".equals(req.getMethod());
        if(lease==null||!lease.url.equals(req.getUrl().toString())||SystemClock.elapsedRealtime()-lease.start>10800000||
           (!head&&!"GET".equals(req.getMethod())))return ChatPlayback.empty(404,headers);
        File file=lease.item.file;
        long size=file.length();
        String range=null;
        for(Map.Entry<String,String> h:req.getRequestHeaders().entrySet())
            if("Range".equalsIgnoreCase(h.getKey()))range=h.getValue();
        long[] bounds=ChatPlayback.range(range,size);
        headers.put("Accept-Ranges","bytes");
        if(bounds==null){
            headers.put("Content-Range","bytes */"+size);
            return ChatPlayback.empty(416,headers);
        }
        long count=bounds[1]-bounds[0]+1;
        headers.put("Content-Length",Long.toString(count));
        if(range!=null)headers.put("Content-Range","bytes "+bounds[0]+"-"+bounds[1]+"/"+size);
        try{
            InputStream stream=head?new ByteArrayInputStream(new byte[0]):new Slice(file,bounds[0],count);
            return new WebResourceResponse(lease.item.mime,null,range==null?200:206,range==null?"OK":"Partial Content",headers,stream);
        }catch(IOException missing){return ChatPlayback.empty(404,headers);}
    }
    private static final class Slice extends FilterInputStream {
        long remaining;
        Slice(File file,long start,long count)throws IOException{
            super(new FileInputStream(file));remaining=count;
            try{((FileInputStream)in).getChannel().position(start);}
            catch(IOException e){close();throw e;}
        }
        @Override public int read()throws IOException{
            if(remaining<=0)return -1;
            int b=in.read();if(b>=0)remaining--;return b;
        }
        @Override public int read(byte[] b,int off,int len)throws IOException{
            if(len==0)return 0;
            if(remaining<=0)return -1;
            int n=in.read(b,off,(int)Math.min(remaining,len));if(n>0)remaining-=n;return n;
        }
        @Override public int available()throws IOException{return (int)Math.min(remaining,in.available());}
        @Override public long skip(long count)throws IOException{
            if(count<=0)return 0;
            long n=in.skip(Math.min(remaining,count));remaining-=n;return n;
        }
    }

    // Import only user-picked, local, external audio documents. No URL or path
    // supplied by a page or provider is ever handed to a media decoder.
    static void importOne(Context app,CallRecLibrary library,Uri uri,String title)throws IOException{
        if(uri==null||!"content".equals(uri.getScheme())||uri.getAuthority()==null||uri.getAuthority().contains("@"))
            throw new IOException("invalid");
        ProviderInfo provider=app.getPackageManager().resolveContentProvider(uri.getAuthority(),0);
        if(provider!=null&&provider.applicationInfo.uid==android.os.Process.myUid()||
           uri.getAuthority().startsWith(app.getPackageName()+"."))throw new IOException("invalid");
        ContentResolver resolver=app.getContentResolver();
        String name="";
        try(Cursor c=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
            if(c!=null&&c.moveToFirst()){
                int index=c.getColumnIndex(OpenableColumns.DISPLAY_NAME),size=c.getColumnIndex(OpenableColumns.SIZE);
                if(index>=0)name=c.getString(index);
                if(size>=0&&c.getLong(size)>CallRecLibrary.LIMIT)throw new IOException("large");
            }
        }
        File tmp=File.createTempFile("import-",".tmp",library.folder());
        try{
            try(InputStream in=resolver.openInputStream(uri)){
                if(in==null)throw new IOException("invalid");
                CallRecLibrary.copy(in,tmp);
            }
            MediaMetadataRetriever meta=new MediaMetadataRetriever();
            long ms;
            String mime;
            try{
                meta.setDataSource(tmp.getAbsolutePath());
                if(!"yes".equals(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO))||
                    "yes".equals(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)))throw new IOException("invalid");
                ms=Long.parseLong(meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
                mime=meta.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE);
                if(mime==null)throw new IOException("invalid");
                switch(mime){
                    case "audio/x-wav":mime="audio/wav";break;
                    case "application/ogg":case "audio/opus":mime="audio/ogg";break;
                    case "video/webm":mime="audio/webm";break;
                    case "video/3gpp":mime="audio/3gpp";break;
                    case "audio/mp4a-latm":case "video/mp4":case "audio/x-m4a":mime="audio/mp4";break;
                }
            }finally{meta.release();}
            library.install(tmp,title.isEmpty()?CallRecNames.label(name):title,mime,
                CallRecNames.originalTime(name,System.currentTimeMillis()),ms,CallRecNames.silent(name));
        }finally{tmp.delete();}
    }
}
