package io.akeyo.genie.qa;

import android.app.KeyguardManager;
import android.content.Context;
import android.os.SystemClock;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

/**
 * Each approved Mac has a separate device identity, encrypted cache and failure budget.
 * Only local observations travel upstream. A remote snapshot is never relayed to another Mac.
 * Legacy photo links do not opt in to sharing a device inventory on upgrade.
 */
final class MacDirectory {
    private static final byte[] AAD="genie.devices.v1".getBytes(StandardCharsets.UTF_8);
    private static final Map<String,Link> links=new LinkedHashMap<>();
    private static final ScheduledExecutorService io=Executors.newScheduledThreadPool(3);
    private static final int LIMIT=8;
    private static volatile String view="{\"devices\":[]}";
    private static boolean loaded;
    private static int generation,read;
    private static ScheduledFuture<?> next,early;
    private static final class Link {
        final String id,name,address,token;
        final MacWire wire;
        boolean busy;
        int failures,reported;
        long retry,stored,legacyUntil;
        JSONObject cache;
        Link(String id,String name,String address,String token,MacWire wire,JSONObject cache){
            this.id=id;this.name=name;this.address=address;this.token=token;this.wire=wire;this.cache=cache;
        }
        boolean extra(){return !address.isEmpty();}
        String title(){
            try{return cache.getJSONArray("devices").getJSONObject(0).getString("name");}
            catch(Exception e){return "Mac";}
        }
    }
    static String view(){return view;}
    static synchronized boolean active(MacWire w){return w!=null&&links.containsKey(w.pin);}
    static synchronized boolean owns(MacWire w){Link l=links.get(w.pin);return l!=null&&l.wire==w;}
    static synchronized boolean primaryPhone(MacWire w){
        Link l=w==null?null:links.get(w.pin);
        return l!=null&&l.wire==w&&!l.extra()&&l.cache!=null&&l.cache.optBoolean("primary",false);
    }
    static synchronized boolean secondaryPhone(MacWire w){
        Link l=w==null?null:links.get(w.pin);
        return l!=null&&l.cache!=null&&!l.cache.optBoolean("primary",true);
    }
    static synchronized Map<String,String> extras(){
        Map<String,String> out=new LinkedHashMap<>();
        for(Link l:links.values())if(l.extra())out.put(l.id,l.title());
        return out;
    }
    static synchronized String primaryTitle(MacWire w){
        Link l=w==null?null:links.get(w.pin);
        return l==null?"Mac":l.title();
    }
    private static AtomicFile file(Context c,String id){
        return new AtomicFile(new File(c.getNoBackupFilesDir(),"directory-"+id));
    }
    private static void save(Context c,Link l)throws Exception{
        JSONObject stored=new JSONObject().put("name",l.name).put("pin",l.wire.pin).put("id",l.id)
            .put("address",l.address).put("token",l.token).put("cache",l.cache);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,MacPhotos.secret(true));
        cipher.updateAAD(AAD);
        byte[] data=cipher.doFinal(stored.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile f=file(c,l.id);FileOutputStream out=f.startWrite();
        try{out.write(cipher.getIV());out.write(data);f.finishWrite(out);}
        catch(Exception e){f.failWrite(out);throw e;}
        l.stored=SystemClock.elapsedRealtime();
    }
    static synchronized void restore(Context c){
        if(loaded)return;
        File[] files=c.getNoBackupFilesDir().listFiles((dir,name)->name.matches("directory-[0-9a-f]{32}"));
        if(files==null)return;
        for(File f:files){
            if(links.size()>=LIMIT)break;
            try{
                if(f.length()>768*1024)continue;
                byte[] data=new AtomicFile(f).readFully();
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE,MacPhotos.secret(false),new GCMParameterSpec(128,data,0,12));
                cipher.updateAAD(AAD);
                JSONObject d=new JSONObject(new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8));
                String id=d.getString("id"),addr=d.getString("address"),secret=d.getString("token");
                if(!f.getName().equals("directory-"+id))continue;
                MacWire wire=addr.isEmpty()?MacPhotos.connection():MacPhotos.wire(addr,secret);
                if(wire==null||!wire.pin.equals(d.getString("pin"))||links.containsKey(wire.pin))continue;
                links.put(wire.pin,new Link(id,d.getString("name"),addr,secret,wire,d.optJSONObject("cache")));
            }catch(Exception ignored){}
        }
        loaded=true;
        render();
    }
    static synchronized void checkNew(Context c,MacWire wire)throws Exception{
        restore(c);
        MacWire current=MacPhotos.connection();
        if(links.size()>=LIMIT||active(wire)||(current!=null&&current.pin.equals(wire.pin)))throw new IOException();
    }
    static synchronized void allow(Context c,MacWire wire,String name,String addr,String secret)throws Exception{
        restore(c);
        if(wire==null||active(wire)||links.size()>=LIMIT||addr.isEmpty()&&!MacPhotos.current(wire))throw new IOException();
        Link link=new Link(DeviceRoster.id(),name,addr,secret,wire,null);
        DeviceRoster.report(link.id,name,new JSONArray());
        save(c,link);
        links.put(wire.pin,link);
        render();
    }
    static synchronized void remove(Context c,MacWire w){
        if(w==null)return;
        Link link=links.get(w.pin);
        if(link==null||link.wire!=w)return;
        links.remove(w.pin);
        file(c,link.id).delete();
        render();
    }
    static void retryReset(Runnable task,int seconds){io.schedule(task,seconds,TimeUnit.SECONDS);}
    static synchronized void cleanupReset(Context c,String id){
        for(Link l:links.values())if(l.id.equals(id))return;
        file(c,id).delete();
    }
    static synchronized void forgetExtra(Context c,String id){
        for(Link l:new ArrayList<>(links.values()))if(l.extra()&&l.id.equals(id)){
            remove(c,l.wire);
            io.execute(()->{try{l.wire.send("unlink",MacPhotos.EMPTY,null);}catch(Exception ignored){}finally{l.wire.close();}});
        }
    }
    private static void render(){
        try{
            JSONArray devices=new JSONArray();
            Set<String> used=new HashSet<>();
            for(Link l:links.values()){
                JSONArray rows=l.cache==null?null:l.cache.optJSONArray("devices");
                if(rows==null||rows.length()==0){
                    devices.put(new JSONObject().put("kind","mac").put("id",l.id).put("name","Mac")
                        .put("lastSeen",0).put("services",new JSONArray()));
                }else for(int i=0;i<rows.length();i++){
                    JSONObject row=rows.getJSONObject(i);
                    if(used.add(row.getString("id")))devices.put(row);
                }
            }
            view=new JSONObject().put("devices",devices).toString();
        }catch(Exception e){view="{\"devices\":[]}";}
    }
    static synchronized void resume(Context c){
        stop();
        if(links.isEmpty())return;
        int run=generation;
        Context app=c.getApplicationContext();
        early=io.schedule(()->sample(app,run,0),0,TimeUnit.SECONDS);
        next=io.scheduleWithFixedDelay(()->sample(app,run,-1),15,15,TimeUnit.SECONDS);
    }
    private static boolean due(Link l,int run,int attempt,long now){
        return l.retry<=now&&(attempt<0||l.reported!=run);
    }
    private static synchronized void sample(Context app,int run,int attempt){
        if(run!=generation||links.isEmpty()||app.getSystemService(KeyguardManager.class).isDeviceLocked())return;
        long now=SystemClock.elapsedRealtime();
        boolean pending=false,ready=false;
        for(Link l:links.values())if(due(l,run,attempt,now)){
            pending=true;
            if(!l.busy)ready=true;
        }
        // The page can be starting, or the Mac may still be registering its
        // own report (412). Arm before asking in case the callback never arrives.
        // Try at 1, 3 and 7 seconds only for peers still missing their first report.
        if(pending&&attempt>=0&&attempt<3)
            early=io.schedule(()->sample(app,run,attempt+1),1L<<attempt,TimeUnit.SECONDS);
        if(!ready)return;
        int ticket=++read;
        MacPhotos.main.post(()->{
            synchronized(MacDirectory.class){if(run!=generation||ticket!=read)return;}
            GenieSurface.deviceServices(raw->{
                if(raw==null||raw.length()>16384)return;
                try{
                    JSONArray services=DeviceRoster.services(new JSONArray(raw));
                    synchronized(MacDirectory.class){
                        if(run!=generation||ticket!=read)return;
                        for(Link l:links.values())if(!l.busy&&due(l,run,attempt,SystemClock.elapsedRealtime())){
                            l.busy=true;io.execute(()->exchange(app,l,services,run));
                        }
                    }
                }catch(Exception ignored){}
            });
        });
    }
    static synchronized void stop(){
        generation++;
        if(next!=null)next.cancel(false);
        if(early!=null)early.cancel(false);
        next=early=null;
    }
    private static void exchange(Context app,Link l,JSONArray services,int run){
        try{
            synchronized(MacDirectory.class){if(generation!=run||!owns(l.wire))return;}
            if(app.getSystemService(KeyguardManager.class).isDeviceLocked())return;
            JSONObject report=DeviceRoster.report(l.id,l.name,services);
            boolean capable=!l.extra()&&MacPhotos.current(l.wire)&&SystemClock.elapsedRealtime()>=l.legacyUntil;
            if(capable)report.put("resetSupported",true);
            MacWire.Reply r=l.wire.send("directory",report.toString().getBytes(StandardCharsets.UTF_8),null);
            if(capable&&r.status==400){
                // Older Macs reject new keys. Probe again later in case the Mac was upgraded.
                synchronized(MacDirectory.class){if(generation!=run||!owns(l.wire))return;}
                capable=false;
                report.remove("resetSupported");
                r=l.wire.send("directory",report.toString().getBytes(StandardCharsets.UTF_8),null);
                if(r.status==200)l.legacyUntil=SystemClock.elapsedRealtime()+60000;
            }
            String nonce;
            synchronized(MacDirectory.class){
                if(!owns(l.wire))return;
                if(r.status==403||r.status==412){
                    if(l.cache!=null){l.cache=null;file(app,l.id).delete();save(app,l);render();}
                    if(r.status==403){l.failures=5;l.retry=SystemClock.elapsedRealtime()+120000;}
                    return;
                }
                if(r.status!=200)throw new IOException();
                boolean previous=primaryPhone(l.wire);
                JSONObject reply=new JSONObject(r.text());
                JSONObject cache=DeviceRoster.validate(reply,l.id,System.currentTimeMillis());
                nonce=MacReset.requested(reply,cache,capable);
                l.cache=cache;
                if(nonce==null){
                    if(!l.extra()&&(previous!=primaryPhone(l.wire)||l.reported!=run))
                        MacPhotos.main.post(()->MacInbox.directoryReady(l.wire));
                    l.reported=run;l.retry=0;l.failures=0;render();
                    if(l.stored==0||SystemClock.elapsedRealtime()-l.stored>=60000)save(app,l);
                }
            }
            // Respect the MacPhotos -> MacDirectory lock order, even on manual unlink races.
            if(nonce!=null)MacPhotos.remoteReset(app,l.wire,l.id,nonce);
        }catch(Exception ignored){
            synchronized(MacDirectory.class){
                l.retry=SystemClock.elapsedRealtime()+Math.min(180000L,5000L<<Math.min(6,++l.failures));
            }
        }finally{synchronized(MacDirectory.class){l.busy=false;}}
    }
}
