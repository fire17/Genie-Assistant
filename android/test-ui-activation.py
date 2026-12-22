"""Exercise production UI activation across real JVM restarts. No Android SDK or network."""
import gzip
import hashlib
from pathlib import Path
import random
import ssl
import struct
import subprocess
import tempfile

APP = Path(__file__).resolve().parent / 'app'
# Only the Android storage and identity APIs used by UiUpdates, plus a local transfer.
STUBS = {
    'android.content.Context': '''
import android.content.pm.PackageManager;
import java.io.*;
public class Context {
    public static final int MODE_PRIVATE=0;
    public final PackageManager pm=new PackageManager();
    public PackageManager getPackageManager(){return pm;}
    public String getPackageName(){return "test";}
    public Context getAssets(){return this;}
    public InputStream open(String name)throws IOException{return new FileInputStream(name);}
    public File getNoBackupFilesDir(){return new File(".");}
    final SharedPreferences state=new SharedPreferences();
    public SharedPreferences getSharedPreferences(String name,int mode){return state;}
}''',
    'android.content.SharedPreferences': '''
import java.io.*;
import java.util.Properties;
public class SharedPreferences {
    final Properties data=new Properties();
    SharedPreferences(){
        if(new File("prefs").exists())try(InputStream in=new FileInputStream("prefs")){data.load(in);}
        catch(IOException e){throw new AssertionError(e);}
    }
    public int getInt(String key,int fallback){return Integer.parseInt(data.getProperty(key,""+fallback));}
    public SharedPreferences edit(){return this;}
    public SharedPreferences putInt(String key,int value){data.setProperty(key,""+value);return this;}
    public SharedPreferences remove(String key){data.remove(key);return this;}
    public boolean commit(){
        try(OutputStream out=new FileOutputStream("prefs")){data.store(out,null);return true;}
        catch(IOException e){throw new AssertionError(e);}
    }
    public void apply(){commit();}
}''',
    'android.content.pm.PackageManager': '''
public class PackageManager {
    public static final int GET_SIGNING_CERTIFICATES=1;
    public static class NameNotFoundException extends Exception {}
    public final PackageInfo pkg=new PackageInfo();
    public PackageInfo getPackageInfo(String name,int flags)throws NameNotFoundException{return pkg;}
}''',
    'android.content.pm.PackageInfo': '''
public class PackageInfo {
    public long version=10;
    public long getLongVersionCode(){return version;}
    public final PackageInfo signingInfo=this;
    public Signature[] getApkContentsSigners(){return new Signature[]{new Signature()};}
}''',
    'android.content.pm.Signature': '''
public class Signature {
    public byte[] toByteArray()throws Exception{return java.nio.file.Files.readAllBytes(java.nio.file.Path.of("cert.der"));}
}''',
    'io.akeyo.genie.qa.UpdateFeed': '''
import java.nio.file.*;
import java.security.*;
import java.util.HexFormat;
import java.util.function.BooleanSupplier;
import java.io.*;
final class AppUpdates {
    static boolean automatic=true;
    static boolean enabled(android.content.Context c){return automatic;}
}
final class UpdateFeed {
    static final String PACKAGE="test", SIGNER="PIN";
    static final long TRANSFER_NANOS=180_000_000_000L;
    static long read;
    static int requests;
    final int version;
    UpdateFeed(int v){version=v;}
    static MessageDigest digest(){
        try{return MessageDigest.getInstance("SHA-256");}catch(Exception e){throw new AssertionError(e);}
    }
    static String hex(byte[] b){return HexFormat.of().formatHex(b);}
    interface Reader<T,E extends Exception> { T read(InputStream in)throws E; }
    static <T,E extends Exception> T fetch(String name,int limit,BooleanSupplier active,Reader<T,E> reader)throws IOException,E{
        assert active.getAsBoolean()&&limit==UiBundle.MAX_WIRE;
        requests++;
        try(FileInputStream in=new FileInputStream(name)){
            assert !Files.exists(Path.of("ui.gz.part"));
            try{return reader.read(in);}
            finally{read=in.getChannel().position();}
        }
    }
}''',
}

TEST = '''
package io.akeyo.genie.qa;
import android.content.Context;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
class Activation {
    static final Context app=new Context();
    static boolean stage(int v)throws IOException{return UiUpdates.stage(app,new UpdateFeed(v),app.pm.pkg.version,()->true);}
    static void expect(UiUpdates.Page p,int version)throws IOException{
        assert p.version==version;
        try(InputStream in=p.body){
            assert new String(in.readAllBytes(),StandardCharsets.UTF_8).equals("page-"+version);
        }
    }
    public static void main(String[] args)throws Exception{
        switch(args[0]){
        case "stage":
            expect(UiUpdates.open(app),0);
            assert !UiUpdates.stage(app,new UpdateFeed(11),10,()->false);
            AppUpdates.automatic=false;
            assert !stage(11)&&UiUpdates.version(app)==0;
            AppUpdates.automatic=true;
            try{stage(100);throw new AssertionError("Missing UI offered an APK");}
            catch(IOException expected){}
            assert stage(11);
            UiUpdates.Page first=UiUpdates.open(app);
            try(UiUpdates.Pending discarded=new UiUpdates.Pending()){
                assert UiUpdates.stage(app,new UpdateFeed(12),10,()->true,discarded);
                expect(UiUpdates.open(app),11);
            }
            assert !Files.exists(Path.of("chat.part"));
            expect(UiUpdates.open(app),11);
            File hidden=new File("hidden.ui");
            try(UiUpdates.Pending delayed=new UiUpdates.Pending()){
                delayed.cache(hidden);
                assert UiUpdates.stage(app,new UpdateFeed(12),10,()->true,delayed);
                assert delayed.park();
            }
            assert hidden.isFile();
            int before=UpdateFeed.requests;
            expect(UiUpdates.open(app),11);
            try(UiUpdates.Pending approved=new UiUpdates.Pending()){
                approved.cache(hidden);
                assert UiUpdates.stage(app,new UpdateFeed(12),10,()->true,approved);
                assert UpdateFeed.requests==before;
                assert !approved.activate(app,13);
                assert approved.activate(app,12);
            }
            expect(first,11); // Existing stream survives the replacement.
            UiUpdates.finished(app,11,false);
            expect(UiUpdates.open(app),12);
            UiUpdates.finished(app,12,true);
            break;
        case "restart":
            expect(UiUpdates.open(app),12);
            Files.writeString(Path.of("ui.gz.part"),"stale");
            assert !stage(13); // Wrong host must preserve the healthy page.
            long bytes=Files.size(Path.of("Genie-13.ui"));
            assert UpdateFeed.requests==1&&UpdateFeed.read==336&&bytes>840000;
            System.out.println("Incompatible UI read "+UpdateFeed.read+" of "+bytes+" bytes");
            expect(UiUpdates.open(app),12);
            Path next=Path.of("Genie-14.ui");
            byte[] valid=Files.readAllBytes(next);
            Files.write(next,java.util.Arrays.copyOf(valid,valid.length-1));
            try{stage(14);throw new AssertionError("Truncated UI offered an APK");}
            catch(IOException expected){}
            assert !Files.exists(Path.of("chat.part"));
            expect(UiUpdates.open(app),12);
            Files.write(next,valid);
            assert stage(14);
            assert UpdateFeed.requests==3&&UpdateFeed.read==valid.length;
            expect(UiUpdates.open(app),14);
            break; // Exit without acknowledging readiness.
        case "recover":
            expect(UiUpdates.open(app),0);
            assert !stage(14);
            assert stage(15);
            expect(UiUpdates.open(app),15);
            UiUpdates.finished(app,15,false);
            expect(UiUpdates.open(app),0);
            assert !stage(15);
            assert stage(16);
            expect(UiUpdates.open(app),16);
            UiUpdates.finished(app,16,true);
            Files.writeString(Path.of("chat.ui"),"corrupt",StandardOpenOption.APPEND);
            break;
        case "corrupt":
            expect(UiUpdates.open(app),0);
            assert !stage(16);
            assert stage(17);
            app.pm.pkg.version=11;
            expect(UiUpdates.open(app),0);
            assert !Files.exists(Path.of("chat.ui"));
            break;
        default: throw new AssertionError();
        }
        assert !Files.exists(Path.of("ui.gz.part"))&&!Files.exists(Path.of("chat.part"));
    }
}
'''


def test_activation(root):
    key, pem = root/'key.pem', root/'cert.pem'
    subprocess.run(['openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-x509', '-days', '1',
                    '-subj', '/CN=Test', '-keyout', key, '-out', pem], check=True, capture_output=True)
    cert = ssl.PEM_cert_to_DER_cert(pem.read_text())
    (root/'cert.der').write_bytes(cert)
    host = hashlib.sha256(b'test-host').digest()
    (root/'ui-host.txt').write_text(host.hex())
    (root/'index.html').write_bytes(b'page-0')
    for v in range(11, 18):
        page = random.Random(45).randbytes(840000) if v == 13 else f'page-{v}'.encode()
        header = struct.pack('>8sI32s32s', b'GENIEUI1', v, bytes(32) if v == 13 else host, hashlib.sha256(page).digest())
        sig = subprocess.check_output(['openssl', 'dgst', '-sha256', '-sign', key], input=header)
        (root/f'Genie-{v}.ui').write_bytes(header+struct.pack('>I', len(sig))+sig+gzip.compress(page))
    for name, source in STUBS.items():
        package, cls = name.rsplit('.', 1)
        (root/f'{cls}.java').write_text(f'package {package};\n'+source.replace('PIN', hashlib.sha256(cert).hexdigest()))
    (root/'Activation.java').write_text(TEST)
    subprocess.run(['javac', '-d', root, APP/'UiUpdates.java', APP/'UiBundle.java', *root.glob('*.java')], check=True)
    for phase in ['stage', 'restart', 'recover', 'corrupt']:
        subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.Activation', phase], cwd=root, check=True)
    print('UI activation, process restarts, failed trials, corrupt cache and native upgrade passed')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as directory:
        test_activation(Path(directory))
