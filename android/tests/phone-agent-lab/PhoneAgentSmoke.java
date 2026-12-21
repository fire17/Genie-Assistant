package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.os.Bundle;
import android.util.Log;
import java.io.File;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

/** Separate no-permission APK. Instrumentation's worker thread leaves the
 * main looper available for genuine bindIsolatedService callbacks. */
public final class PhoneAgentSmoke extends Instrumentation {
    private static final String ROOM="0123456789abcdef0123456789abcdef";
    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }
    private boolean agentOnly;
    @Override public void onCreate(Bundle args){
        super.onCreate(args);
        agentOnly=args!=null&&"agent".equals(args.getString("scope"));
        start();
    }
    @Override public void onStart(){
        Bundle report=new Bundle();
        try{
            if(!agentOnly){
                metaOffline(getTargetContext(),"messenger");
                metaOffline(getTargetContext(),"instagram");
                report.putString("meta_lab","passed");
            }
            exercise(getTargetContext());
            report.putString("agent_lab","passed");
            finish(Activity.RESULT_OK,report);
        }catch(Throwable failure){
            report.putString("agent_lab",Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED,report);
        }
    }
    // This disposable APK has no network permission. Exercise both native
    // startup paths and the Keystore handoff with a deliberately empty session.
    private static void metaOffline(Context host,String provider)throws Exception{
        String scope=java.util.UUID.randomUUID().toString().replace("-","");
        java.util.concurrent.BlockingQueue<String> results=new java.util.concurrent.LinkedBlockingQueue<>();
        MetaProcess process=new MetaProcess(host,provider,scope,(sender,packet)->
            results.add(packet==null?"closed":packet.optString("error","unexpected")));
        try{
            MetaVault.save(host,provider,scope,java.util.Collections.emptyMap());
            process.start();
            check("auth".equals(results.poll(15,java.util.concurrent.TimeUnit.SECONDS)),provider+" failed closed-session check");
        }finally{
            process.close();MetaVault.remove(host,provider,scope);
        }
        check(!MetaVault.directory(host,provider,scope).exists(),"Meta session retained");
    }
    private static JSONObject args(Object... kv)throws Exception{
        JSONObject o=new JSONObject();
        for(int i=0;i<kv.length;i+=2)o.put((String)kv[i],kv[i+1]);
        return o;
    }
    private static JSONObject call(PhoneAgentWorkspace scope,String name,Object... kv)throws Exception{
        JSONObject result=scope.call(name,args(kv));
        check(result.getBoolean("success"),name+" failed "+result.optString("text"));
        if(name.equals("view_frame"))check(result.getString("image").startsWith("data:image/jpeg;base64,"),"missing JPEG");
        return new JSONObject(result.getString("text"));
    }
    private static String stage(Context host,PhoneAgentWorkspace room)throws Exception{
        try(PhoneMedia media=new PhoneMedia(host);
            AssetFileDescriptor asset=host.getAssets().openFd("fixture.mp4");
            InputStream stream=asset.createInputStream()){
            JSONObject request=args("room",ROOM,"provider","chatgpt","op","mediaStart","mode","workspace",
                "name","fixture.mp4","mime","video/mp4","size",asset.getLength());
            String token=media.handle(request).getString("token");
            byte[] block=new byte[49152];
            long offset=0;
            request.put("op","mediaChunk").put("token",token);
            for(int n;(n=stream.read(block))!=-1;){
                request.put("offset",offset).put("data",Base64.getEncoder().encodeToString(Arrays.copyOf(block,n)));
                offset=media.handle(request).getLong("offset");
            }
            JSONArray selected=media.prepare(ROOM,"chatgpt",new JSONArray().put(token),true);
            try{room.accept(selected);}finally{media.release(selected);}
            String path=room.attachments().getJSONObject(0).getString("path");
            check(room.resolve(path).length()==asset.getLength(),"staging release lost input");
            return path;
        }
    }
    private static void exercise(Context host)throws Exception{
        File base=host.getNoBackupFilesDir();
        PhoneAgentWorkspace room=new PhoneAgentWorkspace(base,ROOM,"chatgpt",ignore->{},
                (program,input)->PhoneAgentCompute.run(host,program,input));
        String number=call(room,"write_text","name","n.txt","text","100").getString("path");
        String sum=call(room,"run_lua","path",number,"script",
            "local s=0 for i=1,tonumber(input) do s=s+i end return s").getString("result");
        check("5050".equals(sum),"isolated calculation");
        String source=stage(host,room);
        JSONObject input=call(room,"media_info","path",source);
        check(input.getInt("width")==160&&input.getInt("height")==96&&input.has("audio_codec"),"MP4 input");
        String still=call(room,"view_frame","path",source,"time_ms",700,"name","still").getString("path");
        String audio=call(room,"extract_audio","path",source,"start_ms",500,"end_ms",1500,
                "sample_rate",16000,"name","tone").getString("path");
        JSONObject trim=call(room,"trim_video","path",source,"start_ms",750,"end_ms",2300,"name","clip");
        check(trim.getLong("start_ms")>=750&&trim.getLong("start_ms")<2300,"clip start");
        String clip=trim.getString("path");

        // Reopen the scope and inspect the output files, not the encoder's promises.
        PhoneAgentWorkspace next=new PhoneAgentWorkspace(base,ROOM,"chatgpt",ignore->{},null);
        check(next.resolve(source).length()==input.getLong("bytes"),"original changed");
        JSONObject jpg=call(next,"media_info","path",still);
        check("image/jpeg".equals(jpg.getString("mime"))&&jpg.getInt("width")>0,"saved frame");
        JSONObject wav=call(next,"media_info","path",audio);
        check(wav.getInt("sample_rate")==16000&&wav.getInt("channels")==1&&
              Math.abs(wav.getLong("duration_ms")-1000)<80,"saved WAV");
        check(call(next,"audio_levels","path",audio).getDouble("rms")>0.02,"silent WAV");
        JSONObject mp4=call(next,"media_info","path",clip);
        check(mp4.has("audio_codec")&&mp4.getInt("width")==160&&mp4.getInt("height")==96&&
              mp4.getLong("duration_ms")>0&&mp4.getLong("duration_ms")<2000,"saved MP4");
        call(next,"view_frame","path",clip,"time_ms",100);
        PhoneAgentWorkspace other=new PhoneAgentWorkspace(base,ROOM,"codex",ignore->{},null);
        check(!other.call("media_info",args("path",clip)).getBoolean("success"),"cross-provider read");
        PhoneAgentWorkspace.erase(base,ROOM,"chatgpt");
        check(!next.call("media_info",args("path",source)).getBoolean("success"),"deleted file visible");
    }
}
