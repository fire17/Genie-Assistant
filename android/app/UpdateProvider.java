package io.akeyo.genie.qa;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** A temporary read grant to one verified APK. Staging files have no URI. */
public final class UpdateProvider extends ContentProvider {
    static final String TYPE="application/vnd.android.package-archive";
    static final String AUTH=UpdateFeed.PACKAGE+".update";
    static Uri uri(String name){return Uri.parse("content://"+AUTH+"/"+name);}
    static File directory(Context c){return new File(c.getCacheDir(),"qa-updates");}
    static File runtimeDirectory(Context c){return new File(c.getNoBackupFilesDir(),"codex-install");}
    private File file(Uri request){
        String name=request.getLastPathSegment();
        if(name==null||!request.equals(uri(name)))throw new IllegalArgumentException();
        if(name.matches("Codex-[0-9a-f]{32}[.]apk"))return new File(runtimeDirectory(getContext()),name);
        if(!name.matches("Genie-[1-9][0-9]{0,9}(-arm64)?[.]apk"))throw new IllegalArgumentException();
        return new File(directory(getContext()),name);
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri request){file(request);return TYPE;}
    @Override public ParcelFileDescriptor openFile(Uri request,String mode)throws FileNotFoundException{
        if(!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(request),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri request,String[] projection,String selection,String[] args,String order){
        File apk=file(request);
        String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor result=new MatrixCursor(columns);
        MatrixCursor.RowBuilder row=result.newRow();
        for(String key:columns)
            row.add(OpenableColumns.DISPLAY_NAME.equals(key)?apk.getName():OpenableColumns.SIZE.equals(key)?apk.length():null);
        return result;
    }
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
}
