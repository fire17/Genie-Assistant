package io.akeyo.genie.check;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.util.Log;
import java.io.*;
import org.json.JSONObject;

// Only installed on the disposable test emulator. No login or prompt.
public final class Probe extends Activity {
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        new Thread(()->{
            try { probe(); Log.i("GenieProbe","PASS"); }
            catch(Exception error) { Log.e("GenieProbe","FAIL",error); }
            finally { finish(); }
        }).start();
    }
    void probe() throws Exception {
        ApplicationInfo info=getPackageManager().getApplicationInfo("io.akeyo.genie.codex",0);
        File binary=new File(info.nativeLibraryDir,"libcodex_app_server.so");
        Log.i("GenieProbe","Executable "+binary.canExecute()+" bytes "+binary.length());
        File home=getNoBackupFilesDir();
        ProcessBuilder pb=new ProcessBuilder(binary.getPath(),"--listen","stdio://").directory(home);
        pb.environment().clear();
        pb.environment().put("HOME",home.getPath());
        pb.environment().put("TMPDIR",getCacheDir().getPath());
        pb.environment().put("PATH","/system/bin");
        pb.redirectErrorStream(true);
        java.lang.Process proc=pb.start();
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(proc.getInputStream(),"UTF-8"));
            PrintWriter writer=new PrintWriter(proc.getOutputStream(),true)) {
            writer.println("{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"genie\",\"title\":\"Genie\",\"version\":\"1\"}}}");
            writer.println("{\"method\":\"initialized\",\"params\":{}}");
            writer.println("{\"id\":2,\"method\":\"account/read\",\"params\":{\"refreshToken\":false}}");
            boolean initialized=false;
            for(int n=0;n<100;n++){
                String line=reader.readLine();
                if(line==null)throw new IOException("Exited "+proc.waitFor());
                if(!line.startsWith("{")){Log.i("GenieProbe",line.substring(0,Math.min(280,line.length())));continue;}
                JSONObject response=new JSONObject(line);
                if(response.has("error"))throw new IOException("RPC error");
                if(response.optInt("id")==1)initialized=response.has("result");
                if(initialized&&response.optInt("id")==2&&response.getJSONObject("result").isNull("account"))return;
            }
            throw new IOException("No reply");
        } finally {proc.destroyForcibly();}
    }
}
