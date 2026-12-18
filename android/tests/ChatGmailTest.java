package io.akeyo.genie.qa;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** No network, Play services, credentials, accounts or Android runtime. */
public final class ChatGmailTest {
    static void check(boolean value){if(!value)throw new AssertionError();}
    public static void main(String[] args){
        check(GmailRules.query("from:alex@example.invalid is:unread newer_than:7d"));
        check(GmailRules.query("subject:\"פגישה\" has:attachment"));
        for(String value:new String[]{null,"","   ","test\nmore","test\u0000","a\tb",new String(new char[513]).replace((char)0,'a')})
            check(!GmailRules.query(value));
        String jid=GmailRules.jid("grant","abcd");
        check(GmailRules.destination("grant",jid).equals("abcd"));
        check(GmailRules.destination("other",jid).isEmpty());
        check(GmailRules.destination("grant",jid.replace("abcd","ef")).isEmpty());
        check(GmailRules.destination("grant","gm...").isEmpty());
        check(GmailRules.destination("grant","gm.a/../b.abc").isEmpty());
        String to="alex+test@example.invalid",ref="<sample@example.invalid>";
        check(GmailRules.sender("Alex <"+to+">").equals(to));
        check(GmailRules.sender(to).equals(to));
        for(String s:new String[]{"other@example.invalid <"+to+">",to+",b@example.invalid",
            "Team: "+to+";",to+"\r\nBcc: extra@example.invalid","Alex <"+to+">\n",null})
            check(GmailRules.sender(s).isEmpty());
        for(String s:new String[]{"<a@b@c>",ref+"\r\nCc: b@example.invalid","a@example.invalid","",null})
            check(!GmailRules.replyable(to,s,"Example"));
        check(!GmailRules.replyable(to,ref,"subject\r\nBcc: extra@example.invalid"));
        check(!GmailRules.allowed(false,true,to,"a"));
        check(!GmailRules.allowed(true,false,to,"a"));
        check(!GmailRules.allowed(true,true,to," \n"));
        check(!GmailRules.allowed(true,true,to,new String(new char[4097]).replace((char)0,'x')));
        String from="owner@example.invalid",text="בדיקה\nSecond line";
        check(GmailRules.allowed(true,true,to,text));
        String subject="שלום";
        String raw=GmailRules.raw(from,to,to,ref,subject,text);
        String mail=new String(Base64.getUrlDecoder().decode(raw),StandardCharsets.US_ASCII);
        check(mail.startsWith("From: "+from+"\r\nTo: "+to+"\r\nSubject: =?UTF-8?B?"+
            Base64.getEncoder().encodeToString(subject.getBytes(StandardCharsets.UTF_8))+"?="));
        check(mail.contains("References: "+ref+"\r\nIn-Reply-To: "+ref));
        String body=mail.split("\r\n\r\n",2)[1];
        check(new String(Base64.getMimeDecoder().decode(body),StandardCharsets.UTF_8).equals("בדיקה\r\nSecond line"));
        try{
            GmailRules.raw(from,to,"different@example.invalid",ref,"Example",text);
            throw new AssertionError("reused stale destination");
        }catch(IllegalArgumentException expected){}
        System.out.println("Gmail grant isolation, consent, recipient and MIME checks passed");
    }
}
