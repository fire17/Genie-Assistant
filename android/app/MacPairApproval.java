package io.akeyo.genie.qa;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.function.LongSupplier;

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

    static String request(MacWire candidate)throws IOException{
        MacWire.Reply r=candidate.send("request",new byte[0],null);
        if(r.status!=200||!r.text().matches("[0-9]{6}"))throw new IOException();
        return r.text();
    }

    MacPairApproval(MacWire candidate,String digits,String label,LongSupplier clock){
        this.candidate=candidate;this.digits=digits;this.clock=clock;
        this.label=label.trim().isEmpty()?"Android":label.trim();
        if(!digits.matches("[0-9]{6}")||this.label.length()>40||this.label.matches("(?s).*[\\p{Cc}\\p{Cf}@].*"))
            throw new IllegalArgumentException();
        deadline=clock.getAsLong()+WAIT_MS;
    }
    void stop(){stopped=true;}
    boolean active(){return !stopped&&clock.getAsLong()<deadline;}

    // Mac returns 403 both before approval and on rejection. Only retry a
    // definitive negative response while this exact invitation is still open.
    Result attempt()throws IOException{
        if(completed||!active())return Result.STOPPED;
        completed=true; // terminal on any I/O exception or malformed response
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
