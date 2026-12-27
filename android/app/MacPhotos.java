package io.akeyo.genie.qa;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.widget.Toast;
import java.io.*;
import java.lang.ref.WeakReference;
import java.security.KeyStore;
import java.util.Locale;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import android.security.keystore.*;
import android.util.AtomicFile;
import android.util.Base64;

/** Only an approved pair and the current photo can use this transport. All image buffers are transient. */
final class MacPhotos {
    static final byte[] EMPTY=new byte[0];
    static final Handler main=new Handler(Looper.getMainLooper());
    static final ScheduledExecutorService network=Executors.newSingleThreadScheduledExecutor();
    static final int NOTICE=59346;
    private static final String ALIAS="genie.mac.photos.v1";
    private static ScheduledFuture<?> timer;
    private static WeakReference<Activity> front=new WeakReference<>(null);
    private static volatile long stopAt;
    private static volatile Bitmap pending;
    private static String received="";
    private static volatile MacWire peer;
    private static boolean restoring;
    private static final java.util.concurrent.atomic.AtomicBoolean sending=new java.util.concurrent.atomic.AtomicBoolean();
    static String l(String en,String he){return Locale.getDefault().getLanguage().matches("he|iw")?he:en;}
    static MacWire wire(String address,String token)throws Exception{
        MacWire connection=new MacWire(address,token);
        if(connection.remote()){
            MacNetwork remote=new MacNetwork(connection.pin,token,null);
            connection.use(new MacWire.Channel(){
                public byte[] exchange(String header,byte[] body)throws IOException{return remote.exchange(header,body);}
                public byte[] exchange(String header,byte[] body,java.util.function.BooleanSupplier allowed)throws IOException{
                    return remote.exchange(header,body,allowed);
                }
                public void stop(){remote.stop();}
            });
        }
        return connection;
    }
    static boolean paired(){return peer!=null;}
    static boolean saved(Context context){return file(context).getBaseFile().isFile();}
    private static AtomicFile file(Context context){return new AtomicFile(new File(context.getNoBackupFilesDir(),"mac-link-v1"));}
    static SecretKey secret(boolean create)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        if(!create)throw new IOException();
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    static boolean current(MacWire w){return w!=null&&w==peer;}
    static MacWire connection(){return peer;}
    static byte[] seal(byte[] value)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,secret(false));
        c.updateAAD("genie.account.v1".getBytes("UTF-8"));
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        out.write(c.getIV());out.write(c.doFinal(value));return out.toByteArray();
    }
    static byte[] open(byte[] data)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,secret(false),new GCMParameterSpec(128,data,0,12));
        c.updateAAD("genie.account.v1".getBytes("UTF-8"));
        return c.doFinal(data,12,data.length-12);
    }
    static synchronized void remember(Context c,String address,String token,MacWire connection)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,secret(true));
        byte[] encrypted=cipher.doFinal((address+"\n"+token).getBytes("UTF-8"));
        AtomicFile store=file(c); FileOutputStream out=store.startWrite();
        try{
            out.write(cipher.getIV());out.write(encrypted);
            store.finishWrite(out);
        }catch(Exception e){store.failWrite(out);throw e;}
        MacAccount.clear(c);MacInbox.clear(c);peer=connection;
    }
    private static MacWire readWire(AtomicFile link)throws Exception{
        byte[] data=link.readFully();
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,secret(false),new GCMParameterSpec(128,data,0,12));
        String[] pair=new String(c.doFinal(data,12,data.length-12),"UTF-8").split("\n",-1);
        return wire(pair[0],pair[1]);
    }
    static synchronized void restore(Context context)throws Exception{
        if(peer!=null||!saved(context))return;
        peer=readWire(file(context));MacAccount.restore(context,peer);MacInbox.restore(context,peer);
    }
    private static void clearLink(Context context,MacWire old){
        peer=null;pending=null;received="";MacAccount.clear(context);MacInbox.clear(context);
        MacDirectory.remove(context,old);
        context.getSystemService(NotificationManager.class).cancel(NOTICE);
    }
    static synchronized void forget(Context context,MacWire old){
        if(old!=peer)return;
        file(context).delete();
        clearLink(context,old);
        if(old!=null)network.execute(()->{try{old.send("unlink",EMPTY,null);}catch(Exception ignored){}finally{old.close();}});
    }
    private static final java.util.Set<File> receipts=ConcurrentHashMap.newKeySet();
    static synchronized void remoteReset(Context app,MacWire old,String id,String nonce)throws IOException{
        if(!current(old)||!MacDirectory.primaryPhone(old))return;
        MacReset reset=MacReset.park(file(app).getBaseFile(),id,nonce);
        old.retire();
        clearLink(app,old);
        queue(reset,old);
        main.post(()->{
            if(front.get()!=null&&!paired()&&!app.getSystemService(KeyguardManager.class).isDeviceLocked())
                Toast.makeText(app,l("Mac unlinked. Data on your phone is unchanged.","המק נותק. הנתונים בטלפון נשמרו."),Toast.LENGTH_SHORT).show();
        });
    }
    // Process death after parking must never restore the old link, even if a replacement
    // has already paired with the same Mac. Directory IDs are unique to one approval.
    private static synchronized void recoverResets(Context app){
        File[] files=app.getNoBackupFilesDir().listFiles((d,n)->n.startsWith("mac-reset-"));
        if(files==null)return;
        for(File parked:files){
            MacReset reset=MacReset.pending(parked);
            if(reset==null)continue;
            MacDirectory.cleanupReset(app,reset.directoryId);
            if(peer==null&&!saved(app)){MacAccount.clear(app);MacInbox.clear(app);}
            queue(reset,null);
        }
    }
    private static void queue(MacReset reset,MacWire wire){
        if(receipts.add(reset.parked))MacDirectory.retryReset(()->receipt(reset,wire,0),0);
    }
    private static void receipt(MacReset reset,MacWire wire,int attempt){
        boolean done=false;
        try{
            if(!reset.parked.isFile()){done=true;return;}
            if(wire==null)wire=readWire(new AtomicFile(reset.parked));
            wire.retire();
            done=reset.complete(wire);
        }catch(Exception ignored){}
        finally{
            if(wire!=null)wire.close();
            if(done||attempt>=3)receipts.remove(reset.parked);
            else MacDirectory.retryReset(()->receipt(reset,null,attempt+1),1<<(2*attempt));
        }
    }
    static void resumed(Activity a){
        front=new WeakReference<>(a);
        stopAt=Long.MAX_VALUE;
        MacInbox.resumeKnown(a);
        Context app=a.getApplicationContext();

        if(!restoring){
            restoring=true;
            network.execute(()->{
                recoverResets(app);
                try{restore(app);}catch(Exception ignored){}
                MacDirectory.restore(app);
                main.post(()->{
                    restoring=false;
                    Activity current=front.get();
                    if(current==null)return;
                    MacDirectory.resume(app);
                    MacInbox.restored(current);
                    if(paired()){schedule(app,0);offer(current);}
                });
            });
        }
    }
    static void paused(Activity a){
        if(front.get()!=a)return;
        front.clear();
        MacDirectory.stop();
        stopAt=SystemClock.elapsedRealtime()+90000L;
        MacInbox.pause(a);
    }
    static long backgroundDeadline(){return stopAt==Long.MAX_VALUE?0:stopAt;}
    private static void schedule(Context app,int seconds){
        if(timer!=null)timer.cancel(false);
        if(SystemClock.elapsedRealtime()>=stopAt||peer==null)return;
        timer=network.schedule(()->{
            MacWire p=peer;
            try{
                if(p!=null&&pending==null&&!MacDirectory.secondaryPhone(p)&&SystemClock.elapsedRealtime()<stopAt){
                    if(front.get()!=null&&MacAccount.enabled())main.post(()->{
                        if(front.get()!=null&&!app.getSystemService(KeyguardManager.class).isDeviceLocked())MacAccount.tick(app,p);
                    });
                    MacWire.Reply response=p.send("pull",EMPTY,null);
                    if(response.status==200&&p==peer){
                        if(!received.equals(response.id)){
                            Bitmap image=decode(response.bytes);
                            if(image==null)throw new IOException();
                            synchronized(MacPhotos.class){
                                if(p!=peer)return;
                                received=response.id; pending=image;
                            }
                            main.post(()->present(app,image));
                        }
                        p.send("ack",EMPTY,response.id);
                    }
                }
            }catch(Exception ignored){}
            finally{main.post(()->{
                if(front.get()==null)MacInbox.pulse();
                schedule(app,front.get()==null?10:4);
            });}
        },seconds,TimeUnit.SECONDS);
    }
    private static Bitmap decode(byte[] raw){
        if(raw.length>MacWire.MAX)return null;
        BitmapFactory.Options options=new BitmapFactory.Options();
        options.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(raw,0,raw.length,options);
        if(!"image/jpeg".equals(options.outMimeType)||options.outWidth<1||options.outHeight<1||options.outWidth>2560||options.outHeight>2560)return null;
        return BitmapFactory.decodeByteArray(raw,0,raw.length);
    }
    private static void offer(Activity a){
        if(front.get()==a&&a.hasWindowFocus()&&pending!=null&&!a.getSystemService(KeyguardManager.class).isDeviceLocked()){
            a.startActivity(new Intent(a,MacPhotoViewer.class));
        }
    }
    static Bitmap take(Context c){
        c.getSystemService(NotificationManager.class).cancel(NOTICE);
        Bitmap b=pending;pending=null;return b;
    }
    private static void present(Context app,Bitmap image){
        if(image!=pending)return;
        main.postDelayed(()->{
            if(pending==image){pending=null;app.getSystemService(NotificationManager.class).cancel(NOTICE);}
        },120000);
        Activity a=front.get();
        if(a!=null&&a.hasWindowFocus()&&!a.getSystemService(KeyguardManager.class).isDeviceLocked()){offer(a);return;}
        NotificationManager manager=app.getSystemService(NotificationManager.class);
        if(!manager.areNotificationsEnabled())return;
        manager.createNotificationChannel(new NotificationChannel("mac.photos","Genie · Mac",NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open=PendingIntent.getActivity(app,NOTICE,new Intent(app,MacPhotoViewer.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        try{manager.notify(NOTICE,new Notification.Builder(app,"mac.photos").setSmallIcon(android.R.drawable.ic_menu_gallery)
            .setContentTitle(l("Photo from your Mac","תמונה מהמק שלך")).setContentText(l("Tap to view","לחיצה לצפייה")).setContentIntent(open)
            .setAutoCancel(true).setTimeoutAfter(120000).setVisibility(Notification.VISIBILITY_PRIVATE).build());}catch(SecurityException ignored){}
    }
    static void send(Context c,String base64){
        MacWire p=peer;
        if(p==null||base64==null||base64.length()>5600000||!sending.compareAndSet(false,true))return;
        Context app=c.getApplicationContext();
        network.execute(()->{
            boolean success=false;
            try{
                byte[] data=Base64.decode(base64,Base64.NO_WRAP);
                if(decode(data)!=null&&p==peer)success=p.send("push",data,null).status==204;
            }catch(Exception ignored){}finally{sending.set(false);}
            String text=success?l("Sent to your Mac","נשלח למק שלך"):l("Check the Mac and Wi-Fi","בדקו שהמק זמין באותה רשת");
            main.post(()->Toast.makeText(app,text,Toast.LENGTH_SHORT).show());
        });
    }
}
