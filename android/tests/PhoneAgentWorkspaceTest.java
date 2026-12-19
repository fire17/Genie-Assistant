package io.akeyo.genie.qa;

import java.io.*;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.json.*;

/** Real workspace storage and routing. No live accounts, codecs or user files. */
public final class PhoneAgentWorkspaceTest {
    private static final String ROOM="a123456789abcdef0123456789abcdef";
    private static final String OTHER="b123456789abcdef0123456789abcdef";
    private static File base;
    private static int checks;
    private interface Attempt { void run() throws Exception; }
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
        checks++;
    }
    private static void rejects(String reason,Attempt attempt) throws Exception {
        try { attempt.run();throw new AssertionError("Expected "+reason); }
        catch (IOException error) { check(reason.equals(error.getMessage())); }
    }
    private static JSONObject obj(Object... fields) throws Exception {
        JSONObject value=new JSONObject();
        for (int i=0;i<fields.length;i+=2) value.put((String)fields[i],fields[i+1]);
        return value;
    }
    private static PhoneAgentWorkspace workspace(String room,String provider) throws Exception {
        return new PhoneAgentWorkspace(base,room,provider,s->{},null);
    }
    private static JSONObject prepared(String name,byte[] data) throws Exception {
        Path source=Files.createTempFile(base.toPath(),"selected-",".part");
        Files.write(source,data);
        return obj("mode","workspace","source",source.toFile(),"name",name);
    }
    private static JSONObject ok(PhoneAgentWorkspace ws,String tool,Object... args) throws Exception {
        JSONObject result=ws.call(tool,obj(args));
        check(result.getBoolean("success") && !result.toString().contains(base.getName()));
        return new JSONObject(result.getString("text"));
    }
    private static void denied(PhoneAgentWorkspace ws,String reason,String tool,Object... args) throws Exception {
        JSONObject result=ws.call(tool,obj(args));
        check(!result.getBoolean("success") && reason.equals(result.getString("text")));
    }
    private static void originals() throws Exception {
        PhoneAgentWorkspace ws=workspace(ROOM,"codex");
        String head=String.join("",Collections.nCopies(16382,"x")), tail="🙂 שלום";
        byte[] bytes=(head+tail).getBytes(StandardCharsets.UTF_8);
        JSONObject original=prepared("note.txt",bytes);
        ws.accept(new JSONArray().put(original).put(prepared("note.txt",new byte[]{65})));
        check(!((File)original.get("source")).exists());
        JSONArray added=ws.attachments();
        check(added.length()==2 && !added.toString().contains(base.getName()));
        String path=added.getJSONObject(0).getString("path");
        check("inbox/note.txt".equals(path) && !path.equals(added.getJSONObject(1).getString("path")));
        check(Arrays.equals(bytes,Files.readAllBytes(ws.resolve(path).toPath())));
        JSONObject first=ok(ws,"read_text","path",path);
        check(first.getString("text").equals(head) && first.getInt("next_offset")==16382);
        JSONObject second=ok(ws,"read_text","path",path,"offset",first.getInt("next_offset"));
        check(second.getString("text").equals(tail) && !second.has("next_offset"));
        check(ok(ws,"read_text","path",path,"offset",bytes.length).getString("text").isEmpty());
        denied(ws,"bad-range","read_text","path",path,"offset",-1);
        denied(ws,"bad-range","read_text","path",path,"offset",bytes.length+1);
        check(!ws.call("read_text",obj("path",path,"offset",16383)).getBoolean("success"));
        check(workspace(ROOM,"codex").attachments().length()==0);
        JSONArray more=new JSONArray();
        for (int i=0;i<39;i++) more.put(prepared("sample"+i,new byte[]{42}));
        ws.accept(more);
        JSONObject page=ok(ws,"list_files"), rest=ok(ws,"list_files","offset",40);
        check(page.getInt("count")==41 && page.getJSONArray("files").length()==40);
        check(rest.getInt("offset")==40 && rest.getJSONArray("files").length()==1);
        Set<String> paths=new HashSet<>();
        for (JSONObject p:new JSONObject[]{page,rest}) {
            JSONArray list=p.getJSONArray("files");
            for (int i=0;i<list.length();i++) paths.add(list.getJSONObject(i).getString("path"));
        }
        check(paths.size()==41 && paths.contains(path));
    }
    private static void writing() throws Exception {
        List<String> progress=new ArrayList<>();
        PhoneAgentWorkspace ws=new PhoneAgentWorkspace(base,ROOM,"codex",progress::add,null);
        String name="סיכום.txt";
        String path=ok(ws,"write_text","name",name,"text","שלום").getString("path");
        String copy=ok(ws,"write_text","name",name,"text","second").getString("path");
        check(("out/"+name).equals(path) && !copy.equals(path));
        check(ok(ws,"read_text","path",path).getString("text").equals("שלום"));
        check(ok(ws,"read_text","path",copy).getString("text").equals("second"));
        String safe=ok(ws,"write_text","name","../../escape","text","safe").getString("path");
        check(safe.startsWith("out/") && ws.resolve(safe).getParentFile().getName().equals("out"));
        denied(ws,"media-size","write_text","name","large","text",new String(new char[65537]));
        denied(ws,"unsupported","run_lua","script","test");
        check(!ws.specs().toString().contains("run_lua"));
        check(ws.events().length()==progress.size() && path.equals(ws.events().getJSONObject(0).getString("path")));
        check("media-size".equals(ws.events().getJSONObject(5).getString("error")));
        check(!ws.events().toString().contains("second"));
        PhoneAgentWorkspace compute=new PhoneAgentWorkspace(base,ROOM,"codex",s->{},(script,input)->{
            check(script.equals("copy") && input.equals("שלום"));
            return input;
        });
        check(compute.specs().toString().contains("run_lua"));
        String output=ok(compute,"run_lua","script","copy","path",path,"name","saved.txt").getString("path");
        check(ok(compute,"read_text","path",output).getString("text").equals("שלום"));
        denied(compute,"media-size","run_lua","script","copy","path","inbox/note.txt");
    }
    private static void isolation() throws Exception {
        PhoneAgentWorkspace ws=workspace(ROOM,"codex"), sibling=workspace(ROOM,"chatgpt"), other=workspace(OTHER,"codex");
        rejects("invalid",()->workspace("../room","codex"));
        rejects("invalid",()->workspace(ROOM,"../chatgpt"));
        rejects("invalid",()->PhoneAgentWorkspace.erase(base,"..",""));
        for (PhoneAgentWorkspace fresh:new PhoneAgentWorkspace[]{sibling,other}) {
            check(fresh.files(0).getInt("count")==0);
            denied(fresh,"invalid-path","read_text","path","inbox/note.txt");
            ok(fresh,"write_text","name","keep","text","isolated");
        }
        for (String path:new String[]{"..","inbox/../note.txt","out/../../chatgpt/out/keep",
            "inbox/a/b","out/.hidden","out/a\\b",base.getAbsolutePath(),"https://example.invalid"}) {
            denied(ws,"invalid-path","read_text","path",path);
        }
        Path target=sibling.resolve("out/keep").toPath();
        Path link=ws.resolve("inbox/note.txt").toPath().resolveSibling("link");
        int count=ws.files(0).getInt("count");
        Files.createSymbolicLink(link,target);
        check(ws.files(0).getInt("count")==count);
        denied(ws,"invalid-path","read_text","path","inbox/link");
        denied(ws,"invalid-path","media_info","path","inbox/link");
        check(PhoneAgentMedia.invocations==0);
        rejects("invalid",()->ws.accept(new JSONArray().put(obj("mode","workspace","source",link.toFile(),"name","test"))));
        rejects("invalid",()->ws.accept(new JSONArray().put(obj("mode","workspace","source",target.toString(),"name","test"))));
        Path fake=base.toPath().resolve("agent-files").resolve(OTHER).resolve("chatgpt");
        Files.createSymbolicLink(fake,target.getParent().getParent());
        rejects("unsafe",()->workspace(OTHER,"chatgpt"));
        rejects("unsafe",()->PhoneAgentWorkspace.erase(base,OTHER,"chatgpt"));
        Files.delete(fake);
    }
    private static void media() throws Exception {
        PhoneAgentWorkspace ws=workspace(ROOM,"codex");
        ws.accept(new JSONArray().put(prepared("clip.mp4",new byte[]{3,2,1})));
        String clip="inbox/clip.mp4";
        check(ok(ws,"media_info","path",clip).getString("operation").equals("info"));
        check(ok(ws,"audio_levels","path",clip).getString("operation").equals("waveform"));
        int before=ws.files(0).getInt("count");
        JSONObject preview=ws.call("view_frame",obj("path",clip,"time_ms",250));
        check(preview.getBoolean("success") && preview.getString("image").equals("data:image/jpeg;base64,AQID"));
        check(new JSONObject(preview.getString("text")).getInt("position")==250 && ws.files(0).getInt("count")==before);
        JSONObject frame=ok(ws,"view_frame","path",clip,"name","still");
        check(frame.getString("path").equals("out/still.jpg"));
        JSONObject audio=ok(ws,"extract_audio","path",clip,"name","sample","sample_rate",16000);
        check(audio.getString("path").equals("out/sample.wav") && ws.resolve("out/sample.wav").length()==3);
        JSONObject trim=ok(ws,"trim_video","path",clip,"name","short.mp4","start_ms",0,"end_ms",100);
        check(trim.getString("path").equals("out/short.mp4") && trim.getString("operation").equals("trim"));
        check(ws.events().getJSONObject(4).getString("path").equals("out/sample.wav"));
        check(!ws.events().toString().contains("base64"));
        PhoneAgentMedia.fail=true;
        try { denied(ws,"tool-failed","extract_audio","path",clip,"name","failed"); }
        finally { PhoneAgentMedia.fail=false; }
        PhoneAgentMedia.cancel=true;
        try { rejects("cancelled",()->ws.call("extract_audio",obj("path",clip,"name","cancelled"))); }
        finally { PhoneAgentMedia.cancel=false;Thread.interrupted(); }
        File out=ws.resolve("out/sample.wav").getParentFile();
        check(out.list((dir,name)->name.startsWith(".")).length==0 && ws.files(0).getInt("count")==before+3);
        // Simulate a nearly full per-turn byte budget without allocating 128 MiB.
        Field used=PhoneAgentWorkspace.class.getDeclaredField("generated");
        used.setAccessible(true);
        used.setLong(ws,(128L<<20)-1);
        denied(ws,"agent-limit","extract_audio","path",clip,"name","excess");
        check(out.list((dir,name)->name.startsWith(".")).length==0 && ws.files(0).getInt("count")==before+3);
    }
    private static void returnDraft() throws Exception {
        PhoneAgentWorkspace ws=workspace(ROOM,"codex");
        String path=ok(ws,"write_text","name","return.txt","text","test").getString("path");
        byte[] original=new byte[100123];new Random(1).nextBytes(original);
        File file=ws.resolve(path);Files.write(file.toPath(),original);
        PhoneAgentReturn bridge=new PhoneAgentReturn();
        JSONArray files=bridge.list(ws,0,ROOM,"codex","owner").getJSONArray("files");
        Map<String,String> offers=new HashMap<>();
        for(int i=0;i<files.length();i++){
            JSONObject row=files.getJSONObject(i);
            if(row.has("offer")){
                check(row.getString("path").startsWith("out/"));
                offers.put(row.getString("path"),row.getString("offer"));
            }
        }
        String offer=offers.get(path);check(offer!=null);
        rejects("invalid-path",()->bridge.begin(ROOM,"codex","owner","inbox/clip.mp4"));
        rejects("media-expired",()->bridge.begin(OTHER,"codex","owner",offer));
        rejects("media-expired",()->bridge.begin(ROOM,"chatgpt","owner",offer));
        rejects("media-expired",()->bridge.begin(ROOM,"codex","other",offer));
        JSONObject result=bridge.begin(ROOM,"codex","owner",offer);
        check(result.getString("name").equals("return.txt") && result.getLong("size")==original.length);
        String ticket=result.getString("ticket");
        rejects("invalid-path",()->bridge.begin(ROOM,"codex","owner",offer));
        rejects("media-expired",()->bridge.chunk(ROOM,"codex","owner",offer,0));
        rejects("media-expired",()->bridge.chunk(ROOM,"codex","owner",ticket,5));
        rejects("media-expired",()->bridge.chunk(ROOM,"codex","other",ticket,0));
        ByteArrayOutputStream copy=new ByteArrayOutputStream();
        int chunks=0;
        while(copy.size()<original.length){
            JSONObject data=bridge.chunk(ROOM,"codex","owner",ticket,copy.size());
            copy.write(Base64.getDecoder().decode(data.getString("data")));
            check(copy.size()==data.getLong("offset"));chunks++;
        }
        check(chunks>1&&Arrays.equals(original,copy.toByteArray()));
        rejects("media-expired",()->bridge.chunk(ROOM,"codex","owner",ticket,original.length));
        JSONArray rows=bridge.list(ws,0,ROOM,"codex","owner").getJSONArray("files");
        for(int i=0;i<rows.length();i++)if(rows.getJSONObject(i).getString("path").equals(path)){
            String stale=rows.getJSONObject(i).getString("offer");
            Files.write(file.toPath(),new byte[]{4,2});
            rejects("invalid-path",()->bridge.begin(ROOM,"codex","owner",stale));
        }
    }
    private static void limitsAndErase() throws Exception {
        PhoneAgentWorkspace ws=workspace(ROOM,"codex");
        Thread.currentThread().interrupt();
        try { rejects("cancelled",()->ws.call("write_text",obj("name","stop","text","stop"))); }
        finally { Thread.interrupted(); }
        check(ws.events().length()==0);
        for (int i=0;i<24;i++) ok(ws,"read_text","path","out/saved.txt");
        rejects("agent-limit",()->ws.call("list_files",obj()));
        check(ws.events().length()==24);
        PhoneAgentWorkspace.erase(base,ROOM,"codex");
        check(ws.files(0).getInt("count")==0);
        check(workspace(ROOM,"chatgpt").resolve("out/keep").isFile());
        PhoneAgentWorkspace.erase(base,ROOM,"");
        PhoneAgentWorkspace.erase(base,ROOM,"");
        check(workspace(ROOM,"chatgpt").files(0).getInt("count")==0);
        check(workspace(OTHER,"codex").resolve("out/keep").isFile());
        PhoneAgentWorkspace.erase(base,OTHER,"");
    }
    public static void main(String[] args) throws Exception {
        base=Files.createDirectory(Paths.get(args[0],"sandbox")).toRealPath().toFile();
        Path alias=base.toPath().resolveSibling("android-user-alias");
        Files.createSymbolicLink(alias,base.toPath());
        PhoneAgentWorkspace aliased=new PhoneAgentWorkspace(alias.toFile(),ROOM,"chatgpt",s->{},null);
        ok(aliased,"write_text","name","sample.txt","text","same room");
        check(workspace(ROOM,"chatgpt").resolve("out/sample.txt").length()==9);
        PhoneAgentWorkspace.erase(alias.toFile(),ROOM,"");
        check(workspace(ROOM,"chatgpt").files(0).getInt("count")==0);
        Files.delete(alias);
        originals();writing();isolation();media();returnDraft();limitsAndErase();
        System.out.println("Phone agent workspace passed "+checks+" offline checks");
    }
}
