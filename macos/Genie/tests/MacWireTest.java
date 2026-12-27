package io.akeyo.genie.qa;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.net.ssl.SSLHandshakeException;
public final class MacWireTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] ignored)throws Exception{
        BufferedReader in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
        String url=in.readLine(),secret=MacWire.newKey();
        byte[] empty=new byte[0];
        for(String host:new String[]{"8.8.8.8","0.0.0.0","192.168.0.298","localhost","10.0.0.1@host"}){
            try{new MacWire(url.replace("127.0.0.1",host),secret);throw new AssertionError();}catch(IOException ok){}
        }
        String fake=url.substring(0,url.length()-1)+(url.endsWith("f")?"a":"f");
        try{new MacWire(fake,secret).send("request",empty,null);throw new AssertionError();}catch(SSLHandshakeException ok){}
        MacWire w=new MacWire(url,secret);
        MacWire other=new MacWire(url,MacWire.newKey());
        check(w.send("pull",empty,null).status==403);
        MacWire.Reply challenge=w.send("request",empty,null);
        check(challenge.status==200&&challenge.text().matches("[0-9]{6}"));
        check(other.send("request",empty,null).status==403);
        byte[] name="דוגמה".getBytes(StandardCharsets.UTF_8);
        check(w.send("confirm",name,null).status==403);
        System.out.println(challenge.text());
        check(in.readLine().equals("approve"));
        check(w.send("confirm",name,null).text().equals("linked"));
        check(other.send("pull",empty,null).status==403);
        check(w.send("push",name,null).status==403);
        System.out.println("linked");
        check(w.send("sync",empty,null).status==403);
        System.out.println("private");
        check(in.readLine().equals("add"));
        MacWire.Reply next=other.send("request",empty,null);
        check(next.status==200&&next.text().matches("[0-9]{6}"));
        System.out.println(next.text());
        check(in.readLine().equals("approve"));
        check(other.send("confirm",name,null).text().equals("linked"));
        String info="{\"id\":\"11111111111111111111111111111111\",\"kind\":\"android\",\"name\":\"First\",\"services\":[{\"id\":\"telegram\",\"state\":\"active\"}]}";
        byte[] one=info.getBytes(StandardCharsets.UTF_8);
        byte[] two=info.replace('1','2').replace("First","Second").getBytes(StandardCharsets.UTF_8);
        check(!w.send("directory",one,null).text().contains("Second"));
        check(other.send("directory",one,null).status==409);
        MacWire.Reply roster=other.send("directory",two,null);
        check(roster.status==200 && roster.text().contains("First") && roster.text().contains("Second") &&
              roster.text().contains("Mac") && roster.text().contains("\"primary\":false") && roster.bytes.length>160);
        check(w.send("directory",one,null).text().contains("Second"));
        System.out.println("directory");
        String account=in.readLine();
        check(w.send("sync",empty,null).text().contains(account));
        check(other.send("sync",empty,null).status==403);
        String body="{\"id\":\""+account+"\",\"base\":1,\"set\":{\"main.sms\":\"1\"}}";
        check(w.send("sync",body.getBytes(StandardCharsets.UTF_8),null).text().contains("\"revision\":2"));
        check(w.send("sync",body.getBytes(StandardCharsets.UTF_8),null).text().contains("\"revision\":2"));
        check(w.send("sync",body.replace("main.sms","session").getBytes(StandardCharsets.UTF_8),null).status==400);
        check(w.send("sync",("{\"id\":\""+account+"\",\"base\":2}").getBytes(StandardCharsets.UTF_8),null).status==204);
        System.out.println("updated");
        byte[] photo=java.util.Base64.getDecoder().decode(in.readLine());
        check(w.send("sync",empty,null).status==403);
        check(w.send("push",photo,null).status==204);
        check(w.send("push",photo,null).status==409);
        MacWire.Reply recv=w.send("pull",empty,null);
        check(Arrays.equals(photo,recv.bytes));
        check(w.send("ack",empty,"00000000000000000000000000000000").status==403);
        check(w.send("ack",empty,recv.id).status==204);
        check(w.send("pull",empty,null).status==204);
        System.out.println("received");
        check(in.readLine().equals("resume"));
        check(w.send("pull",empty,null).status==204);
        check(w.send("directory",one,null).text().contains("Second"));
        check(other.send("unlink",empty,null).status==204);
        check(other.send("directory",two,null).status==403);
        check(!w.send("directory",one,null).text().contains("Second"));
        check(w.send("unlink",empty,null).status==204);
    }
}
