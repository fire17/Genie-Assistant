package io.akeyo.genie.qa;

import android.content.Context;
import android.util.AtomicFile;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

/** The pairing capability and the account grant have separate lifetimes.
 * Only native code may enable the grant. Never expose bearer or account ID to JS.
 */
final class MacAccount {
    private static volatile Grant grant;
    private static volatile boolean busy;
    private static long retryAt;
    private static int delay;
    private static final class Grant {
        final String pin,scope,id,name,rename;
        final long revision;
        final boolean organize;
        Grant(String pin,String scope,String id,String name,String rename,long revision,boolean organize){
            this.organize=organize;
            this.pin=pin;this.scope=scope;this.id=id;this.name=name;this.rename=rename;this.revision=revision;
        }
    }
    static boolean enabled(){return grant!=null;}
    private static long generation;
    static synchronized long generation(){return generation;}
    static synchronized boolean available(long expected){return generation==expected&&grant==null;}
    private static File optOut(Context c){return new File(c.getNoBackupFilesDir(),"mac-profile-opt-out");}
    static boolean personalDefault(Context c){return !optOut(c).exists();}
    static void rememberOptOut(Context c){
        try{optOut(c).createNewFile();}catch(IOException ignored){}
    }
    static synchronized void acceptPersonal(Context c,MacWire w,GenieIdentity own)throws Exception{
        if(grant!=null||!MacPhotos.current(w))throw new IOException();
        store(c,new Grant(w.pin,UUID.randomUUID().toString(),own.id,own.name,"",0,false));
        retryAt=0;
        optOut(c).delete();
    }
    static String name(){Grant g=grant;return g==null?"":g.rename.isEmpty()?g.name:g.rename;}
    static String identifier(){Grant g=grant;return g==null?"":g.id;}
    private static AtomicFile file(Context c){return new AtomicFile(new File(c.getNoBackupFilesDir(),"genie-mac-grant.v1"));}
    private static void store(Context c,Grant g)throws Exception{
        JSONObject value=new JSONObject().put("pin",g.pin).put("scope",g.scope).put("id",g.id)
            .put("revision",g.revision).put("name",g.name).put("rename",g.rename).put("organize",g.organize);
        byte[] encrypted=MacPhotos.seal(value.toString().getBytes(StandardCharsets.UTF_8));
        AtomicFile file=file(c);
        FileOutputStream out=file.startWrite();
        try{out.write(encrypted);file.finishWrite(out);}
        catch(Exception e){file.failWrite(out);throw e;}
        grant=g;
    }
    static synchronized void restore(Context c,MacWire w){
        if(!file(c).getBaseFile().exists())return;
        try{
            JSONObject p=new JSONObject(new String(MacPhotos.open(file(c).readFully()),StandardCharsets.UTF_8));
            if(p.getString("pin").equals(w.pin))grant=new Grant(w.pin,p.getString("scope"),p.getString("id"),p.getString("name"),p.getString("rename"),p.getLong("revision"),p.optBoolean("organize",false));
        }catch(Exception ignored){grant=null;}
    }
    static void enable(Context c,MacWire w)throws Exception{
        if(w==null||!MacPhotos.current(w))throw new IOException();
        GenieIdentity own=GenieIdentity.read(c);
        if(own!=null){
            MacWire.Reply start=w.send("sync",MacPhotos.EMPTY,null);
            if(start.status!=200||!own.id.equals(new JSONObject(start.text()).getJSONObject("account").getString("id"))||!MacPhotos.current(w))throw new IOException();
        }
        synchronized(MacAccount.class){
            if(grant==null&&MacPhotos.current(w))store(c,new Grant(w.pin,UUID.randomUUID().toString(),"","","",0,false));
        }
        retryAt=0;
    }
    static synchronized void rename(Context c,String name)throws Exception{
        Grant g=grant;
        if(g==null||g.id.isEmpty()||name.isEmpty()||name.length()>40||name.matches(".*[\\p{Cc}\\p{Cf}].*"))throw new IOException();
        store(c,new Grant(g.pin,g.scope,g.id,g.name,name.equals(g.name)?"":name,g.revision,g.organize));
        retryAt=0;
    }
    static boolean organizing(){Grant g=grant;return g!=null&&g.organize;}
    static synchronized void organize(Context c,MacWire w,boolean on)throws Exception{
        Grant g=grant;
        if(g==null||g.id.isEmpty()||!MacPhotos.current(w))throw new IOException();
        store(c,new Grant(g.pin,UUID.randomUUID().toString(),g.id,g.name,g.rename,g.revision,on));
        retryAt=0;
    }
    static synchronized void clear(Context c){
        generation++;
        grant=null;
        file(c).delete();
    }
    // The application calls this only on the foreground UI queue.
    static void tick(Context app,MacWire w){
        Grant g=grant;
        if(g==null||busy||!MacPhotos.current(w)||!w.pin.equals(g.pin)||android.os.SystemClock.elapsedRealtime()<retryAt)return;
        busy=true;
        if(!g.organize){read(app,w,g,false);return;}
        MacPhotos.network.execute(()->{
            boolean approved=false;
            try{approved=g==grant&&MacPhotos.current(w)&&"inbox".equals(w.send("options",MacPhotos.EMPTY,null).text());}
            catch(Exception ignored){}
            boolean full=approved;
            MacPhotos.main.post(()->read(app,w,g,full));
        });
    }
    private static void read(Context app,MacWire w,Grant g,boolean organize){
        if(g!=grant||!MacPhotos.current(w)){busy=false;return;}
        GenieSurface.macSettings("request",JSONObject.quote(g.scope)+","+organize,request->{
            if(request==null||request.equals("null")||request.length()>1048576||g!=grant){busy=false;return;}
            MacPhotos.network.execute(()->{
                try{
                    if(grant!=g||!MacPhotos.current(w))return;
                    JSONObject packet=new JSONObject(request);
                    String id=g.id;
                    if(id.isEmpty()){
                        MacWire.Reply start=w.send("sync",MacPhotos.EMPTY,null);
                        if(start.status!=200)throw new IOException();
                        id=new JSONObject(start.text()).getJSONObject("account").getString("id");
                    }
                    if(!id.matches("[0-9a-f]{32}")||grant!=g||!MacPhotos.current(w))return;
                    if(g.id.isEmpty()){
                        GenieIdentity own=GenieIdentity.read(app);
                        if(own!=null&&!id.equals(own.id))throw new IOException();
                    }
                    JSONObject set=packet.getJSONObject("set");
                    if(!g.rename.isEmpty())set.put("name",g.rename);
                    long base=packet.getLong("base");
                    if(!g.rename.isEmpty())base=Math.min(base,g.revision);
                    JSONObject edit=new JSONObject().put("id",id).put("base",base).put("set",set);
                    if(organize)edit.put("owners",packet.getString("owners"));
                    MacWire.Reply reply=w.send(organize?"inbox":"sync",edit.toString().getBytes(StandardCharsets.UTF_8),null);
                    if(reply.status!=200&&reply.status!=204)throw new IOException();
                    delay=0;
                    if(reply.status==204)return;
                    JSONObject response=new JSONObject(reply.text()),account=response.getJSONObject("account");
                    if(!id.equals(account.getString("id")))return;
                    long version=account.getLong("revision");
                    JSONObject fields=account.getJSONObject("fields");
                    String name=fields.getString("name");fields.remove("name");
                    if(name.length()>96||version<g.revision)return;
                    Grant updated=new Grant(g.pin,g.scope,id,name,"",version,g.organize);
                    synchronized(MacAccount.class){
                        if(grant!=g||!MacPhotos.current(w))return;
                        if(!g.id.equals(id)||!g.name.equals(name)||g.revision!=version||!g.rename.isEmpty())store(app,updated);
                        else updated=g;
                    }
                    if(!g.name.equals(name)){
                        GenieIdentity own=GenieIdentity.read(app);
                        if(own!=null&&own.id.equals(id)&&name.codePointCount(0,name.length())<=40)GenieIdentity.keep(app,id,name);
                    }
                    Grant current=updated;
                    JSONObject result=new JSONObject().put("scope",g.scope).put("fields",fields).put("revision",version)
                        .put("sent",packet.getJSONObject("sent")).put("conflicts",response.optJSONArray("conflicts")!=null);
                    // Base64 avoids interpreting server-provided text as JavaScript.
                    String encoded=android.util.Base64.encodeToString(result.toString().getBytes(StandardCharsets.UTF_8),android.util.Base64.NO_WRAP);
                    MacPhotos.main.post(()->{
                        if(current==grant&&MacPhotos.current(w))GenieSurface.macSettings("apply",JSONObject.quote(encoded),ignored->{});
                    });
                }catch(Exception e){
                    delay=delay==0?5:Math.min(60,delay*2);
                    retryAt=android.os.SystemClock.elapsedRealtime()+delay*1000L;
                }finally{busy=false;}
            });
        });
    }
}
