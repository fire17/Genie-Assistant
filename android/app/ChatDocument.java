package io.akeyo.genie.qa;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.*;
import android.os.storage.StorageManager;
import android.provider.OpenableColumns;
import android.system.ErrnoException;
import android.system.OsConstants;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.UUID;
import org.json.JSONObject;

/** One read-only Android grant. No chat identifiers, paths, or bridge tokens in the URI.
 * The linked account revalidates the original on every read. The backing descriptor
 * is already verified and private, so even a large attachment needs no second copy. */
public final class ChatDocument extends ContentProvider {
    static final String AUTH="io.akeyo.genie.qa.document";
    private static volatile Grant current;
    private static HandlerThread reader;
    static final class Grant {
        final Uri uri=new Uri.Builder().scheme("content").authority(AUTH).appendPath(UUID.randomUUID().toString()).build();
        final String token,name,mime;
        final long size;
        final FriendMedia direct;
        Grant(String token,String name,String mime,long size){
            this(token,name,mime,size,null);
        }
        Grant(String token,String name,String mime,long size,FriendMedia direct){
            this.token=token;this.name=name;this.mime=mime;this.size=size;this.direct=direct;
        }
    }

    static synchronized Grant grant(String token,String name,String mime,long size){
        Grant g=new Grant(token,name,mime,size);
        current=g;
        return g;
    }
    static synchronized Grant grant(FriendMedia media){
        return current=new Grant(null,media.getFilename(),media.getMime(),media.getSize(),media);
    }

    // Called on the transfer worker before requesting the next document.
    static synchronized void release(Context context,ChatExport.Request request){
        Grant g=current;current=null;
        if(g==null)return;
        context.revokeUriPermission(g.uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if(g.direct==null)request.invoke("{\"op\":\"closeDocument\",\"id\":\""+g.token+"\"}");
        if(reader!=null){reader.quitSafely();reader=null;}
    }
    private static synchronized Handler worker(){
        if(reader==null){reader=new HandlerThread("Genie document");reader.start();}
        return new Handler(reader.getLooper());
    }
    private static Grant find(Uri uri){
        Grant g=current;
        return g!=null&&g.uri.equals(uri)&&(g.direct==null||g.direct.valid())?g:null;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){Grant g=find(uri);return g==null?null:g.mime;}
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order){
        Grant g=find(uri);
        String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor out=new MatrixCursor(columns);
        if(g!=null){
            MatrixCursor.RowBuilder row=out.newRow();
            for(String key:columns)row.add(OpenableColumns.DISPLAY_NAME.equals(key)?g.name:OpenableColumns.SIZE.equals(key)?g.size:null);
        }
        return out;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        final Grant g=find(uri);
        if(!"r".equals(mode)||g==null)throw new FileNotFoundException();
        Context ctx=getContext().getApplicationContext();
        ProxyFileDescriptorCallback file=new ProxyFileDescriptorCallback(){
            @Override public long onGetSize(){return g.size;}
            @Override public int onRead(long offset,int length,byte[] buffer)throws ErrnoException{
                if(current!=g||offset<0)throw new ErrnoException("read",OsConstants.EBADF);
                if(offset>=g.size)return 0;
                int n=(int)Math.min(length,g.size-offset);
                if(g.direct!=null){
                    if(!g.direct.valid())throw new ErrnoException("read",OsConstants.EBADF);
                    try(java.io.RandomAccessFile file=new java.io.RandomAccessFile(g.direct.getFile(),"r")){
                        file.seek(offset);file.readFully(buffer,0,n);
                        if(current==g&&g.direct.valid())return n;
                    }catch(IOException unavailable){/* revoked or removed */}
                    throw new ErrnoException("read",OsConstants.EIO);
                }
                for(int copied=0;copied<n;){
                    int block=Math.min(n-copied,128*1024);
                    try{
                        String query=new JSONObject().put("document",true).put("token",g.token)
                            .put("offset",offset+copied).put("count",block).toString();
                        byte[] data=WhatsApp.documentBytes(ctx,query.getBytes(StandardCharsets.UTF_8));
                        if(data==null)throw new IOException();
                        try{
                            if(data.length!=block||current!=g)throw new IOException();
                            System.arraycopy(data,0,buffer,copied,block);
                        }finally{Arrays.fill(data,(byte)0);}
                    }catch(Exception unavailable){throw new ErrnoException("read",OsConstants.EIO);}
                    copied+=block;
                }
                return n;
            }
            @Override public void onRelease(){} // Viewers may reopen the same grant for a second pass.
        };
        try{
            return ctx.getSystemService(StorageManager.class).openProxyFileDescriptor(
                ParcelFileDescriptor.MODE_READ_ONLY,file,worker());
        }catch(IOException unavailable){throw new FileNotFoundException();}
    }
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
}
