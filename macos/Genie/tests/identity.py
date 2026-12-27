"""Exercise the Android identity class in a disposable JVM, without any phone keys.

The doubles provide a temporary directory, stream and ephemeral key. Android
Keystore isolation and AtomicFile crash behavior still require hardware tests.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

sources = {
    'android/content/Context.java': '''
package android.content;
import java.io.File;
public class Context {
    public File getNoBackupFilesDir(){return new File(".");}
}
''',
    'android/util/AtomicFile.java': '''
package android.util;
import java.io.*;
import java.nio.file.Files;
public class AtomicFile {
    private final File file;
    public AtomicFile(File f){file=f;}
    public File getBaseFile(){return file;}
    public byte[] readFully()throws Exception{return Files.readAllBytes(file.toPath());}
    public FileOutputStream startWrite()throws Exception{return new FileOutputStream(file);}
    public void finishWrite(FileOutputStream out)throws Exception{out.close();}
    public void failWrite(FileOutputStream out)throws Exception{out.close();}
    public void delete()throws Exception{Files.delete(file.toPath());}
}
''',
    'TestIdentity.java': '''
package io.akeyo.genie.qa;
import android.content.Context;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import javax.crypto.*;

class MacPhotos {
    static SecretKey key;
    static SecretKey secret(boolean create)throws Exception{
        if(create && key==null)key=KeyGenerator.getInstance("AES").generateKey();
        if(key==null)throw new java.io.IOException();
        return key;
    }
}
class MacAccount {
    static boolean sharing;
    static boolean enabled(){return sharing;}
}
public class TestIdentity {
    interface Action {void run()throws Exception;}
    static void rejected(Action f){
        try{f.run();throw new AssertionError("unexpected approval");}
        catch(Exception expected){}
    }
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception {
        Context c=new Context();
        check(GenieIdentity.read(c)==null);
        for(String name:new String[]{"","untrimmed ","ab\\ncd","abc\\u202Edef","a".repeat(41)})
            rejected(()->GenieIdentity.create(c,name));
        GenieIdentity.create(c,"פרופיל בדיקה");
        String id=GenieIdentity.read(c).id;
        check(id.matches("[a-f0-9]{32}"));
        String other=id.startsWith("0")?"1".repeat(32):"0".repeat(32);
        rejected(()->GenieIdentity.create(c,"Second"));
        rejected(()->GenieIdentity.keep(c,other,"Overwrite"));
        rejected(()->GenieIdentity.forget(c,other));
        Path file=Path.of("genie-identity-v1");
        byte[] saved=Files.readAllBytes(file);
        String raw=new String(saved,StandardCharsets.UTF_8);
        check(!raw.contains(id)&&!raw.contains("פרופיל בדיקה"));
        SecretKey correct=MacPhotos.key;
        MacPhotos.key=null;
        rejected(()->GenieIdentity.create(c,"Lost key"));
        check(MacPhotos.key==null);
        MacPhotos.secret(true);
        rejected(()->GenieIdentity.read(c));
        rejected(()->GenieIdentity.create(c,"Wrong key"));
        check(Arrays.equals(saved,Files.readAllBytes(file)));
        MacPhotos.key=correct;
        byte[] damaged=saved.clone();
        damaged[damaged.length-1]^=1;
        Files.write(file,damaged);
        rejected(()->GenieIdentity.read(c));
        rejected(()->GenieIdentity.create(c,"Corrupt"));
        check(Arrays.equals(damaged,Files.readAllBytes(file)));
        Files.write(file,saved);
        check(GenieIdentity.read(c).name.equals("פרופיל בדיקה"));
        GenieIdentity.keep(c,id,"English");
        check(new String(GenieIdentity.read(c).data(),StandardCharsets.UTF_8).equals(id+"\\nEnglish"));
        MacAccount.sharing=true;
        rejected(()->GenieIdentity.forget(c,id));
        MacAccount.sharing=false;
        GenieIdentity.forget(c,id);
        check(GenieIdentity.read(c)==null);
        System.out.println("Phone identity persistence, matching ID, missing key, tampering and explicit removal passed");
    }
}
''',
}
root = Path(__file__).resolve().parents[3]
with TemporaryDirectory() as name:
    temp = Path(name)
    for file, text in sources.items():
        (temp / file).parent.mkdir(parents=True, exist_ok=True)
        (temp / file).write_text(text, encoding='utf-8')
    subprocess.run(['javac', '-encoding', 'UTF-8', '-d', temp, *sources,
                    root / 'android/app/GenieIdentity.java', root / 'android/app/MacWire.java'],
                   cwd=temp, timeout=40, check=True)
    subprocess.run(['java', '-cp', temp, 'io.akeyo.genie.qa.TestIdentity'],
                   cwd=temp, timeout=15, check=True)
