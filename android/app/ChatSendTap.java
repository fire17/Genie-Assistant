package io.akeyo.genie.qa;

/** UI-thread state for a single operation whose encoding outlives a tap.
 * The bridge consumes the physical gesture at the start. No file, transcript,
 * account secret or authorization is persisted, and a new tap supersedes it. */
final class ChatSendTap {
    private String operation,recipient,transfer;
    // Bound abandoned grants without cutting off a large active transfer.
    private static final long IDLE_MS=15*60_000L;
    private long expires;

    void clear(){operation=recipient=transfer=null;expires=0;}
    boolean start(String op,String jid,String token,long now){
        clear();
        if(jid==null||jid.isEmpty()||token==null||!token.matches("(?i)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"))return false;
        operation=op;recipient=jid;transfer=token;expires=now+IDLE_MS;
        return true;
    }
    boolean contains(String op,String jid,String token,long now){
        if(now>=expires){clear();return false;}
        return operation!=null&&operation.equals(op)&&recipient.equals(jid)&&transfer.equals(token);
    }
    boolean part(String op,String jid,String token,long now){
        if(!contains(op,jid,token,now))return false;
        expires=now+IDLE_MS;
        return true;
    }
    boolean take(String op,String jid,String token,long now){
        boolean valid=contains(op,jid,token,now);
        if(valid)clear();
        return valid;
    }
}
