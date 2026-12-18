package io.akeyo.genie.qa;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;

/** Private, seekable local media. No file paths or active documents on the chat origin. */
final class FriendFiles extends InputStream {
    static final String PREFIX="https://appassets.androidplatform.net/genie-direct/";
    private static final Semaphore decoders=new Semaphore(2);
    private final FriendMedia media;
    private final InputStream input;
    private long left;

    private FriendFiles(FriendMedia media,InputStream input,long length){
        this.media=media;this.input=input;left=length;
    }

    private static byte[] preview(FriendMedia media)throws Exception{
        decoders.acquire();
        Bitmap bitmap=null;
        try{
            if(!media.valid())throw new IOException();
            if(media.getKind().equals("video")){
                MediaMetadataRetriever reader=new MediaMetadataRetriever();
                try(FileInputStream file=new FileInputStream(media.getFile())){
                    reader.setDataSource(file.getFD());
                    bitmap=WhatsApp.poster(reader);
                }finally{reader.release();}
            }else if(media.getKind().equals("photo")){
                BitmapFactory.Options options=new BitmapFactory.Options();
                String path=media.getFile().getPath();
                options.inJustDecodeBounds=true;
                BitmapFactory.decodeFile(path,options);
                int dimension=Math.max(options.outWidth,options.outHeight);
                options.inJustDecodeBounds=false;
                options.inSampleSize=1;
                while(dimension/options.inSampleSize>960)options.inSampleSize*=2;
                bitmap=BitmapFactory.decodeFile(path,options);
            }
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(bitmap==null||!media.valid()||!bitmap.compress(Bitmap.CompressFormat.JPEG,85,out))throw new IOException();
            return out.toByteArray();
        }finally{
            if(bitmap!=null)bitmap.recycle();
            decoders.release();
        }
    }

    static WebResourceResponse open(WebResourceRequest req){
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","private, no-store");
        headers.put("X-Content-Type-Options","nosniff");
        headers.put("Cross-Origin-Resource-Policy","same-origin");
        headers.put("Content-Security-Policy","default-src 'none'; sandbox");
        try{
            String path=req.getUrl().toString().substring(PREFIX.length());
            boolean head="HEAD".equals(req.getMethod());
            if((!head&&!"GET".equals(req.getMethod()))||!path.matches("[0-9a-f]{64}(/preview)?"))
                return ChatPlayback.empty(404,headers);
            FriendMedia media=FriendLink.media(path.substring(0,64));
            // MediaInfo.parse demotes unrecognized media types to ordinary files.
            if(media==null||!media.valid()||"file".equals(media.getKind()))return ChatPlayback.empty(404,headers);
            byte[] poster=path.endsWith("/preview")?preview(media):null;
            long size=poster==null?media.getSize():poster.length;
            String range=null;
            for(Map.Entry<String,String> h:req.getRequestHeaders().entrySet())
                if("Range".equalsIgnoreCase(h.getKey()))range=h.getValue();
            headers.put("Accept-Ranges","bytes");
            long[] span=ChatPlayback.range(range,size);
            if(span==null){
                headers.put("Content-Range","bytes */"+size);
                return ChatPlayback.empty(416,headers);
            }
            long count=span[1]-span[0]+1;
            headers.put("Content-Length",Long.toString(count));
            if(range!=null)headers.put("Content-Range","bytes "+span[0]+"-"+span[1]+"/"+size);
            InputStream body;
            if(head)body=new ByteArrayInputStream(new byte[0]);
            else if(poster!=null)body=new FriendFiles(media,new ByteArrayInputStream(poster,(int)span[0],(int)count),count);
            else{
                FileInputStream file=new FileInputStream(media.getFile());
                try{file.getChannel().position(span[0]);}
                catch(IOException failed){file.close();throw failed;}
                body=new FriendFiles(media,file,count);
            }
            return new WebResourceResponse(poster!=null?"image/jpeg":media.getMime(),null,
                range==null?200:206,range==null?"OK":"Partial Content",headers,body);
        }catch(Exception unavailable){return ChatPlayback.empty(404,headers);}
    }

    @Override public int read()throws IOException{
        byte[] b=new byte[1];
        return read(b,0,1)<0?-1:b[0]&255;
    }
    @Override public int read(byte[] b,int offset,int length)throws IOException{
        if(length==0)return 0;
        if(left==0)return -1;
        if(!media.valid())throw new IOException("Grant ended");
        int count=input.read(b,offset,(int)Math.min(left,length));
        if(count<0)throw new EOFException();
        left-=count;
        return count;
    }
    @Override public int available(){return (int)Math.min(left,Integer.MAX_VALUE);}
    @Override public void close()throws IOException{left=0;input.close();}
}
