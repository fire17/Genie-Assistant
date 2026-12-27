package io.akeyo.genie.qa;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class Remote {
    static int shutdowns;
    static final byte[] EMPTY=new byte[0];
    static byte[] utf(String s){return s.getBytes(StandardCharsets.UTF_8);}
    static void check(boolean b){if(!b)throw new AssertionError();}
    static MacWire peer(String target,String route,String key)throws Exception{
        MacWire link=new MacWire("genie-mac://connect/v2/"+target,key);
        MacNetwork remote=new MacNetwork(target,key,route.equals("-")?null:route);
        link.use(new MacWire.Channel(){
            public byte[] exchange(String header,byte[] data)throws IOException{return remote.exchange(header,data);}
            public void stop(){shutdowns++;remote.stop();}
        });
        return link;
    }
    static BufferedReader read;
    static PrintWriter send;
    static String command(String s)throws Exception{send.println(s);return read.readLine();}
    public static void main(String[] args)throws Exception{
        ProcessBuilder b=new ProcessBuilder(args[0],args[2]);
        b.environment().put("HOME",args[1]);b.environment().put("TMPDIR",args[1]);
        b.redirectError(ProcessBuilder.Redirect.INHERIT);
        Process host=b.start();
        read=new BufferedReader(new InputStreamReader(host.getInputStream()));
        send=new PrintWriter(host.getOutputStream(),true);
        MacWire a=null,other=null;
        try{
            String[] hello=read.readLine().split(" ");
            String target=hello[0],route=hello[1],id=hello[2];
            String seed=MacWire.newKey();
            a=peer(target,route,seed);
            String digits=a.send("request",EMPTY,null).text();
            check(digits.matches("[0-9]{6}"));
            check(a.send("confirm",utf("Test"),null).status==403);
            check(a.send("request",EMPTY,null).text().equals(digits));
            check(command("approve 0000000").equals("denied"));
            boolean personal=args.length>3&&args[3].equals("personal");
            check(command((personal?"approvePersonal ":"approve ")+digits).equals("ok"));
            check(a.send("confirm",utf("Test"),null).text().equals("linked"));
            System.out.println("Scanned identity and two-sided approval passed");
            if(personal){
                check(a.send("personal",EMPTY,null).status==204);
                check(a.send("sync",EMPTY,null).status==403);
                check(a.send("personal",utf(id+"\nבדיקה"),null).status==204);
                check(a.send("personal",EMPTY,null).status==412);
                check(a.send("sync",EMPTY,null).text().contains(id));
                check(a.send("inbox",EMPTY,null).status==403);
                check(a.send("snapshot",EMPTY,null).status==412);
                check(a.send("sync",utf("{\"id\":\""+id+"\",\"base\":1,\"set\":{\"main.telegram\":\"1\"}}"),null).status==200);
                check(command("status").equals("2 1 true"));
                check(command("pause").equals("ok"));
                check(a.send("sync",EMPTY,null).status==403);
                check(a.send("personal",utf(id+"\nבדיקה"),null).status==412);
                check(a.send("unlink",EMPTY,null).status==204);
                check(command("status").equals("2 1 false"));
                check(a.send("pull",EMPTY,null).status==403);
                System.out.println("Personal approval, settings, scope separation and pause passed");
                return;
            }
            check(a.send("personal",EMPTY,null).status==412);
            check(a.send("snapshot",EMPTY,null).status==412);
            check(a.send("snapshot-enable",EMPTY,null).status==200);
            String grant=a.send("snapshot",EMPTY,null).text();
            check(grant.matches("[a-f0-9]{32}"));
            String content="{\"v\":1,\"grant\":\""+grant+"\",\"chats\":[{\"id\":\"thread\",\"source\":\"whatsapp\","
                +"\"name\":\"Test\",\"at\":1000,\"unread\":1,\"pinned\":true,\"archived\":false,\"fav\":false,"
                +"\"messages\":[{\"id\":\"msg\",\"at\":1000,\"mine\":false,\"text\":\"שלום\",\"sender\":\"Example\"}]}]}";
            check(a.send("snapshot",utf(content),null).status==204);
            check(command("snapshotRead").equals("inbox-ok"));
            String page=content.replace("\"chats\":","\"page\":0,\"last\":true,\"revision\":\"1234567890abcdef1234567890abcdef\",\"chats\":");
            check(a.send("archive",utf(page),null).status==204);
            check(a.send("archive",utf(page),null).status==204);
            check(a.send("archive-progress",EMPTY,null).status==200);
            check(command("archiveList").equals("archive-ok"));
            check(command("archiveThread").equals("archive-ok"));
            check(a.send("snapshot-stop",EMPTY,null).status==204);
            check(a.send("archive",utf(page),null).status==412);
            check(command("archiveList").equals("denied"));
            check(a.send("snapshot",utf(content),null).status==412);
            check(command("snapshotRead").equals("denied"));
            System.out.println("Native pairing approval, inbox, durable archive replay and revocation passed");
            other=peer(target,route,MacWire.newKey());
            check(other.send("pull",EMPTY,null).status==403);
            check(a.send("sync",EMPTY,null).status==403);
            int atStart=shutdowns;
            byte[] proposal=utf(id+"\nבדיקה");
            check(other.send("offer",proposal,null).status==403);
            check(a.send("offer",proposal,null).status==204);
            check(a.send("offer",proposal,null).status==204);
            check(a.send("offer",utf(id+"\nDifferent"),null).status==409);
            check(command("adopt").equals("ok"));
            check(a.send("offer",proposal,null).status==403);
            check(a.send("sync",EMPTY,null).status==403);
            System.out.println("Android-first identity, separate approval and replacement rejection passed");
            check(shutdowns==atStart+1); // Only the unpaired peer closed.
            check(command("share").equals("ok"));
            check(a.send("sync",EMPTY,null).text().contains(id));
            check(other.send("sync",EMPTY,null).status==403);
            a.close();
            a=peer(target,route,seed);
            byte[] body=utf("{\"id\":\""+id+"\",\"base\":1,\"set\":{\"main.telegram\":\"1\"}}");
            check(a.send("sync",body,null).status==200);
            check(a.send("sync",body,null).status==200);
            check(command("status").equals("2 1 true"));
            check(a.send("sync",utf("{\"id\":\""+id+"\",\"base\":2}"),null).status==204);
            String layout="{\"id\":\""+id+"\",\"base\":2,\"owners\":\"|12\",\"set\":{\"row:main:telegram:12:tg.12.45\":\"1\"}}";
            check(a.send("inbox",utf(layout),null).status==403);
            check(command("organize "+id).equals("ok"));
            check(a.send("options",EMPTY,null).text().equals("inbox"));
            check(a.send("inbox",utf(layout.replace("tg.12","tg.13")),null).status==400);
            check(a.send("inbox",utf(layout.replace("|12","|13")),null).status==403);
            check(a.send("inbox",utf(layout),null).status==200);
            String otherAccount="{\"id\":\""+id+"\",\"base\":0,\"owners\":\"|13\"}";
            MacWire.Reply filtered=a.send("inbox",utf(otherAccount),null);
            check(filtered.status==200&&!filtered.text().contains("tg.12"));
            check(a.send("inbox",utf(otherAccount.replace("|13","|12")),null).text().contains("tg.12"));
            check(!a.send("sync",EMPTY,null).text().contains("tg.12"));
            check(a.send("sync",utf(layout),null).status==403);
            check(command("basic "+id).equals("ok"));
            check(a.send("inbox",EMPTY,null).status==403);
            check(command("pause").equals("ok"));
            check(a.send("sync",body,null).status==403);
            check(command("register").equals("ok"));
            byte[] report=utf("{\"id\":\""+id+"\",\"kind\":\"android\",\"name\":\"Test\",\"services\":[],\"resetSupported\":true}");
            check(a.send("directory",report,null).status==200);
            check(a.send("snapshot-enable",EMPTY,null).status==200);
            String fresh=a.send("snapshot",EMPTY,null).text();
            check(fresh.matches("[a-f0-9]{32}")&&!fresh.equals(grant));
            check(a.send("archive",utf(page.replace(grant,fresh)),null).status==204);
            check(command("archiveList").equals("archive-ok"));
            check(command("reset").equals("pending"));
            check(command("archiveList").equals("denied"));
            check(a.send("archive",utf(page.replace(grant,fresh)),null).status==412);
            // A lost response must not lose the removal request when the device reconnects.
            String pending=a.send("directory",report,null).text();
            java.util.regex.Matcher match=java.util.regex.Pattern.compile("\"resetLink\":\"([0-9a-f]{32})\"").matcher(pending);
            check(match.find());
            String notice=match.group(1);
            a.close();
            a=peer(target,route,seed);
            check(a.send("directory",report,null).text().contains(notice));
            a.retire();
            check(a.send("reset-ack",utf(notice),null).status==204);
            check(command("status").equals("3 1 false"));
            check(command("archiveList").equals("denied"));
            a.close();
            a=peer(target,route,seed);
            check(a.send("pull",EMPTY,null).status==403);
            System.out.println("Mac reset cleared the archive, survived reconnect and revoked only after Android acknowledgement");
            System.out.println("Swift + Kotlin connection, second identity rejection, independent sync grant, reconnect, retry and revocation passed");
        }finally{
            if(a!=null)a.close();
            if(other!=null)other.close();
            send.println("quit");
            if(!host.waitFor(6,TimeUnit.SECONDS))host.destroyForcibly();
        }
    }
}
