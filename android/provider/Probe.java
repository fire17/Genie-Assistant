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
        try(PhoneConversations s=new PhoneConversations(dir)){
            check(s.begin("one","1","chatgpt","alice","Hello").isEmpty());
            check(s.pending("one"));
            check(s.duplicate("one","1","chatgpt","Hello"));
            try{s.begin("one","2","codex","bob","Stop");throw new IllegalStateException();}
            catch(IOException e){check(e.getMessage().equals("busy"));}
            s.finish("1","Hi","","");
            check(s.begin("one","2","codex","bob","private").isEmpty());
            s.finish("2","Secret","xyz","");
            JSONArray a=s.history("one","alice","test");
            check(a.length()==3&&!a.toString().contains("Secret"));
            try{s.begin("one","3","codex","carol","Stop");throw new IllegalStateException();}
            catch(IOException e){check(e.getMessage().equals("account"));}
            check(s.begin("one","3","codex","bob","Back").equals("xyz"));
            check(s.rooms().getJSONObject(0).getString("title").equals("Hello"));
            check(!s.thread("one").toString().contains("xyz"));
            s.finish("3",null,null,"cancelled");
            s.begin("two","4","chatgpt","alice","pending");
        }
        try(PhoneConversations s=new PhoneConversations(dir)){
            check(!s.pending("two"));
            check(s.thread("two").getJSONArray("messages").getJSONObject(0).getString("status").equals("uncertain"));
            s.delete("one");s.delete("two");
            check(s.rooms().length()==0);
        }
    }
}
