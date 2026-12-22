package io.akeyo.genie.qa;

/** One explicit tool request per live lease. No model text, chat or identity data on the wire. */
final class DevLiveProof {
    static final long TTL=45000;
    private final boolean lab;
    private final long lease;
    private long pendingAt;
    private String request="",symbol="";
    private boolean closed;

    DevLiveProof(long lease, boolean lab){this.lease=lease;this.lab=lab;}

    static String symbol(String text){
        if(text==null||text.isEmpty()||text.length()>3)return "";
        int point=text.codePointAt(0);
        if(!((point>=0x1f300&&point<=0x1f64f)||(point>=0x1f680&&point<=0x1f6ff)||
                (point>=0x1f900&&point<=0x1faff)||(point>=0x2600&&point<=0x27bf)))return "";
        String simple=new String(Character.toChars(point));
        return (text.equals(simple)||text.equals(simple+"\ufe0f"))?simple:"";
    }
    boolean valid(long expected,long now){
        return !closed&&lab&&lease>0&&expected==lease&&!request.isEmpty()&&now>=pendingAt&&now-pendingAt<TTL;
    }
    boolean offer(String id,String text,long now){
        if(closed||!lab||lease<=0||id==null||!id.matches("[0-9a-f]{16}")||symbol(text).isEmpty())return false;
        request=id;symbol=symbol(text);pendingAt=now;
        return true;
    }
    String request(){return request;}
    String hex(){return symbol.isEmpty()?"":Integer.toHexString(symbol.codePointAt(0));}
    long elapsed(long now){return Math.max(0,now-pendingAt);}
    String consume(long expected,String op,long now){
        if(!valid(expected,now)||!("emoji."+request+"."+hex()).equals(op))return "";
        String value=symbol;clear();return value;
    }
    void clear(){request="";symbol="";}
    void close(){closed=true;clear();}
}
