package io.akeyo.genie.qa;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaMetadataRetriever;
import android.media.MediaMuxer;
import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.Arrays;
import org.json.JSONObject;

/** JVM tests exercise actual windowing, WAV encoding, arithmetic and cleanup.
 * Android codec callbacks are synthetic. Never open a recording or a network. */
public final class PhoneAgentMediaTest {
    private static int count;
    private static void check(boolean value){
        if(!value)throw new AssertionError("Failure at check "+(count+1));
        count++;
    }
    private static void reject(String reason,String op,File source,File target,JSONObject args)throws Exception{
        try{PhoneAgentMedia.run(op,source,target,args);}
        catch(IOException e){check(reason.equals(e.getMessage()));return;}
        throw new AssertionError("Expected "+reason);
    }
    private static boolean idle(){
        return MediaCodec.live==0&&MediaMetadataRetriever.live==0&&Bitmap.live==0&&
            MediaExtractor.live==0&&MediaMuxer.live==0;
    }
    public static void main(String[] args)throws Exception{
        File source=new File(args[0],"original.bin"),result=new File(args[0],"result");
        Files.write(source.toPath(),new byte[]{3,2,1});
        JSONObject info=PhoneAgentMedia.run("info",source,null,null);
        check(info.getString("audio_codec").equals("audio/opus")&&info.getInt("channels")==2);
        check(info.getInt("sample_rate")==48000&&info.getLong("duration_ms")==20);
        MediaExtractor.unknown=true;
        check(PhoneAgentMedia.run("info",source,null,null).getBoolean("estimated_duration"));
        MediaExtractor.unknown=false;
        JSONObject wave=PhoneAgentMedia.run("waveform",source,null,null);
        check(wave.getLong("duration_ms")==20&&wave.getJSONArray("peaks").length()==20);
        check(wave.getDouble("peak")==0.5&&Math.abs(wave.getDouble("rms")-Math.sqrt(.15625))<1e-6);
        JSONObject range=new JSONObject().put("start_ms",5).put("end_ms",15).put("sample_rate",16000);
        JSONObject audio=PhoneAgentMedia.run("extract_audio",source,result,range);
        check(audio.getInt("duration_ms")==10&&audio.getInt("sample_rate")==16000&&audio.getInt("channels")==1);
        ByteBuffer wav=ByteBuffer.wrap(Files.readAllBytes(result.toPath())).order(ByteOrder.LITTLE_ENDIAN);
        check(wav.capacity()==44+320&&wav.getInt(4)==wav.capacity()-8&&wav.getInt(40)==320);
        check(wav.getShort(22)==1&&wav.getInt(24)==16000&&wav.getShort(34)==16);
        check(wav.getShort(44)==12288&&wav.getShort(202)==12288&&wav.getShort(204)==-4096&&wav.getShort(362)==-4096);
        reject("storage","extract_audio",source,result,null);
        check(result.length()==364&&result.delete());
        MediaExtractor.raw=true;
        audio=PhoneAgentMedia.run("extract_audio",source,result,null);
        check(audio.getInt("duration_ms")==20&&audio.getInt("sample_rate")==48000&&result.length()==1964);
        check(result.delete());MediaExtractor.raw=false;
        reject("bad-range","extract_audio",source,result,new JSONObject().put("start_ms",35));
        reject("bad-range","waveform",source,null,new JSONObject().put("end_ms",0));
        reject("unsupported","extract_audio",source,result,new JSONObject().put("sample_rate",8));
        reject("bad-range","frame",source,result,new JSONObject().put("time_ms","content://invalid"));
        reject("bad-range","frame",source,result,new JSONObject().put("time_ms",Long.MAX_VALUE));
        reject("bad-range","frame",source,result,new JSONObject().put("time_ms",-1));
        MediaExtractor.encrypted=true;
        reject("unsupported","extract_audio",source,result,null);
        MediaExtractor.encrypted=false;
        check(!result.exists()&&idle());
        BitmapFactory.image=true;
        info=PhoneAgentMedia.run("info",source,null,null);
        check(info.getString("mime").equals("image/png")&&info.getInt("height")==3000);
        info=PhoneAgentMedia.run("frame",source,result,null);
        check(info.getInt("width")==1280&&info.getInt("height")==960&&result.delete());
        BitmapFactory.image=false;
        MediaExtractor.video=true;
        info=PhoneAgentMedia.run("info",source,null,null);
        check(info.getString("video_codec").equals("video/avc")&&info.getInt("rotation")==90);
        info=PhoneAgentMedia.run("frame",source,result,new JSONObject().put("time_ms",7));
        check(MediaMetadataRetriever.requested==7000&&info.getInt("height")==640&&result.delete());
        reject("bad-range","frame",source,result,new JSONObject().put("time_ms",500));
        Bitmap.fail=true;
        reject("storage","frame",source,result,null);
        check(!result.exists()&&idle());
        reject("unsupported","waveform",source,null,null);
        info=PhoneAgentMedia.run("trim",source,result,new JSONObject().put("start_ms",15).put("end_ms",33));
        check(info.getInt("start_ms")==20&&info.getInt("last_sample_ms")==30&&MediaMuxer.rotation==90);
        check(MediaMuxer.times.equals(Arrays.asList(0L,5000L,10000L))&&result.delete());
        reject("bad-range","trim",source,result,new JSONObject().put("start_ms",15).put("end_ms",19));
        check(!result.exists()&&idle());
        Files.createSymbolicLink(result.toPath(),source.toPath());
        reject("media-format","info",result,null,null);
        reject("storage","trim",source,result,null);
        check(result.delete()&&source.length()==3);
        Thread.currentThread().interrupt();
        reject("cancelled","trim",source,result,null);
        check(Thread.interrupted()&&!result.exists()&&idle());
        System.out.println("PhoneAgentMedia passed "+count+" synthetic checks");
    }
}
