package io.akeyo.genie.qa;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.media.MediaMetadataRetriever;
import java.io.*;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

/** Private staging for user-picked provider attachments. No URIs, paths or
 * network destinations from the page. Only the send worker consumes tickets. */
final class PhoneMedia implements AutoCloseable {
    private static final long IDLE_MS=30*60*1000L, DOCUMENT_BYTES=50_000_000L;
    private static final int CHUNK=49152, TEXT=12000;
    private static final String PRIVATE_NAME="[0-9a-f]{32}\\.[a-z0-9]{1,10}";
    private static boolean swept;
    private final File dir;
    private final Map<String,Part> pending=new HashMap<>();
    private final IdentityHashMap<JSONArray,List<File>> inUse=new IdentityHashMap<>();
    private volatile boolean closed;
    private Timer timer;

    PhoneMedia(Context context){this(context.getCacheDir());}
    PhoneMedia(File cache){dir=new File(cache,"phone-media");}

    private static final class Part {
        final String room,provider,name,mime,mode;
        final File file;
        final long size;
        long offset, touched=System.nanoTime(), recordingSeconds;
        Part(String room,String provider,String name,String mime,String mode,File file,long size){
            this.room=room;this.provider=provider;this.name=name;this.mime=mime;
            this.mode=mode;this.file=file;this.size=size;
        }
        JSONObject metadata() throws Exception {
            return new JSONObject().put("name",name).put("mode",mode).put("mime",mime).put("size",size);
        }
    }
    private static void require(boolean ok,String reason) throws IOException {
        if(!ok)throw new IOException(reason);
    }
    private void check() throws IOException {
        require(!closed&&!Thread.currentThread().isInterrupted(),"cancelled");
    }
    private static String id(){return UUID.randomUUID().toString().replace("-","");}
    private static String clean(String name){
        name=name.replace('\\','/');
        name=name.substring(name.lastIndexOf('/')+1).replaceAll("[\\p{Cc}\\p{Cf}]","").trim();
        if(name.isEmpty()||name.equals(".")||name.equals(".."))return "attachment";
        return name.codePointCount(0,name.length())>200?name.substring(name.offsetByCodePoints(name.length(),-200)):name;
    }
    private static String extension(String name){
        int at=name.lastIndexOf('.');
        return at<0?"":name.substring(at+1).toLowerCase(Locale.ROOT);
    }
    private static String mediaType(String type,String name){
        String mime=type.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
        switch(mime){
            case "image/jpg":return "image/jpeg";
            case "audio/x-wav":case "audio/wave":return "audio/wav";
            case "audio/x-m4a":return "audio/mp4";
            case "audio/mp3":return "audio/mpeg";
            case "application/ogg":return "audio/ogg";
        }
        if(!mime.isEmpty()&&!"application/octet-stream".equals(mime))return mime;
        switch(extension(name)){
            case "jpeg":case "jpg":return "image/jpeg";
            case "png":return "image/png";
            case "gif":return "image/gif";
            case "webp":return "image/webp";
            case "mp4":case "m4v":return "video/mp4";
            case "mov":return "video/quicktime";
            case "wav":return "audio/wav";
            case "mpeg":case "mp3":return "audio/mpeg";
            case "m4a":return "audio/mp4";
            case "opus":case "ogg":return "audio/ogg";
            case "pdf":return "application/pdf";
            case "doc":return "application/msword";
            case "docx":return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "odt":return "application/vnd.oasis.opendocument.text";
            case "rtf":return "application/rtf";
            case "xls":return "application/vnd.ms-excel";
            case "xlsx":return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "ppt":return "application/vnd.ms-powerpoint";
            case "pptx":return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            case "csv":return "text/csv";
            case "tsv":return "text/tab-separated-values";
            case "html":case "htm":return "text/html";
            case "xml":return "application/xml";
            case "md":return "text/markdown";
            case "json":return "application/json";
            default:return "application/octet-stream";
        }
    }
    private static String suffix(String mode,String mime,String provider) throws IOException {
        switch(mode){
            case "workspaceVoice":return suffix("voice",mime,provider);
            case "workspaceImage":return suffix("image",mime,provider);
            case "workspaceDocument":return suffix("document",mime,provider);
            case "workspace":
                require("chatgpt".equals(provider)||"codex".equals(provider),"media-format");
                return "blob";
            case "text":return "txt";
            case "document":
                require("chatgpt".equals(provider),"media-format");
                return "bin";
            case "voice":
                require("codex".equals(provider),"media-format");
                switch(mime){
                    case "audio/webm":return "webm";
                    case "audio/ogg":return "ogg";
                    case "audio/mpeg":return "mp3";
                    case "audio/wav":return "wav";
                    case "audio/mp4":return "m4a";
                    default:throw new IOException("media-format");
                }
            case "image":
                require(!"antigravity".equals(provider),"media-format");
                switch(mime){
                    case "image/jpeg":return "jpg";
                    case "image/png":return "png";
                    case "image/gif":return "gif";
                    case "image/webp":return "webp";
                    default:throw new IOException("media-format");
                }
            case "frames":
                require(!"antigravity".equals(provider)&&mime.startsWith("video/"),"media-format");
                return "video";
            default:throw new IOException("invalid");
        }
    }
    private static synchronized void initialize(File dir) throws IOException {
        require((dir.isDirectory()||dir.mkdirs())&&!Files.isSymbolicLink(dir.toPath()),"storage");
        if(swept)return;
        File[] stale=dir.listFiles();
        if(stale!=null)for(File f:stale)if(f.getName().matches(PRIVATE_NAME))f.delete();
        swept=true;
    }
    private static void space(File dir,long bytes) throws IOException {
        // Leave headroom for SQLite, Android and the user's other apps.
        require(dir.getUsableSpace()-(16L<<20)>=bytes,"storage");
    }
    private void reap(){
        for(Iterator<Part> it=pending.values().iterator();it.hasNext();){
            Part p=it.next();
            if(closed||System.nanoTime()-p.touched>=IDLE_MS*1000000){
                it.remove();p.file.delete();
            }
        }
        if(pending.isEmpty()&&timer!=null){timer.cancel();timer=null;}
    }
    private void schedule(){
        if(timer!=null)return;
        timer=new Timer("Genie unused attachment cleanup",true);
        timer.schedule(new TimerTask(){
            public void run(){synchronized(PhoneMedia.this){reap();}}
        },IDLE_MS,60_000L);
    }
    private Part part(String token,String room,String provider) throws IOException {
        Part p=pending.get(token);
        require(p!=null&&p.room.equals(room)&&p.provider.equals(provider),"media-expired");
        return p;
    }
    private static long number(JSONObject p,String field) throws IOException {
        Object n=p.opt(field);
        require(n instanceof Long||n instanceof Integer,"invalid");
        return ((Number)n).longValue();
    }
    synchronized JSONObject handle(JSONObject p) throws Exception {
        check();
        String op=p.optString("op"),room=p.optString("room"),provider=p.optString("provider");
        require(room.matches("[a-f0-9]{32}")&&provider.matches("chatgpt|codex|antigravity"),"invalid");
        if("mediaStart".equals(op)){
            reap();
            String name=clean(p.optString("name","")),mode=p.optString("mode");
            String mime=mediaType(p.optString("mime",""),name);
            if("application/octet-stream".equals(mime)){
                if("webm".equals(extension(name)))mime=("voice".equals(mode)||"workspaceVoice".equals(mode))?"audio/webm":"video/webm";
                else if("text".equals(mode)||extension(name).matches("txt|java|kt|ts|js|py|sh|css|c|cpp|go|rs|rb|yaml|yml|log"))mime="text/plain";
            }
            require(mime.length()<=255&&mime.matches("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+"),"media-format");
            String ext=suffix(mode,mime,provider);
            long size=number(p,"size");
            require(size>0,"media-format");
            if("document".equals(mode)||"workspaceDocument".equals(mode))require(size<DOCUMENT_BYTES,"media-size");
            if("text".equals(mode))require(size<=4L*TEXT+3,"media-size");
            initialize(dir);space(dir,size);
            // Bound outstanding staging metadata even for abandoned tiny files.
            require(pending.size()<1500,"storage");
            String token=id();
            File file=new File(dir,id()+"."+ext);
            require(file.createNewFile(),"storage");
            Part item=new Part(room,provider,name,mime,mode,file,size);
            if(mime.startsWith("audio/"))item.recordingSeconds=p.optLong("recordingSeconds",0);
            pending.put(token,item);schedule();
            return item.metadata().put("token",token).put("offset",0);
        }
        String token=p.optString("token");
        if("mediaDrop".equals(op)){
            if(pending.containsKey(token)){
                part(token,room,provider).file.delete();pending.remove(token);
                if(pending.isEmpty())reap();
            }
            return new JSONObject().put("ok",true);
        }
        require("mediaChunk".equals(op),"invalid");
        Part item=part(token,room,provider);
        require(number(p,"offset")==item.offset,"invalid");
        String data=p.optString("data");
        require(!data.isEmpty()&&data.length()<=CHUNK/3*4,"invalid");
        byte[] bytes;
        try{bytes=Base64.getDecoder().decode(data);}
        catch(IllegalArgumentException bad){throw new IOException("invalid");}
        require(bytes.length<=item.size-item.offset,"invalid");
        try{
            if(item.offset/(4<<20)!=(item.offset+bytes.length)/(4<<20))space(dir,bytes.length);
            try(OutputStream out=Files.newOutputStream(item.file.toPath(),StandardOpenOption.APPEND,LinkOption.NOFOLLOW_LINKS)){
                out.write(bytes);
            }
        }catch(IOException failed){
            pending.remove(token);item.file.delete();if(pending.isEmpty())reap();
            throw new IOException("storage");
        }
        item.offset+=bytes.length;item.touched=System.nanoTime();
        return new JSONObject().put("offset",item.offset);
    }
    private synchronized List<Part> select(String room,String provider,JSONArray tokens) throws IOException {
        check();
        List<Part> selected=new ArrayList<>();
        if(tokens==null)return selected;
        require(tokens.length()<=pending.size(),"media-expired");
        Set<String> seen=new HashSet<>();
        long documents=0;
        for(int i=0;i<tokens.length();i++){
            String token=tokens.optString(i);
            require(seen.add(token),"invalid");
            Part item=part(token,room,provider);
            require(item.offset==item.size&&item.file.length()==item.size&&
                    Files.isRegularFile(item.file.toPath(),LinkOption.NOFOLLOW_LINKS),"media-expired");
            if("document".equals(item.mode)||"workspaceDocument".equals(item.mode)){
                documents+=item.size;require(documents<=DOCUMENT_BYTES,"media-size");
            }
            selected.add(item);
        }
        return selected;
    }
    synchronized JSONArray metadata(String room,String provider,JSONArray tokens) throws Exception {
        JSONArray meta=new JSONArray();
        // Only the local transcript gets recording metadata. Workspace and
        // provider descriptors are unchanged, including for ordinary audio.
        for(Part p:select(room,provider,tokens)){
            JSONObject entry=p.metadata();
            if(p.recordingSeconds>0)entry.put("recordingSeconds",p.recordingSeconds);
            meta.put(entry);
        }
        return meta;
    }
    private static JSONObject descriptor(String provider,String type,String mime,String name,File file) throws Exception {
        JSONObject data=new JSONObject().put("type",type).put("mime",mime).put("name",name);
        // No browser-provided paths. Codex reads its local attachment and
        // the ChatGPT adapter streams from a File without retaining base64.
        return "codex".equals(provider)?data.put("path",file.getAbsolutePath()):data.put("source",file);
    }
    private static String text(File file) throws IOException {
        try{
            String s=StandardCharsets.UTF_8.newDecoder().decode(
                    java.nio.ByteBuffer.wrap(Files.readAllBytes(file.toPath()))).toString();
            if(s.startsWith("\ufeff"))s=s.substring(1);
            require(s.indexOf(0)<0&&!s.trim().isEmpty(),"media-format");
            require(s.codePointCount(0,s.length())<=TEXT,"media-size");
            return s;
        }catch(CharacterCodingException e){throw new IOException("media-format");}
    }
    private static void still(Part p) throws IOException {
        // Inspect a tiny software thumbnail, send the original selected bytes.
        try{
            Bitmap bitmap=ImageDecoder.decodeBitmap(ImageDecoder.createSource(p.file),(decoder,info,source)->{
                if(!p.mime.equals(info.getMimeType())||info.isAnimated())throw new IllegalArgumentException();
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                decoder.setTargetSize(1,1);
            });
            bitmap.recycle();
        }catch(RuntimeException|IOException e){throw new IOException("media-format");}
    }
    private void frames(Part p,JSONArray out,List<File> owned) throws Exception {
        MediaMetadataRetriever reader=new MediaMetadataRetriever();
        try(FileInputStream in=new FileInputStream(p.file)){
            reader.setDataSource(in.getFD());
            long duration=Long.parseLong(reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
            require(duration>0&&duration<=Long.MAX_VALUE/1000,"media-format");
            for(int i=0;i<4;i++){
                check();
                long timeUs=duration*125*(2*i+1);
                Bitmap frame=reader.getScaledFrameAtTime(timeUs,MediaMetadataRetriever.OPTION_CLOSEST,1280,1280);
                require(frame!=null,"media-format");
                try{
                    space(dir,1L<<20);
                    File file=new File(dir,id()+".jpg");
                    try(OutputStream output=new BufferedOutputStream(Files.newOutputStream(file.toPath(),StandardOpenOption.CREATE_NEW))){
                        owned.add(file);
                        require(frame.compress(Bitmap.CompressFormat.JPEG,88,output),"media-format");
                    }
                    out.put(descriptor(p.provider,"image","image/jpeg","frame-"+(i+1)+".jpg",file));
                }finally{frame.recycle();}
            }
        }catch(RuntimeException e){throw new IOException("media-format");}
        finally{try{reader.release();}catch(Exception ignored){}}
    }
    /** Worker only. A successful claim transfers file lifetime from the
     * cancellable draft to this send. release() receives the very same array. */
    JSONArray prepare(String room,String provider,JSONArray tokens) throws Exception {
        return prepare(room,provider,tokens,false);
    }
    JSONArray prepare(String room,String provider,JSONArray tokens,boolean agent) throws Exception {
        JSONArray out=new JSONArray();
        if(tokens==null||tokens.length()==0)return out;
        List<Part> selected;
        List<File> owned=new ArrayList<>();
        synchronized(this){
            selected=select(room,provider,tokens);
            for(Part p:selected)require(p.mode.startsWith("workspace")==agent,"media-format");
            for(int i=0;i<tokens.length();i++){
                pending.remove(tokens.optString(i));owned.add(selected.get(i).file);
            }
            if(pending.isEmpty())reap();
        }
        boolean handed=false;
        try{
            int length=0;
            for(Part p:selected){
                check();
                switch(p.mode){
                    case "workspaceVoice":case "workspaceImage":case "workspaceDocument":case "workspace":{
                        JSONObject entry=p.metadata().put("mode","workspace").put("source",p.file);
                        if(!"workspace".equals(p.mode)){
                            if("workspaceImage".equals(p.mode))still(p);
                            String kind="workspaceVoice".equals(p.mode)?"audio":"workspaceImage".equals(p.mode)?"image":"file";
                            entry.put("native",descriptor(provider,kind,p.mime,p.name,p.file));
                        }
                        out.put(entry);break;
                    }
                    case "image":
                        still(p);
                        out.put(descriptor(provider,"image",p.mime,p.name,p.file));break;
                    case "voice":
                        out.put(descriptor(provider,"audio",p.mime,p.name,p.file));break;
                    case "document":
                        out.put(descriptor(provider,"file",p.mime,p.name,p.file));break;
                    case "text":
                        String content=text(p.file);
                        length+=content.codePointCount(0,content.length());
                        require(length<=TEXT,"media-size");
                        out.put(new JSONObject().put("type","text").put("text",content).put("name",p.name));
                        p.file.delete();break;
                    case "frames":
                        frames(p,out,owned);p.file.delete();break;
                    default:throw new IOException("invalid");
                }
            }
            synchronized(this){
                check();inUse.put(out,owned);handed=true;
            }
            return out;
        }finally{
            if(!handed)for(File f:owned)f.delete();
        }
    }
    void release(JSONArray prepared){
        List<File> files;
        synchronized(this){files=inUse.remove(prepared);}
        if(files!=null)for(File f:files)f.delete();
    }
    @Override public void close(){
        closed=true;
        // Never block the Activity waiting on a disk write. In-flight sends
        // keep their own copies until the provider worker's finally block.
        new Thread(()->{synchronized(this){reap();}},"Genie discard attachments").start();
    }
}
