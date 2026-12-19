package io.akeyo.genie.qa;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.*;
import java.util.function.BiConsumer;
import java.util.function.BooleanSupplier;

/** A user-initiated Save As for one resolved workspace file. No JS file
 * bytes, persistent grants, implicit sharing or reads from a returned URI. */
final class PhoneAgentExport {
    static final int REQUEST=638;
    private static final String CANCELLED="{\"error\":\"cancelled\"}",STORAGE="{\"error\":\"storage\"}";
    private final Activity host;
    private final BooleanSupplier active;
    private final BiConsumer<Integer,String> reply;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=new ThreadPoolExecutor(0,1,5,TimeUnit.SECONDS,new LinkedBlockingQueue<>());
    private Job job;
    private boolean destroyed;
    private enum Stage { OPENING,PICKING,CHOSEN,WRITING,DONE }
    private static final class Job {
        final int id;
        final File file;
        final CancellationSignal cancel=new CancellationSignal();
        Stage stage=Stage.OPENING;
        Uri destination;
        String result;
        // Worker only. Hold the original descriptor throughout the picker.
        FileChannel source;
        BasicFileAttributes identity;
        Job(int id,File file){this.id=id;this.file=file;}
        BasicFileAttributes stat()throws IOException{
            BasicFileAttributes attrs=Files.readAttributes(file.toPath(),BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
            if(!attrs.isRegularFile()||!file.getAbsoluteFile().equals(file.getCanonicalFile()))throw new IOException();
            return attrs;
        }
        void verify()throws IOException{
            BasicFileAttributes now=stat();
            if(!Objects.equals(identity.fileKey(),now.fileKey())||source.size()!=identity.size()
                ||!identity.lastModifiedTime().equals(now.lastModifiedTime()))throw new IOException();
        }
        void close(){
            if(source!=null)try{source.close();}catch(IOException ignored){}
            source=null;
        }
    }
    PhoneAgentExport(Activity host,BooleanSupplier active,BiConsumer<Integer,String> reply){
        this.host=host;this.active=active;this.reply=reply;
    }
    void save(int id,File validated){
        if(destroyed||!active.getAsBoolean()){reply.accept(id,CANCELLED);return;}
        if(job!=null){reply.accept(id,"{\"error\":\"busy\"}");return;}
        Job task=job=new Job(id,validated);
        worker.execute(()->{
            try{
                task.identity=task.stat();
                task.source=FileChannel.open(task.file.toPath(),StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS);
                task.verify();
                main.post(()->pick(task));
            }catch(IOException|RuntimeException failure){complete(task,STORAGE);}
        });
    }
    private void pick(Job task){
        if(job!=task)return;
        if(!active.getAsBoolean()){worker.execute(()->complete(task,CANCELLED));return;}
        String name=task.file.getName();
        int dot=name.lastIndexOf('.');
        try{
            String type=dot<0?null:MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot+1).toLowerCase(Locale.ROOT));
            task.stage=Stage.PICKING;
            host.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type==null?"application/octet-stream":type).putExtra(Intent.EXTRA_TITLE,name),REQUEST);
        }catch(RuntimeException unavailable){
            task.stage=Stage.OPENING;
            worker.execute(()->complete(task,STORAGE));
        }
    }
    void chosen(int result,Intent data){
        Job task=job;
        if(task==null||task.stage!=Stage.PICKING)return;
        task.stage=Stage.CHOSEN;
        try{
            Uri uri=result==Activity.RESULT_OK&&data!=null?data.getData():null;
            String authority=uri==null?null:uri.getAuthority();
            if(authority!=null&&ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())
                &&authority.matches("[a-zA-Z0-9_.-]+")&&!authority.equalsIgnoreCase(host.getPackageName())
                &&!authority.toLowerCase(Locale.ROOT).startsWith(host.getPackageName().toLowerCase(Locale.ROOT)+"."))task.destination=uri;
        }catch(RuntimeException invalid){task.destination=null;}
        resume();
    }
    void resume(){
        Job task=job;
        if(task==null||!active.getAsBoolean())return;
        if(task.stage==Stage.DONE){job=null;reply.accept(task.id,task.result);}
        else if(task.stage==Stage.CHOSEN){
            task.stage=Stage.WRITING;
            worker.execute(()->copy(task));
        }
    }
    private void copy(Job task){
        if(task.destination==null||task.cancel.isCanceled()){complete(task,CANCELLED);return;}
        try{
            if(!DocumentsContract.isDocumentUri(host,task.destination)){complete(task,CANCELLED);return;}
            task.verify();
            ParcelFileDescriptor fd=host.getContentResolver().openFileDescriptor(task.destination,"wt",task.cancel);
            if(fd==null)throw new IOException();
            try(OutputStream out=new ParcelFileDescriptor.AutoCloseOutputStream(fd)){
                ByteBuffer block=ByteBuffer.allocate(64*1024);
                long left=task.identity.size();
                while(left>0){
                    task.cancel.throwIfCanceled();
                    block.clear();block.limit((int)Math.min(block.capacity(),left));
                    int n=task.source.read(block);
                    if(n<=0)throw new IOException();
                    out.write(block.array(),0,n);left-=n;
                }
                task.verify();
            }
            complete(task,"{\"ok\":true}");
        }catch(IOException|RuntimeException failed){complete(task,task.cancel.isCanceled()?CANCELLED:STORAGE);}
    }
    private void complete(Job task,String result){
        task.close();
        main.post(()->{
            if(job!=task)return;
            task.result=result;task.stage=Stage.DONE;
            resume();
        });
    }
    void destroy(){
        if(destroyed)return;
        destroyed=true;
        Job task=job;job=null;
        if(task!=null){
            task.cancel.cancel();
            worker.execute(task::close);
        }
        worker.shutdown();
    }
}
