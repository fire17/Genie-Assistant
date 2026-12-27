package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.function.LongSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** One explicit tap on matching digits. No retry after a lost acknowledgement. */
final class MacPairApproval {
    enum Result { WAIT, LINKED, STOPPED }
    static final int WAIT_MS=60000, RETRY_MS=1200;
    private final MacWire candidate;
    private final String digits;
    final String label;
    private final LongSupplier clock;
    private final long deadline;
    private volatile boolean stopped;
    private boolean retry,completed;
    private final Invitation invitation;
    private final boolean profile,statusOnly;

    /** A one-use invitation never becomes part of the saved connection address. */
    static final class Invitation {
        private static final Pattern FORMAT=Pattern.compile("genie-mac://connect/v3/([0-9.]{7,15}/[1-9][0-9]{3,4}/)?([0-9a-f]{64})/([0-9a-f]{64})(/extra)?");
        final String address;
        final boolean extra;
        private byte[] secret;
        private Invitation(Matcher m){
            // MacWire rechecks the private IP, port and certificate pin before any request.
            address="genie-mac://connect/"+(m.group(1)==null?"v2/":"v1/"+m.group(1))+m.group(2);
            extra=m.group(4)!=null;
            secret=m.group(3).getBytes(StandardCharsets.US_ASCII);
        }
        static Invitation parse(String uri)throws IOException{
            // v1/v2 go through the original strict MacWire parser.
            if(!uri.startsWith("genie-mac://connect/v3/"))return null;
            Matcher m=FORMAT.matcher(uri);
            if(!m.matches())throw new IOException();
            return new Invitation(m);
        }
        synchronized void discard(){
            if(secret!=null)Arrays.fill(secret,(byte)0);
            secret=null;
        }
        private synchronized byte[] consume(MacWire target,String digits,boolean profile,boolean statusOnly,String label)throws IOException{
            if(secret==null||!address.equals(target.endpoint())||profile&&(extra||statusOnly))throw new IOException();
            // An extra invitation is already status-only. An Android with an existing
            // primary can also explicitly decline primary on a fresh personal Mac.
            String mode=statusOnly&&!extra?"2":profile?"1":"0";
            byte[] fields=("\n"+digits+"\n"+mode+"\n"+label).getBytes(StandardCharsets.UTF_8);
            byte[] body=Arrays.copyOf(secret,secret.length+fields.length);
            System.arraycopy(fields,0,body,secret.length,fields.length);
            discard();
            return body;
        }
    }

    /** A fresh, visible scan may ask for digits once. This path cannot confirm or send a label. */
    static final class Probe {
        static final int LIMIT_MS=27000;
        private final MacWire candidate;
        private final LongSupplier clock;
        private final long deadline;
        private volatile boolean stopped;
        private boolean started;
        static boolean automatic(MacWire wire,boolean paste,boolean fresh,boolean fromHistory){
            return fresh&&!fromHistory&&wire!=null&&(paste||wire.remote());
        }
        Probe(MacWire wire,LongSupplier clock){
            candidate=wire;this.clock=clock;deadline=clock.getAsLong()+LIMIT_MS;
        }
        void stop(){stopped=true;}
        boolean active(){return !stopped&&clock.getAsLong()<deadline;}
        synchronized String read()throws IOException{
            if(started||!active())return null;
            started=true;
            String digits=request(candidate);
            return active()?digits:null;
        }
    }

    static String request(MacWire candidate)throws IOException{
        MacWire.Reply r=candidate.send("request",new byte[0],null);
        if(r.status!=200||!r.text().matches("[0-9]{6}"))throw new IOException();
        return r.text();
    }

    MacPairApproval(MacWire candidate,String digits,String label,LongSupplier clock){
        this(candidate,digits,label,clock,null,false);
    }
    MacPairApproval(MacWire candidate,String digits,String label,LongSupplier clock,Invitation invitation,boolean profile){
        this(candidate,digits,label,clock,invitation,profile,false);
    }
    MacPairApproval(MacWire candidate,String digits,String label,LongSupplier clock,Invitation invitation,boolean profile,boolean statusOnly){
        this.candidate=candidate;this.digits=digits;this.clock=clock;
        this.invitation=invitation;this.profile=profile;this.statusOnly=statusOnly;
        this.label=label.trim().isEmpty()?"Android":label.trim();
        if(!digits.matches("[0-9]{6}")||this.label.length()>40||this.label.matches("(?s).*[\\p{Cc}\\p{Cf}@].*"))
            throw new IllegalArgumentException();
        deadline=clock.getAsLong()+WAIT_MS;
    }
    void stop(){stopped=true;if(invitation!=null)invitation.discard();}
    boolean active(){return !stopped&&clock.getAsLong()<deadline;}

    // Mac returns 403 both before approval and on rejection. Only retry a
    // definitive negative response while this exact invitation is still open.
    Result attempt()throws IOException{
        if(completed||!active())return Result.STOPPED;
        completed=true; // terminal on any I/O exception or malformed response
        if(invitation!=null){
            byte[] body=invitation.consume(candidate,digits,profile,statusOnly,label);
            try{
                if(!active())return Result.STOPPED;
                MacWire.Reply response=candidate.send("confirm-v3",body,null);
                if(response.status==200&&response.text().equals("linked"))return Result.LINKED;
                if(response.status==403||response.status==412)return Result.STOPPED;
                throw new IOException();
            }finally{Arrays.fill(body,(byte)0);}
        }
        if(retry&&!digits.equals(request(candidate)))return Result.STOPPED;
        if(!active())return Result.STOPPED;
        MacWire.Reply reply=candidate.send("confirm",label.getBytes(StandardCharsets.UTF_8),null);
        if(reply.status==200&&reply.text().equals("linked"))return Result.LINKED;
        if(reply.status!=403)throw new IOException();
        retry=true;
        completed=false;
        return active()?Result.WAIT:Result.STOPPED;
    }
}
