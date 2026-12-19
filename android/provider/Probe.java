package io.akeyo.genie.qa;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import java.io.*;
import org.json.*;

// Disposable ARM64 Android test. Never uses an account or sends a prompt.
public final class Probe extends Activity {
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        new Thread(()->{
            try {
                database();
                Log.i("GenieProbe","Room tests passed");
                if(CodexPackage.executable(this)==null)throw new IOException("Unsigned or missing");
                Log.i("GenieProbe","Signed package "+CodexPackage.installed(this));
                new PhoneCodex(this).probe();
                Log.i("GenieProbe","PASS");
            }
            catch(Exception error){Log.e("GenieProbe","FAIL",error);}
            finally{finish();}
        }).start();
    }
    static void check(boolean ok)throws IOException{if(!ok)throw new IOException("Unexpected state");}
    void database()throws Exception{
        File dir=java.nio.file.Files.createTempDirectory(getCacheDir().toPath(),"room-test").toFile();
        String source=String.format("%064x",42);
        JSONArray sources=new JSONArray().put(source).put(String.format("%064x",43));
        try(PhoneConversations s=new PhoneConversations(dir)){
            try{s.begin("one","1","chatgpt","alice","Hello",null,true,new JSONArray().put("invalid"));throw new IllegalStateException();}
            catch(IOException e){check(e.getMessage().equals("invalid"));}
            check(s.begin("one","1","chatgpt","alice","Hello",null,true,sources).isEmpty());
            check(s.workLinks("carol","bob",null).length()==0);
            JSONObject first=s.workLinks("alice","bob",null).getJSONObject(0);
            check(first.getString("status").equals("pending")&&first.getJSONArray("sources").length()==2);
            check(!s.workLinks("alice","bob",new JSONArray().put("one")).getJSONObject(0).has("sources"));
            check(!s.thread("one").toString().contains(source));
            check(s.pending("one"));
            check(s.duplicate("one","1","chatgpt","Hello"));
            try{s.begin("one","2","codex","bob","Stop");throw new IllegalStateException();}
            catch(IOException e){check(e.getMessage().equals("busy"));}
            s.finish("1","Hi","","");
            check(s.begin("one","2","codex","bob","private").isEmpty());
            s.finish("2","Secret","xyz","");
            JSONArray a=s.history("one","alice","test");
            check(a.length()==3&&!a.toString().contains("Secret")&&!a.toString().contains(source));
            try{s.begin("one","3","codex","carol","Stop");throw new IllegalStateException();}
            catch(IOException e){check(e.getMessage().equals("account"));}
            check(s.begin("one","3","codex","bob","Back").equals("xyz"));
            check(s.rooms().getJSONObject(0).getString("title").equals("Hello"));
            check(!s.thread("one").toString().contains("xyz"));
            s.finish("3",null,null,"cancelled");
            JSONObject done=s.workLinks("alice","bob",null).getJSONObject(0);
            check(done.getString("provider").equals("chatgpt")&&done.getString("status").equals("done"));
            s.begin("two","4","codex","bob","pending",null,true,sources);
        }
        try(PhoneConversations s=new PhoneConversations(dir)){
            check(!s.pending("two"));
            check(s.thread("two").getJSONArray("messages").getJSONObject(0).getString("status").equals("uncertain"));
            JSONArray restored=s.workLinks("alice","bob",null);
            check(restored.length()==2&&restored.getJSONObject(0).getString("status").equals("uncertain"));
            check(s.workLinks("alice","carol",null).length()==1);
            s.delete("one");s.delete("two");
            check(s.workLinks("alice","bob",null).length()==0);
            check(s.rooms().length()==0);
        }
    }
}
