package io.akeyo.genie.qa;

import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.media.MediaMetadataRetriever;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;

/** Exercises the real ticket path with synthetic bytes and a disposable cache.
 * The Android image and video codecs require separate device verification. */
public final class PhoneMediaTest {
    private static final String ROOM="0123456789abcdef0123456789abcdef";
    private static final String OTHER="abcdef0123456789abcdef0123456789";
    private static final String CODEX="codex", GPT="chatgpt", GOOGLE="antigravity";
    private static int count;
    private static void check(boolean value){
        if(!value)throw new AssertionError("Failed check "+(count+1));
        count++;
    }
    private interface Task { void run() throws Exception; }
    private static void rejects(String reason,Task task) throws Exception {
        try{task.run();}catch(IOException e){check(reason.equals(e.getMessage()));return;}
        throw new AssertionError("Expected "+reason);
    }
    private static JSONObject action(String provider,String op) throws Exception {
        return new JSONObject().put("op",op).put("room",ROOM).put("provider",provider);
    }
    private static JSONObject start(String provider,String mode,String name,String mime,long size) throws Exception {
        return action(provider,"mediaStart").put("mode",mode).put("name",name).put("mime",mime).put("size",size);
    }
    private static JSONObject chunk(String provider,String token,long offset,byte[] bytes) throws Exception {
        return action(provider,"mediaChunk").put("token",token).put("offset",offset)
                .put("data",Base64.getEncoder().encodeToString(bytes));
    }
    private static JSONArray ticket(String value){return new JSONArray().put(value);}
    private static String put(PhoneMedia media,String provider,String mode,String name,byte[] bytes) throws Exception {
        String token=media.handle(start(provider,mode,name,"application/octet-stream",bytes.length)).getString("token");
        check(media.handle(chunk(provider,token,0,bytes)).getLong("offset")==bytes.length);
        return token;
    }
    public static void main(String[] args) throws Exception {
        File cache=new File(args[0]),dir=new File(cache,"phone-media");
        check(dir.mkdir());
        File keep=new File(dir,"unrelated"),stale=new File(dir,ROOM+".webm");
        check(keep.createNewFile()&&stale.createNewFile());
        PhoneMedia media=new PhoneMedia(cache);
        check(media.prepare(ROOM,GPT,null).length()==0);
        JSONObject audio=media.handle(start(CODEX,"voice","../../a.webm","Audio/WebM;codecs=opus",49155));
        check(!stale.exists()&&keep.exists());
        String token=audio.getString("token");
        check(token.matches("[0-9a-f]{32}")&&audio.getString("name").equals("a.webm")
            &&audio.getString("mime").equals("audio/webm")&&audio.getLong("offset")==0);
        byte[] bytes=new byte[49152];
        byte[] tail={1,2,3};
        rejects("invalid",()->media.handle(chunk(CODEX,token,0,new byte[49153])));
        rejects("invalid",()->media.handle(chunk(CODEX,token,0,tail).put("data","!")));
        check(media.handle(chunk(CODEX,token,0,bytes)).getLong("offset")==49152);
        rejects("invalid",()->media.handle(chunk(CODEX,token,0,bytes)));
        rejects("invalid",()->media.handle(chunk(CODEX,token,49152,new byte[4])));
        rejects("media-expired",()->media.prepare(ROOM,CODEX,ticket(token)));
        rejects("media-expired",()->media.handle(chunk(GPT,token,49152,tail)));
        check(media.handle(chunk(CODEX,token,49152,tail)).getLong("offset")==49155);
        rejects("media-expired",()->media.prepare(OTHER,CODEX,ticket(token)));
        rejects("media-expired",()->media.prepare(ROOM,GPT,ticket(token)));
        check(!media.metadata(ROOM,CODEX,ticket(token)).toString().contains(token));
        JSONArray selected=media.prepare(ROOM,CODEX,ticket(token));
        check(selected.getJSONObject(0).getString("type").equals("audio"));
        File f=new File(selected.getJSONObject(0).getString("path"));
        check(f.getParentFile().equals(dir)&&f.getName().matches("[0-9a-f]{32}\\.webm"));
        byte[] all=Files.readAllBytes(f.toPath());
        check(all.length==49155&&Arrays.equals(tail,Arrays.copyOfRange(all,49152,all.length)));
        rejects("media-expired",()->media.prepare(ROOM,CODEX,ticket(token)));
        media.release(new JSONArray().put(new JSONObject().put("path",keep.toString())));
        check(keep.exists()&&f.exists());
        media.release(selected);
        check(!f.exists());
        rejects("media-format",()->media.handle(start(GPT,"voice","a.wav","audio/wav",3)));
        rejects("media-format",()->media.handle(start(GPT,"document","a.txt","text/plain\nextra",3)));
        rejects("media-format",()->media.handle(start(GOOGLE,"frames","a.mp4","video/mp4",3)));
        rejects("media-size",()->media.handle(start(GPT,"document","d.pdf","application/pdf",50000000)));
        rejects("invalid",()->media.handle(start(GPT,"image","a.jpg","image/jpeg",10).put("room","../bad")));
        String doc=put(media,GPT,"document","..\\notes.pdf",tail);
        String other=put(media,GPT,"document","notes.docx",tail);
        rejects("invalid",()->media.prepare(ROOM,GPT,ticket(doc).put(doc)));
        JSONArray docs=media.prepare(ROOM,GPT,ticket(other).put(doc));
        check(docs.length()==2&&docs.getJSONObject(0).getString("mime").contains("wordprocessingml"));
        File source=(File)docs.getJSONObject(1).get("source");
        check(docs.getJSONObject(1).getString("name").equals("notes.pdf")&&source.isFile());
        media.release(docs);
        check(!source.exists());
        // Stub codecs test ownership, timeline and metadata, not actual decoding.
        String still=put(media,GPT,"image","photo.png",tail);
        JSONArray photo=media.prepare(ROOM,GPT,ticket(still));
        File image=(File)photo.getJSONObject(0).get("source");
        check(Bitmap.live==0&&Arrays.equals(Files.readAllBytes(image.toPath()),tail));
        media.release(photo);
        String mislabeled=put(media,CODEX,"image","photo.jpg",tail);
        rejects("media-format",()->media.prepare(ROOM,CODEX,ticket(mislabeled)));
        ImageDecoder.animated=true;
        String motion=put(media,GPT,"image","animated.png",tail);
        rejects("media-format",()->media.prepare(ROOM,GPT,ticket(motion)));
        String video=put(media,CODEX,"frames","video.mp4",tail);
        JSONArray frames=media.prepare(ROOM,CODEX,ticket(video));
        check(MediaMetadataRetriever.times.equals(Arrays.asList(1000000L,3000000L,5000000L,7000000L)));
        check(frames.length()==4&&dir.list().length==5&&MediaMetadataRetriever.released==1);
        for(int i=0;i<4;i++){
            JSONObject frame=frames.getJSONObject(i);
            check(frame.getString("type").equals("image")&&frame.getString("name").equals("frame-"+(i+1)+".jpg")
                &&new File(frame.getString("path")).length()==1);
        }
        media.release(frames);
        check(dir.list().length==1);
        MediaMetadataRetriever.failAt=3;
        String partial=put(media,GPT,"frames","broken.mov",tail);
        rejects("media-format",()->media.prepare(ROOM,GPT,ticket(partial)));
        check(Bitmap.live==0&&MediaMetadataRetriever.released==2&&dir.list().length==1);
        String message="hello שלום 🌍";
        String txt=put(media,GOOGLE,"text","note.txt",("\ufeff"+message).getBytes(StandardCharsets.UTF_8));
        JSONArray prepared=media.prepare(ROOM,GOOGLE,ticket(txt));
        check(message.equals(prepared.getJSONObject(0).getString("text")));
        media.release(prepared);
        String invalid=put(media,CODEX,"text","bad.txt",new byte[]{(byte)255});
        rejects("media-format",()->media.prepare(ROOM,CODEX,ticket(invalid)));
        check(dir.list().length==1);
        String pending=put(media,CODEX,"voice","clip.ogg",tail);
        rejects("media-expired",()->media.handle(action(GPT,"mediaDrop").put("token",pending)));
        check(media.handle(action(CODEX,"mediaDrop").put("token",pending)).getBoolean("ok"));
        check(dir.list().length==1);
        // Merely declaring a large recording doesn't allocate a large array.
        media.handle(start(CODEX,"voice","a.mp3","audio/mpeg",Math.min(1L<<33,dir.getUsableSpace()/4)));
        media.close();
        rejects("cancelled",()->media.handle(start(CODEX,"text","note.txt","text/plain",2)));
        for(int i=0;i<100&&dir.list().length>1;i++)Thread.sleep(10);
        check(keep.exists()&&dir.list().length==1);
        System.out.println("PhoneMedia passed "+count+" private staging checks");
    }
}
