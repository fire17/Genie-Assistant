package io.akeyo.genie.qa;

public class ChatSendTapTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        ChatSendTap tap=new ChatSendTap();
        String key="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",other="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
        check(!tap.take("upload","one",key,10));
        check(!tap.start("upload","","",10));
        check(!tap.start("upload","one","------------------------------------",10));
        check(tap.start("uploadVisualOnce","one",key,10));
        check(!tap.part("upload","one",key,20));
        check(!tap.take("upload","one",key,30));
        check(tap.part("uploadVisualOnce","one",key,899999));
        check(tap.take("uploadVisualOnce","one",key,1200000));
        check(!tap.take("uploadVisualOnce","one",key,1200001));
        check(tap.start("upload","one",key,10));
        check(tap.contains("upload","one",key,5000));
        check(!tap.take("upload","two",key,5001));
        check(!tap.take("sticker","one",key,5001));
        check(!tap.take("upload","one",other,5001));
        check(tap.take("upload","one",key,5002));
        check(!tap.take("upload","one",key,5002));
        tap.start("upload","one",key,100);
        check(!tap.contains("upload","one",key,900100));
        tap.start("upload","one",key,100);
        tap.start("upload","one",other,200);
        check(!tap.take("upload","one",key,201));
        tap.clear();
        check(!tap.take("upload","one",other,202));
        System.out.println("Send tap scope, expiry, replacement, pause and single use passed");
    }
}
