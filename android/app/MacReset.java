package io.akeyo.genie.qa;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.*;
import org.json.JSONObject;

/** A pending reset owns only the encrypted old link and one single-use Mac nonce. */
final class MacReset {
    private static final Pattern NAME=Pattern.compile("mac-reset-([0-9a-f]{32})-([0-9a-f]{32})");
    final File parked;
    final String directoryId;
    private final String nonce;

    private MacReset(File file,String id,String nonce){
        parked=file;directoryId=id;this.nonce=nonce;
    }

    // Call only on a successful capability-aware exchange. Never cache or relay the nonce.
    static String requested(JSONObject reply,JSONObject validated,boolean eligible)throws IOException{
        if(!eligible||!validated.optBoolean("primary",false)||!reply.has("resetLink"))return null;
        Object raw=reply.opt("resetLink");
        if(!(raw instanceof String)||!((String)raw).matches("[0-9a-f]{32}"))throw new IOException();
        return (String)raw;
    }

    static MacReset pending(File file){
        Matcher m=NAME.matcher(file.getName());
        return m.matches()&&file.isFile()?new MacReset(file,m.group(1),m.group(2)):null;
    }

    // Same private directory, same sealed ciphertext. A process death leaves either the
    // working pair or a retryable receipt, never an active pair already acknowledged.
    static MacReset park(File link,String id,String nonce)throws IOException{
        if(!id.matches("[0-9a-f]{32}")||!nonce.matches("[0-9a-f]{32}"))throw new IOException();
        File target=new File(link.getParentFile(),"mac-reset-"+id+"-"+nonce);
        if(!link.isFile()||target.exists()||!link.renameTo(target))throw new IOException();
        return new MacReset(target,id,nonce);
    }

    boolean complete(MacWire retired)throws IOException{
        if(!parked.isFile())return true;
        int code=retired.send("reset-ack",nonce.getBytes(StandardCharsets.US_ASCII),null).status;
        // A stale receipt is terminal too. Never translate it to an unconditional unlink.
        if(code!=204&&code!=403&&code!=412)return false;
        return parked.delete()||!parked.exists();
    }
}
