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
    private static void workspace(PhoneMedia media,File cache)throws Exception{
        byte[] bytes={4,3,2,1};
        PhoneAgentWorkspace gpt=new PhoneAgentWorkspace(cache.getCanonicalFile(),ROOM,GPT,null,null);
        PhoneAgentWorkspace codex=new PhoneAgentWorkspace(cache.getCanonicalFile(),ROOM,CODEX,null,null);
        rejects("media-format",()->media.handle(start(GOOGLE,"workspace","a","text/plain",1)));
        rejects("media-format",()->media.handle(start(GPT,"workspaceVoice","a.ogg","audio/ogg",1)));
        rejects("media-format",()->media.handle(start(CODEX,"workspaceDocument","a.pdf","application/pdf",1)));
        rejects("media-format",()->media.handle(start(CODEX,"workspaceImage","a.wav","audio/wav",1)));
        rejects("media-format",()->media.handle(start(CODEX,"workspace","empty.bin","application/octet-stream",0)));
        rejects("media-size",()->media.handle(start(GPT,"workspaceDocument","big.pdf","application/pdf",50000000)));
        String clip=media.handle(start(GPT,"workspace","../movie.webm","video/webm",bytes.length)).getString("token");
        rejects("media-expired",()->media.prepare(ROOM,GPT,ticket(clip),true));
        rejects("invalid",()->media.handle(chunk(GPT,clip,0,new byte[5])));
        check(media.handle(chunk(GPT,clip,0,bytes)).getInt("offset")==bytes.length);
        rejects("media-expired",()->media.prepare(OTHER,GPT,ticket(clip),true));
        rejects("media-expired",()->media.prepare(ROOM,CODEX,ticket(clip),true));
        rejects("media-format",()->media.prepare(ROOM,GPT,ticket(clip)));
        String normal=put(media,GPT,"text","readme.txt",new byte[]{65});
        JSONArray mixed=ticket(clip).put(normal);
        rejects("media-format",()->media.prepare(ROOM,GPT,mixed,true));
        rejects("media-format",()->media.prepare(ROOM,GPT,mixed,false));
        // A rejected multi-selection must consume neither ticket.
        JSONArray plain=media.prepare(ROOM,GPT,ticket(normal));
        check(plain.getJSONObject(0).getString("text").equals("A"));media.release(plain);
        String pdf=put(media,GPT,"workspaceDocument","file.pdf",bytes);
        String image=put(media,GPT,"workspaceImage","image.png",bytes);
        JSONArray tickets=ticket(clip).put(pdf).put(image);
        JSONArray labels=media.metadata(ROOM,GPT,tickets);
        check(labels.length()==3&&labels.getJSONObject(1).getString("mode").equals("workspaceDocument")
            &&!labels.toString().contains(clip)&&!labels.toString().contains("source"));
        JSONArray batch=media.prepare(ROOM,GPT,tickets,true);
        rejects("media-expired",()->media.prepare(ROOM,GPT,tickets,true));
        check(batch.length()==3&&!batch.getJSONObject(0).has("native"));
        for(int i=0;i<batch.length();i++){
            JSONObject part=batch.getJSONObject(i);
            check(part.getString("mode").equals("workspace")&&part.getInt("size")==bytes.length);
            File original=(File)part.get("source");
            check(Arrays.equals(bytes,Files.readAllBytes(original.toPath())));
            if(i>0)check(part.getJSONObject("native").get("source")==original);
        }
        check(batch.getJSONObject(1).getJSONObject("native").getString("type").equals("file"));
        check(batch.getJSONObject(2).getJSONObject("native").getString("type").equals("image"));
        gpt.accept(batch);
        check(gpt.attachments().length()==3&&!gpt.attachments().toString().contains(cache.toString()));
        for(int i=1;i<batch.length();i++){
            File held=(File)batch.getJSONObject(i).getJSONObject("native").get("source");
            check(held.equals(gpt.resolve(gpt.attachments().getJSONObject(i).getString("path"))));
        }
        media.release(batch);
        check(Arrays.equals(bytes,Files.readAllBytes(gpt.resolve("inbox/movie.webm").toPath())));
        rejects("invalid-path",()->codex.resolve("inbox/movie.webm"));
        String voice=put(media,CODEX,"workspaceVoice","note.webm",bytes);
        String photo=put(media,CODEX,"workspaceImage","photo.png",bytes);
        JSONArray files=media.prepare(ROOM,CODEX,ticket(voice).put(photo),true);
        JSONObject sound=files.getJSONObject(0).getJSONObject("native");
        check(sound.getString("mime").equals("audio/webm")&&sound.getString("type").equals("audio"));
        check(files.getJSONObject(1).getJSONObject("native").getString("type").equals("image"));
        codex.accept(files);
        for(int i=0;i<files.length();i++){
            File held=new File(files.getJSONObject(i).getJSONObject("native").getString("path"));
            check(held.isFile()&&held.equals(files.getJSONObject(i).get("source")));
        }
        media.release(files);
        for(int i=0;i<files.length();i++){
            check(!((File)files.getJSONObject(i).get("source")).exists());
            File saved=codex.resolve(codex.attachments().getJSONObject(i).getString("path"));
            check(Arrays.equals(bytes,Files.readAllBytes(saved.toPath())));
        }
        // A rejected image must release all files claimed for this turn.
        String first=put(media,CODEX,"workspace","local.bin",bytes);
        String bad=put(media,CODEX,"workspaceImage","not-png.jpg",bytes);
        rejects("media-format",()->media.prepare(ROOM,CODEX,ticket(first).put(bad),true));
        PhoneAgentWorkspace.erase(cache.getCanonicalFile(),ROOM,CODEX);
        check(gpt.resolve("inbox/file.pdf").isFile());
        PhoneAgentWorkspace.erase(cache.getCanonicalFile(),ROOM,GPT);
    }
    public static void main(String[] args) throws Exception {
        File cache=new File(args[0]),dir=new File(cache,"phone-media");
        check(dir.mkdir());
        File keep=new File(dir,"unrelated"),stale=new File(dir,ROOM+".webm");
        check(keep.createNewFile()&&stale.createNewFile());
        PhoneMedia media=new PhoneMedia(cache);
        check(media.prepare(ROOM,GPT,null).length()==0);
        JSONObject audio=media.handle(start(CODEX,"voice","../../a.webm","Audio/WebM;codecs=opus",49155)
            .put("recordingSeconds",10));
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
        check(media.metadata(ROOM,CODEX,ticket(token)).getJSONObject(0).getLong("recordingSeconds")==10);
        JSONArray selected=media.prepare(ROOM,CODEX,ticket(token));
        check(selected.getJSONObject(0).getString("type").equals("audio"));
        check(!selected.getJSONObject(0).has("recordingSeconds"));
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
        workspace(media,cache);
        check(dir.list().length==1&&keep.exists());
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
