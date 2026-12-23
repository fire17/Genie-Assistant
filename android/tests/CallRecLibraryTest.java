package io.akeyo.genie.qa;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Stream;

public final class CallRecLibraryTest {
    private static void expect(boolean ok){if(!ok)throw new AssertionError();}
    private static File file(CallRecLibrary lib)throws Exception{
        File out=File.createTempFile("fixture-",".tmp",lib.folder());
        CallRecLibrary.copy(new ByteArrayInputStream(new byte[32044]),out);
        return out;
    }
    public static void main(String[] args)throws Exception{
        Path root=Files.createTempDirectory("private-library");
        try{
            CallRecLibrary lib=new CallRecLibrary(root.toFile());
            Path dir=Files.createDirectory(root.resolve("callrec"));
            Path copy=Files.write(dir.resolve("import-123.tmp"),new byte[16]);
            Path edit=Files.write(dir.resolve("edit-106.tmp"),new byte[16]);
            Path unrelated=Files.write(dir.resolve("import-music.tmp"),new byte[16]);
            File active=File.createTempFile("import-",".tmp",lib.folder());
            expect(!Files.exists(copy)&&!Files.exists(edit)&&Files.exists(unrelated));
            String id=UUID.randomUUID().toString();
            File wav=new File(lib.folder(),id+".wav");
            Files.move(file(lib).toPath(),wav.toPath());
            Files.write(new File(lib.folder(),id+".source").toPath(),"whatsapp".getBytes("UTF-8"));
            File pending=new File(lib.folder(),UUID.randomUUID()+".wav.part");
            Files.write(pending.toPath(),new byte[32044]);
            expect(lib.search("",false,"newest").size()==1);
            CallRecLibrary.Item e=lib.get(id);
            expect(e.ms==1000&&e.source.equals("whatsapp")&&!e.imported);
            lib.save(e);expect(lib.get(id).recordingKey.isEmpty());
            String key=String.join("",Collections.nCopies(32,"ab"));e.recordingKey=key;lib.save(e);e=lib.get(id);
            e.edit("קול", "A private note <script>",true);lib.save(e);
            CallRecLibrary.Item imported=lib.install(file(lib),"Recording","audio/mp4",123456,2200,true);
            CallRecLibrary again=new CallRecLibrary(root.toFile());
            expect(again.folder().equals(lib.folder())&&active.exists());
            expect(again.get(id).recordingKey.equals(key));
            expect(again.get(imported.id).recordingKey.isEmpty());
            expect(again.get(imported.id).silent&&again.get(imported.id).imported);
            expect(again.get(imported.id).extension().equals("m4a"));
            expect(again.search("PRIVATE",true,"newest").get(0).title.equals("קול"));
            expect(again.search("קול",false,"newest").size()==1);
            expect(again.search("",false,"newest").get(0).id.equals(id));
            expect(again.search("",false,"duration").get(0).id.equals(imported.id));
            expect(again.search("",false,"oldest").get(0).id.equals(imported.id));
            try{e.edit(String.join("",Collections.nCopies(101,"a")),"",false);throw new AssertionError();}
            catch(IOException ok){}
            try{again.get("../outside");throw new AssertionError();}catch(IOException ok){}
            try{again.install(file(lib),"Bad","text/html",1,20,false);throw new AssertionError();}catch(IOException ok){}
            expect(again.search("",false,"newest").size()==2);
            again.remove(e);again.remove(imported);
            expect(again.search("",false,"newest").isEmpty()&&pending.isFile());
            expect(!new File(lib.folder(),id+".source").exists()&&!new File(lib.folder(),id+".meta").exists());
            System.out.println("CallRec private library, metadata, sorting, filters, interrupted imports and deletion passed");
        }finally{
            try(Stream<Path> paths=Files.walk(root)){
                for(Path path:paths.sorted(Comparator.reverseOrder()).toArray(Path[]::new))Files.deleteIfExists(path);
            }
        }
    }
}
