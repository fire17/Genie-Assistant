package io.akeyo.genie.qa;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** Only freshly listed outputs may be returned as drafts. The native gesture
 * selects one opaque offer. A continuation never accepts a path, arbitrary
 * offset or chunk length. No descriptor survives a read or an abandoned job. */
final class PhoneAgentReturn {
    private static final int CHUNK=3*32*1024;
    private static final class Output {
        final File file;
        final BasicFileAttributes identity;
        Output(File file)throws IOException{
            this.file=file;
            identity=stat();
        }
        BasicFileAttributes stat()throws IOException{
            BasicFileAttributes a=Files.readAttributes(file.toPath(),BasicFileAttributes.class,LinkOption.NOFOLLOW_LINKS);
            if(!a.isRegularFile()||!file.getAbsoluteFile().equals(file.getCanonicalFile()))throw new IOException("invalid-path");
            return a;
        }
        void verify()throws IOException{
            BasicFileAttributes now=stat();
            if(!Objects.equals(identity.fileKey(),now.fileKey())||identity.size()!=now.size()||
                    !identity.lastModifiedTime().equals(now.lastModifiedTime()))throw new IOException("invalid-path");
        }
    }
    private final Map<String,Output> offers=new HashMap<>();
    private String room,provider,owner,ticket;
    private long touched,offset;
    private Output current;

    private static String key(){return UUID.randomUUID().toString().replace("-","");}
    synchronized void clear(){
        offers.clear();current=null;room=provider=owner=ticket=null;offset=0;
    }
    synchronized JSONObject list(PhoneAgentWorkspace ws,int offset,String room,String provider,String owner)throws Exception{
        clear();
        if(owner.isEmpty())throw new IOException("signin");
        JSONObject result=ws.files(offset);
        JSONArray rows=result.getJSONArray("files");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            String path=row.getString("path");
            if(path.startsWith("out/")&&row.getLong("bytes")>0){
                String offer=key();
                offers.put(offer,new Output(ws.resolve(path)));
                row.put("offer",offer);
            }
        }
        this.room=room;this.provider=provider;this.owner=owner;
        touched=System.nanoTime();return result;
    }
    private void authorize(String room,String provider,String owner)throws IOException{
        if(!room.equals(this.room)||!provider.equals(this.provider)||owner.isEmpty()||!owner.equals(this.owner)
                ||System.nanoTime()-touched>300_000_000_000L)throw new IOException("media-expired");
    }
    synchronized JSONObject begin(String room,String provider,String owner,String offer)throws Exception{
        authorize(room,provider,owner);
        Output choice=offers.get(offer);
        if(choice==null)throw new IOException("invalid-path");
        choice.verify();offers.clear();current=choice;ticket=key();offset=0;touched=System.nanoTime();
        return new JSONObject().put("ticket",ticket).put("name",choice.file.getName()).put("size",choice.identity.size());
    }
    synchronized JSONObject chunk(String room,String provider,String owner,String ticket,long position)throws Exception{
        authorize(room,provider,owner);
        if(current==null||!ticket.equals(this.ticket)||offset!=position||
            System.nanoTime()-touched>30_000_000_000L)throw new IOException("media-expired");
        current.verify();
        ByteBuffer b=ByteBuffer.allocate((int)Math.min(CHUNK,current.identity.size()-offset));
        try(FileChannel source=FileChannel.open(current.file.toPath(),StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS)){
            source.position(offset);
            while(b.hasRemaining())if(source.read(b)<=0)throw new IOException("invalid-path");
        }
        current.verify();
        offset+=b.position();touched=System.nanoTime();
        JSONObject out=new JSONObject().put("offset",offset).put("data",Base64.getEncoder().encodeToString(b.array()));
        if(offset==current.identity.size())clear();
        return out;
    }
}
