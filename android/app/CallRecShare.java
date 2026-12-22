package io.akeyo.genie.qa;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.UUID;

/** The Android chooser receives a temporary read-only grant, never the private filename. */
public final class CallRecShare extends ContentProvider {
    static final String AUTH="io.akeyo.genie.qa.callrec";
    private static final long TTL=10*60*1000L;
    private static volatile Ticket current;
    private static final class Ticket {
        final long issued=SystemClock.elapsedRealtime();
        final Uri uri=new Uri.Builder().scheme("content").authority(AUTH).appendPath(UUID.randomUUID().toString()).build();
        final CallRecLibrary.Item item;
        Ticket(CallRecLibrary.Item item){this.item=item;}
    }
    static void offer(Context context,CallRecLibrary.Item item){
        Context app=context.getApplicationContext();
        revoke(app,current);
        Ticket t=new Ticket(item);current=t;
        Intent share=new Intent(Intent.ACTION_SEND).setType(item.mime).putExtra(Intent.EXTRA_STREAM,t.uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        share.setClipData(ClipData.newRawUri("Audio",t.uri));
        try{context.startActivity(Intent.createChooser(share,null));}
        catch(RuntimeException failure){revoke(app,t);throw failure;}
        new Handler(Looper.getMainLooper()).postDelayed(()->revoke(app,t),TTL);
    }
    private static void revoke(Context ctx,Ticket t){
        if(t==null||current!=t)return;
        current=null;
        try{ctx.revokeUriPermission(t.uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(RuntimeException ignored){}
    }
    private Ticket ticket(Uri uri){
        Ticket t=current;
        return t!=null&&t.uri.equals(uri)&&SystemClock.elapsedRealtime()-t.issued<TTL&&t.item.file.isFile()?t:null;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){Ticket t=ticket(uri);return t==null?null:t.item.mime;}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        Ticket t=ticket(uri);
        if(t==null||!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(t.item.file,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order){
        Ticket t=ticket(uri);if(t==null)return null;
        String[] cols=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
        MatrixCursor out=new MatrixCursor(cols);
        MatrixCursor.RowBuilder row=out.newRow();
        for(String col:cols)row.add(OpenableColumns.DISPLAY_NAME.equals(col)?"Recording-"+t.item.at+"."+t.item.extension():
            OpenableColumns.SIZE.equals(col)?Long.valueOf(t.item.file.length()):null);
        return out;
    }
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
}
