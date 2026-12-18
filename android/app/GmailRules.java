package io.akeyo.genie.qa;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import static java.nio.charset.StandardCharsets.UTF_8;

/** Narrow reply surface shared by the inbox and the final post-approval check. */
final class GmailRules {
    static boolean query(String value){
        if(value==null||value.length()>512||value.trim().isEmpty())return false;
        for(int i=0;i<value.length();i++)if(Character.isISOControl(value.charAt(i)))return false;
        return true;
    }
    static boolean key(String s){return s!=null&&s.matches("[a-f0-9]{1,32}");}
    static String jid(String grant,String thread){
        if(grant.isEmpty()||!key(thread))throw new IllegalArgumentException();
        try{
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(grant.getBytes(UTF_8),"HmacSHA256"));
            return "gm."+thread+"."+base64(mac.doFinal(thread.getBytes(UTF_8)));
        }catch(GeneralSecurityException e){throw new IllegalStateException(e);}
    }
    static String destination(String grant,String jid){
        if(!jid.startsWith("gm.")||jid.length()>90)return "";
        int end=jid.indexOf('.',3);
        if(end<0)return "";
        String thread=jid.substring(3,end);
        return key(thread)&&!grant.isEmpty()&&MessageDigest.isEqual(jid.getBytes(UTF_8),jid(grant,thread).getBytes(UTF_8))?thread:"";
    }
    static boolean address(String s){
        return s!=null&&s.length()<=254&&s.matches("[A-Za-z0-9_+%.-]+@[a-zA-Z0-9.-]+")
            &&!s.contains("..")&&!s.startsWith(".")&&!s.endsWith(".")&&!s.contains(".@")&&!s.contains("@.");
    }
    static String sender(String from){
        // Fail closed for groups, comments, ambiguous display names and multiple
        // addresses. Never consult Reply-To, To, CC or BCC for the destination.
        if(from==null||from.length()>1024||!clean(from))return "";
        String s=from.trim();
        int start=s.indexOf('<');
        if(start>=0&&s.endsWith(">")&&s.substring(0,start).matches("[^@<>,:;()]*"))
            s=s.substring(start+1,s.length()-1);
        return address(s)?s:"";
    }
    static boolean clean(String value){return value.indexOf('\r')<0&&value.indexOf('\n')<0&&value.indexOf(0)<0;}
    static boolean replyable(String address,String ref,String subject){
        return address(address)&&ref!=null&&ref.length()<=900&&ref.matches("<[!-;=?A-~]+@[!-;=?A-~]+>")
            &&subject!=null&&subject.length()<=1024&&clean(subject);
    }
    static boolean allowed(boolean consent,boolean confirmed,String to,String text){
        return consent&&confirmed&&address(to)&&text!=null&&text.length()<=4096&&text.indexOf(0)<0&&!text.trim().isEmpty();
    }
    private static String base64(byte[] bytes){return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
    private static String subject(String s){
        // Fold only between complete UTF-8 code points and RFC 2047 encoded words.
        StringBuilder header=new StringBuilder();
        for(int i=0;i<s.length();){
            int end=Math.min(i+14,s.length());
            if(Character.isHighSurrogate(s.charAt(end-1))&&end<s.length())end--;
            if(i>0)header.append("\r\n ");
            header.append("=?UTF-8?B?").append(Base64.getEncoder().encodeToString(s.substring(i,end).getBytes(UTF_8))).append("?=");
            i=end;
        }
        return header.toString();
    }
    static String raw(String from,String to,String sender,String ref,String subject,String text){
        if(!address(from)||!to.equals(sender)||!replyable(sender,ref,subject)||!allowed(true,true,to,text))
            throw new IllegalArgumentException();
        String body=text.replace("\r\n","\n").replace('\r','\n').replace("\n","\r\n");
        String result="From: "+from+"\r\nTo: "+to+"\r\nSubject: "+subject(subject)+"\r\nReferences: "+ref+
            "\r\nIn-Reply-To: "+ref+"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8"+
            "\r\nContent-Transfer-Encoding: base64\r\n\r\n"+Base64.getMimeEncoder().encodeToString(body.getBytes(UTF_8))+"\r\n";
        return base64(result.getBytes(StandardCharsets.US_ASCII));
    }
}
