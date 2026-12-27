"""Exercise the actual phone ID, QR wire and one-use handoff with ephemeral files and keys."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

android=Path(__file__).resolve().parents[1]
stubs={
  'Context.java':'''package android.content;
public class Context {
    public java.io.File getNoBackupFilesDir(){return new java.io.File(".");}
}''',
  'SystemClock.java':'''package android.os;
public class SystemClock {public static long elapsedRealtime(){return 10;}}''',
  'AtomicFile.java':'''package android.util;
import java.io.*;
import java.nio.file.Files;
public class AtomicFile {
    private final File f;
    public AtomicFile(File f){this.f=f;}
    public File getBaseFile(){return f;}
    public byte[] readFully()throws Exception{return Files.readAllBytes(f.toPath());}
    public FileOutputStream startWrite()throws Exception{return new FileOutputStream(f);}
    public void finishWrite(FileOutputStream stream)throws Exception{stream.close();}
    public void failWrite(FileOutputStream stream)throws Exception{stream.close();}
    public void delete(){f.delete();}
}'''
}
with TemporaryDirectory() as out:
    for name,text in stubs.items():
        (Path(out)/name).write_text(text)
    subprocess.run(['javac','--release','8','-encoding','UTF-8','-d',out,*stubs,
                    android/'app/GenieIdentity.java',android/'app/MacWire.java',
                    android/'app/MacPersonal.java',android/'tests/MacPersonalTest.java'],cwd=out,check=True)
    subprocess.run(['java','-cp',out,'io.akeyo.genie.qa.MacPersonalTest'],cwd=out,check=True)
