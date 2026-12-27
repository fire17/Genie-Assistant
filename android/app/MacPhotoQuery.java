package io.akeyo.genie.qa;

import java.io.IOException;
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
    // Only read the release guards here. The engine validates every field of the exact JSON.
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
    // Older Macs reject the capability probe. They continue to get just
    // the photo-only protocol and corresponding native endpoint.
    static final class Preview {
        private long checkAt;
        private String route="";
        Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native photos,Native media)throws Exception{
            if(choice.photoGrant.isEmpty()||!active.getAsBoolean())return Status.PAUSED;
            long now=clock.getAsLong();
            String next=route;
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
            }
            if(!route.equals(next)){
                stop(wire);route=next;
            }
            if(check)checkAt=now+60000;
            boolean clips=choice.media&&route.equals("media");
            return MacPhotoQuery.poll(wire,choice,active,clock,clips?media:photos,clips);
        }
        void stop(MacWire wire)throws IOException{
            String previous=route;
            route="";checkAt=0;
            if(!previous.isEmpty())wire.send(previous+"-stop",EMPTY,null);
        }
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
        return poll(wire,choice,active,clock,engine,choice.media);
    }
    private static Status poll(MacWire wire,MacInboxConsent choice,BooleanSupplier active,LongSupplier clock,Native engine,boolean media)throws Exception{
        if(choice.photoGrant.isEmpty()||!active.getAsBoolean()||!owner(engine,choice.owner))return Status.PAUSED;
        String route=media?"media":"photo";
        String bound=MacWire.hex(MessageDigest.getInstance("SHA-256").digest(ascii(choice.owner+":"+wire.snapshotScope+":"+choice.photoGrant)));
        String lease=choice.photoGrant+"\n"+bound;
        long start=clock.getAsLong();
        if(!active.getAsBoolean())return Status.PAUSED;
        MacWire.Reply pull=wire.send(route+"-pull",ascii(lease),null);
        if(pull.status==204)return Status.IDLE;
        if(pull.status==412||pull.status==403)return Status.STOPPED;
        if(pull.status!=200)throw new IOException();
        byte[] query=null,answer=null,result=null;
        try{
            String json=pull.text();
            Matcher id=ID.matcher(json),photo=PHOTO.matcher(json),ttl=TTL.matcher(json);
            if(!id.find()||!photo.find()||!ttl.find())return Status.FAILED;
            int limit=Integer.parseInt(ttl.group(1));
            long age=clock.getAsLong()-start;
            if(limit>30000||age<0||age>=limit||!active.getAsBoolean())return Status.PAUSED;
            query=join(choice.owner+"/"+bound+"/"+age+"\n",pull.bytes);
            answer=engine.call(query);
            boolean ok=valid(answer,id.group(1),photo.group(1).isEmpty(),media);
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
}
