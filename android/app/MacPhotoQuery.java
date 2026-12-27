package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Pull at most one explicit photo or media request. There is no queue or media cache on the phone. */
final class MacPhotoQuery {
    interface Native {byte[] call(byte[] input);}
    enum Status {PAUSED, IDLE, STOPPED, SENT, FAILED}
    private static final byte[] EMPTY=new byte[0];
    private static final int PART=1<<20, MAX_CLIP=16<<20;
    private static final int TAG_LENGTH=38, PART_HEADER=TAG_LENGTH+4, DIGEST_LENGTH=32;
    // Only read the release guards here. The engine validates every field of the exact JSON.
    private static final Pattern PARTS=Pattern.compile("\"v\":2[,}]");
    private static final Pattern ID=Pattern.compile("\"id\":\"([a-f0-9]{32})\"");
    private static final Pattern TTL=Pattern.compile("\"ttlMs\":([1-9][0-9]{0,4})[,}]");
    private static final Pattern PHOTO=Pattern.compile("\"photo\":\"([a-f0-9]{64}|)\"");
    private static byte[] ascii(String s){return s.getBytes(StandardCharsets.US_ASCII);}
    private static byte[] join(String header,byte[] body){
        byte[] prefix=ascii(header);
        byte[] packet=Arrays.copyOf(prefix,prefix.length+body.length);
        System.arraycopy(body,0,packet,prefix.length,body.length);
        return packet;
    }
    private static boolean owner(Native engine,String expected){
        byte[] actual=engine.call(EMPTY);
        if(actual==null)return false;
        try{return Arrays.equals(actual,ascii(expected));}
        finally{Arrays.fill(actual,(byte)0);}
    }

    // One instance per active grant, used only on the preview worker.
    // Check each capability independently. Older peers stay on the
    // matching single-result media or photo-only channel.
    static final class Preview {
        private long checkAt;
        private boolean chunks,portraits;
        private String route="";
        Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native photos,Native media)throws Exception{
            if(choice.photoGrant.isEmpty()||!active.getAsBoolean())return Status.PAUSED;
            long now=clock.getAsLong();
            String next=route;
            boolean nextChunks=choice.largeMedia&&chunks;
            boolean nextPortraits=choice.media&&portraits;
            boolean check=choice.media&&(route.isEmpty()||now>=checkAt);
            if(!choice.media)next="photo";
            else if(check){
                if(!owner(media,choice.owner)||!active.getAsBoolean())return Status.PAUSED;
                MacWire.Reply probe=wire.send("archive",ascii("{\"v\":1,\"feature\":\"media\"}"),null);
                if(!active.getAsBoolean())return Status.PAUSED;
                if(probe.status==400)next="photo";
                else if(probe.status==200&&choice.photoGrant.equals(probe.text()))next="media";
                else if(probe.status==403||probe.status==412||probe.status==200)return Status.STOPPED;
                else return Status.FAILED;
                nextChunks=false;
                if(next.equals("media")&&choice.largeMedia){
                    MacWire.Reply large=wire.send("archive",ascii("{\"v\":1,\"feature\":\"clip16\"}"),null);
                    if(!active.getAsBoolean())return Status.PAUSED;
                    if(large.status==200&&choice.photoGrant.equals(large.text()))nextChunks=true;
                    else if(large.status==403||large.status==412||large.status==200)return Status.STOPPED;
                    else if(large.status!=400)return Status.FAILED;
                }
                nextPortraits=false;
                if(next.equals("media")){
                    // A Mac without this extension keeps precisely its original lease.
                    MacWire.Reply icons=wire.send("archive",ascii("{\"v\":1,\"feature\":\"portraits\"}"),null);
                    if(!active.getAsBoolean())return Status.PAUSED;
                    if(icons.status==200&&choice.photoGrant.equals(icons.text()))nextPortraits=true;
                    else if(icons.status==403||icons.status==412||icons.status==200)return Status.STOPPED;
                }
            }
            if(!route.equals(next)||chunks!=nextChunks){
                stop(wire);route=next;chunks=nextChunks;
            }
            portraits=nextPortraits;
            if(check)checkAt=now+60000;
            boolean clips=choice.media&&route.equals("media");
            return MacPhotoQuery.poll(wire,choice,active,clock,clips?media:photos,clips,chunks,portraits);
        }
        void stop(MacWire wire)throws IOException{
            String previous=route;
            route="";checkAt=0;chunks=portraits=false;
            if(!previous.isEmpty())wire.send(previous+"-stop",EMPTY,null);
        }
    }

    private static boolean validPortraits(byte[] reply,String id){
        String prefix=id+"\nportraits\n";
        return reply!=null&&reply.length>=prefix.length()+2&&reply.length<=prefix.length()+491520
            &&prefix.equals(new String(reply,0,prefix.length(),StandardCharsets.US_ASCII))
            &&reply[prefix.length()]=='['&&reply[reply.length-1]==']';
    }
    private static boolean valid(byte[] answer,String id,boolean index,boolean media){
        if(answer==null||answer.length<41||answer.length>39+(index?8192:2*1024*1024))return false;
        String head=new String(answer,0,39,StandardCharsets.US_ASCII);
        if(!index&&media&&(head.equals(id+"\naudio\n")||head.equals(id+"\nvoice\n")||head.equals(id+"\nvideo\n")))return true;
        if(!head.equals(id+"\n"+(index?"index\n":"image\n")))return false;
        int end=answer.length-1;
        // Only the native engine produces the bounded metadata and normalizes each JPEG.
        if(index)return answer[39]=='['&&answer[end]==']';
        return end>=42&&answer[39]==(byte)0xff&&answer[40]==(byte)0xd8
            &&answer[end-1]==(byte)0xff&&answer[end]==(byte)0xd9;
    }
    static Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native engine)throws Exception{
        return poll(wire,choice,active,clock,engine,choice.media,false,false);
    }
    private static Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native engine,boolean media,boolean chunks,boolean portraits)throws Exception{
        if(choice.photoGrant.isEmpty()||!active.getAsBoolean()||!owner(engine,choice.owner))return Status.PAUSED;
        String route=media?"media":"photo";
        String bound=MacWire.hex(MessageDigest.getInstance("SHA-256").digest(ascii(choice.owner+":"+wire.snapshotScope+":"+choice.photoGrant)));
        String lease=choice.photoGrant+"\n"+bound;
        long start=clock.getAsLong();
        if(!active.getAsBoolean())return Status.PAUSED;
        chunks=chunks&&media&&choice.largeMedia;
        // Bit 0 adds contact thumbnails. Bit 1 remains the 16 MiB clip capability.
        int flags=(chunks?2:0)+(media&&portraits?1:0);
        MacWire.Reply pull=wire.send(route+"-pull",ascii(flags==0?lease:lease+"\n"+flags),null);
        if(pull.status==204)return Status.IDLE;
        if(pull.status==412||pull.status==403)return Status.STOPPED;
        if(pull.status!=200)throw new IOException();
        byte[] query=null,answer=null,result=null;
        try{
            String json=pull.text();
            Matcher id=ID.matcher(json),photo=PHOTO.matcher(json),ttl=TTL.matcher(json);
            boolean faces=json.contains("\"v\":3,")||json.contains("\"v\":3}");
            if(!id.find()||!ttl.find()||(faces?(!media||!portraits||photo.find()):!photo.find()))return Status.FAILED;
            int limit=Integer.parseInt(ttl.group(1));
            long age=clock.getAsLong()-start;
            if(age<0||age>=limit||!active.getAsBoolean())return Status.PAUSED;
            if(faces&&(limit>15000||PARTS.matcher(json).find()))return Status.FAILED;
            if(!faces&&PARTS.matcher(json).find()){
                if(!chunks||photo.group(1).isEmpty()||limit>90000)return Status.FAILED;
                return sendParts(wire,choice,active,clock,engine,lease,bound,start,limit,id.group(1),pull.bytes);
            }
            if(limit>30000)return Status.PAUSED;
            query=join(choice.owner+"/"+bound+"/"+age+"\n",pull.bytes);
            answer=engine.call(query);
            boolean ok=faces?validPortraits(answer,id.group(1)):valid(answer,id.group(1),photo.group(1).isEmpty(),media);
            if(!active.getAsBoolean()||!owner(engine,choice.owner))return Status.PAUSED;
            result=join(lease+"\n",ok?answer:ascii(id.group(1)+"\nfailed\n"));
            age=clock.getAsLong()-start;
            if(age<0||age>=limit||!active.getAsBoolean())return Status.PAUSED;
            int code=wire.send(route+"-result",result,null,()->{
                long elapsed=clock.getAsLong()-start;
                return elapsed>=0&&elapsed<limit&&active.getAsBoolean()&&owner(engine,choice.owner);
            }).status;
            return ok&&code==204?Status.SENT:Status.FAILED;
        }finally{
            Arrays.fill(pull.bytes,(byte)0);
            if(query!=null)Arrays.fill(query,(byte)0);
            if(answer!=null)Arrays.fill(answer,(byte)0);
            if(result!=null)Arrays.fill(result,(byte)0);
        }
    }
    // Keep large data out of the Java heap except for the current piece.
    // Every dispatch rechecks consent, live account and the original TTL.
    private static Status sendParts(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,
                                    Native engine,String lease,String bound,long start,int limit,String id,byte[] request)throws Exception{
        String prefix=choice.owner+"/"+bound+"/";
        BooleanSupplier allowed=()->{
            long elapsed=clock.getAsLong()-start;
            return elapsed>=0&&elapsed<limit&&active.getAsBoolean()&&owner(engine,choice.owner);
        };
        try{
            for(int offset=0;offset<MAX_CLIP;offset+=PART){
                if(!allowed.getAsBoolean())return Status.PAUSED;
                byte[] query=join(prefix+(clock.getAsLong()-start)+"/"+offset+"\n",request);
                byte[] piece=null,frame=null;
                try{
                    piece=engine.call(query);
                    if(!allowed.getAsBoolean())return Status.PAUSED;
                    String tag=piece!=null&&piece.length>=PART_HEADER?new String(piece,0,TAG_LENGTH,StandardCharsets.US_ASCII):"";
                    boolean last=tag.equals(id+"\nlast\n");
                    int count=piece==null?0:piece.length-PART_HEADER-(last?DIGEST_LENGTH:0);
                    boolean valid=(last?offset>=2*PART&&count>0&&count<=PART:
                        tag.equals(id+"\npart\n")&&count==PART&&offset<MAX_CLIP-PART)
                        &&ByteBuffer.wrap(piece).getInt(TAG_LENGTH)==offset;
                    frame=join(lease+"\n",valid?piece:ascii(id+"\nfailed\n"));
                    int code=wire.send("media-result",frame,null,allowed).status;
                    if(!valid||code!=204)return Status.FAILED;
                    if(last)return Status.SENT;
                }finally{
                    Arrays.fill(query,(byte)0);
                    if(piece!=null)Arrays.fill(piece,(byte)0);
                    if(frame!=null)Arrays.fill(frame,(byte)0);
                }
            }
            return Status.FAILED;
        }finally{
            // Local release also runs on lock, cancellation, or lost ack.
            byte[] release=join(prefix+"0/end\n",request);
            try{engine.call(release);}finally{Arrays.fill(release,(byte)0);}
        }
    }
}
