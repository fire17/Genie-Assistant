package io.akeyo.genie.qa;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

// A camera receives one temporary URI grant. No media library permission
// or general-purpose file provider is needed for an attachment.
public final class ChatCapture extends ContentProvider {
    static final String AUTH="io.akeyo.genie.qa.capture";
    static Uri create(Context c)throws IOException{
        File dir=new File(c.getCacheDir(),"stagedCamera");
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException();
        File[] old=dir.listFiles();
        if(old!=null)for(File file:old)if(file.lastModified()<System.currentTimeMillis()-3600000)file.delete();
        String name=java.util.UUID.randomUUID().toString()+".jpg";
        if(!new File(dir,name).createNewFile())throw new IOException();
        return new Uri.Builder().scheme("content").authority(AUTH).appendPath(name).build();
    }
    static File file(Context c,Uri uri){
        String name=uri.getLastPathSegment();
        if(!AUTH.equals(uri.getAuthority())||name==null||!name.matches("[0-9a-f-]{36}[.]jpg")||uri.getPathSegments().size()!=1)throw new IllegalArgumentException();
        return new File(new File(c.getCacheDir(),"stagedCamera"),name);
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri u){return "image/jpeg";}
    @Override public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{
        File file=file(getContext(),u);
        if(!file.isFile())throw new FileNotFoundException();
        int flags="r".equals(mode)?ParcelFileDescriptor.MODE_READ_ONLY:ParcelFileDescriptor.MODE_WRITE_ONLY|ParcelFileDescriptor.MODE_TRUNCATE;
        return ParcelFileDescriptor.open(file,flags);
    }
    @Override public Cursor query(Uri u,String[] projection,String selection,String[] args,String order){
        File f=file(getContext(),u);
        String[] cols=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor out=new MatrixCursor(cols);
        MatrixCursor.RowBuilder row=out.newRow();
        for(String col:cols)row.add(OpenableColumns.DISPLAY_NAME.equals(col)?"photo.jpg":OpenableColumns.SIZE.equals(col)?f.length():null);
        return out;
    }
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
}
