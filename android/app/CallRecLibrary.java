package io.akeyo.genie.qa;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.regex.Pattern;

/** Device-only library. The completed audio file is the commit marker. */
final class CallRecLibrary {
    static final int PAGE=50, MAX_IMPORT=20;
    static final long LIMIT=256L*1024*1024, RESERVE=64L*1024*1024;
    static final Pattern ID=Pattern.compile("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}");
    static final class Item {
        final String id;
        final File file;
        long at,ms;
        boolean starred,imported,silent;
        String title="",note="",source="mic",mime="audio/wav",recordingKey="";
        Item(String id,File file){this.id=id;this.file=file;}
        void edit(String name,String memo,boolean star) throws IOException {
            if(name.length()>100||memo.length()>1500)throw new IOException("invalid");
            title=name.trim();note=memo;starred=star;
        }
        String extension(){
            switch(mime){
                case "audio/mp4":return "m4a";
                case "audio/mpeg":return "mp3";
                case "audio/aac":return "aac";
                case "audio/ogg":return "ogg";
                case "audio/flac":return "flac";
                case "audio/webm":return "webm";
                case "audio/amr":return "amr";
                case "audio/3gpp":return "3gp";
                case "audio/wav":return "wav";
                default:return "";
            }
        }
    }
    private final File root;
    private static File prepared;
    private static final Pattern STAGING=Pattern.compile("(?:import|edit)-[0-9]+\\.tmp");
    // Both import paths and metadata edits run in the app process. Clean up
    // interrupted copies once, before any worker creates its first temp file.
    // A WAV in progress has its own recovery path and is never staging data.
    private static synchronized void prepare(File dir){
        if(dir.equals(prepared))return;
        File[] copies=dir.listFiles((base,name)->STAGING.matcher(name).matches());
        if(copies!=null)for(File copy:copies)if(regular(copy))copy.delete();
        prepared=dir;
    }
    CallRecLibrary(File home){root=new File(home,"callrec");}
    File folder() throws IOException {
        if(!root.isDirectory()&&!root.mkdirs()&&!root.isDirectory())throw new IOException("storage");
        prepare(root);
        return root;
    }
    private File path(String id,String suffix) throws IOException {
        if(!ID.matcher(id).matches())throw new IOException("invalid");
        return new File(root,id+suffix);
    }
    private static boolean regular(File f){return Files.isRegularFile(f.toPath(),LinkOption.NOFOLLOW_LINKS);}
    private static void replace(File from,File to)throws IOException{
        Files.move(from.toPath(),to.toPath(),StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
    }
    void save(Item e)throws IOException{
        File meta=path(e.id,".meta");
        File tmp=File.createTempFile("edit-",".tmp",folder());
        try{
            try(FileOutputStream bytes=new FileOutputStream(tmp);
                DataOutputStream out=new DataOutputStream(new BufferedOutputStream(bytes))){
                out.writeInt(1);out.writeUTF(e.title);out.writeUTF(e.note);out.writeBoolean(e.starred);
                out.writeLong(e.at);out.writeLong(e.ms);out.writeUTF(e.mime);out.writeBoolean(e.silent);
                // Optional trailer. Earlier readers ignore it and old recordings stay playable.
                if(!e.imported&&e.recordingKey.matches("[0-9a-f]{64}"))out.writeUTF(e.recordingKey);
                out.flush();bytes.getFD().sync();
            }
            replace(tmp,meta);
        }finally{tmp.delete();}
    }
    private void load(Item e)throws IOException{
        File meta=path(e.id,".meta");
        if(!regular(meta)||meta.length()>8192)throw new IOException("missing");
        try(DataInputStream in=new DataInputStream(new BufferedInputStream(new FileInputStream(meta)))){
            if(in.readInt()!=1)throw new IOException("invalid");
            e.edit(in.readUTF(),in.readUTF(),in.readBoolean());
            e.at=in.readLong();e.ms=in.readLong();e.mime=in.readUTF();e.silent=in.readBoolean();
            if(!e.imported&&in.available()==66){
                String key=in.readUTF();
                if(key.matches("[0-9a-f]{64}"))e.recordingKey=key;
            }
            if(e.extension().isEmpty()||e.ms<0||e.at<0)throw new IOException("invalid");
        }
    }
    Item get(String id)throws IOException{
        File file=path(id,".wav");
        boolean imported=!regular(file);
        if(imported)file=path(id,".audio");
        if(!regular(file)||file.length()==0)throw new IOException("missing");
        Item e=new Item(id,file);e.imported=imported;
        if(imported){load(e);e.source="import";}
        else{
            try{load(e);}catch(IOException missing){
                e=new Item(id,file);e.ms=Math.max(0,file.length()-44)/32;
                e.at=Math.max(0,file.lastModified()-e.ms);
            }
            File src=path(id,".source");
            if(regular(src)&&src.length()<=24){
                String tag=new String(Files.readAllBytes(src.toPath()),java.nio.charset.StandardCharsets.UTF_8).trim();
                if(tag.equals("whatsapp")||tag.equals("vr"))e.source=tag;
            }
        }
        return e;
    }
    List<Item> search(String query,boolean favorites,String sort)throws IOException{
        File[] files=folder().listFiles();
        if(files==null)throw new IOException("storage");
        String term=query.trim().toLowerCase(Locale.ROOT);
        List<Item> matches=new ArrayList<>();
        for(File f:files){
            if(Thread.currentThread().isInterrupted())throw new InterruptedIOException();
            String name=f.getName();
            if(!name.endsWith(".wav")&&!name.endsWith(".audio"))continue;
            try{
                Item e=get(name.substring(0,name.lastIndexOf('.')));
                if(favorites&&!e.starred)continue;
                if(term.isEmpty()||(e.title+" "+e.note).toLowerCase(Locale.ROOT).contains(term))matches.add(e);
            }catch(IOException missing){/* Partial or removed file. */}
        }
        Comparator<Item> recent=Comparator.comparingLong((Item e)->e.at).reversed();
        Comparator<Item> order="oldest".equals(sort)?recent.reversed():"duration".equals(sort)?
            Comparator.comparingLong((Item e)->e.ms).reversed().thenComparing(recent):recent;
        matches.sort(order.thenComparing(e->e.id));return matches;
    }
    void remove(Item e)throws IOException{
        if(!e.file.delete())throw new IOException("storage");
        path(e.id,".meta").delete();path(e.id,".source").delete();
    }
    static void copy(InputStream in,File target)throws IOException{
        try(FileOutputStream out=new FileOutputStream(target)){
            byte[] buffer=new byte[65536];long total=0;
            for(int n;(n=in.read(buffer))!=-1;){
                if(n==0||Thread.currentThread().isInterrupted())throw new InterruptedIOException();
                if(total+n>LIMIT)throw new IOException("large");
                if((total>>20)!=((total+n)>>20)||total==0)
                    if(target.getUsableSpace()<RESERVE+1048576)throw new IOException("storage");
                out.write(buffer,0,n);total+=n;
            }
            if(total<44)throw new IOException("invalid");
            out.getFD().sync();
        }
    }
    Item install(File tmp,String title,String mime,long stamp,long duration,boolean silent)throws IOException{
        String id=UUID.randomUUID().toString();
        Item e=new Item(id,path(id,".audio"));
        e.imported=true;e.silent=silent;e.mime=mime;e.ms=duration;e.at=stamp;e.source="import";
        if(e.extension().isEmpty()||duration<=0||!regular(tmp)||tmp.length()>LIMIT)throw new IOException("invalid");
        e.edit(title,"",false);
        save(e);
        try{replace(tmp,e.file);}catch(IOException failed){path(id,".meta").delete();throw failed;}
        return e;
    }
}
