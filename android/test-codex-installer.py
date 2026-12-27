"""Exercise runtime setup with a synthetic package manager, signer and HTTPS connection."""
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile

app = Path(__file__).resolve().parent / 'app'
source = (app / 'CodexInstaller.java').read_text()
assert 'createLink(' not in source and 'createSymbolicLink(' not in source
assert 'CodexInstaller.resolve(name)' in (app / 'UpdateProvider.java').read_text()
stubs = {
    'android.os.Build': 'public class Build {public static String[] SUPPORTED_ABIS={"arm64-v8a"};}',
    'android.net.Uri': 'public class Uri {public static String parse(String value){return value;}}',
    'android.provider.Settings': 'public class Settings {public static String ACTION_MANAGE_UNKNOWN_APP_SOURCES="settings";}',
    'android.content.Intent': '''
public class Intent {
    public static final int FLAG_GRANT_READ_URI_PERMISSION=1;
    public static String ACTION_INSTALL_PACKAGE="install";
    public String action,url;
    public Intent(String action,String url){this.action=action;this.url=url;}
    public Intent addFlags(int flags){assert flags==1;return this;}
}''',
    'android.content.pm.ApplicationInfo': '''
public class ApplicationInfo {
    public static final int FLAG_HAS_CODE=4;
    public String nativeLibraryDir;
    public int flags;
    public boolean enabled=true;
}''',
    'android.content.pm.Signature': '''
public class Signature {
    public byte b=1;
    public byte[] toByteArray(){return new byte[]{b};}
}''',
    'android.content.pm.PackageInfo': '''
public class PackageInfo {
    public String packageName="io.akeyo.genie.codex",sharedUserId;
    public ApplicationInfo applicationInfo=new ApplicationInfo();
    public Object[] activities,receivers,providers,services,instrumentation,permissions,requestedPermissions;
    public PackageInfo signingInfo=this;
    public Signature[] keys={new Signature()};
    public Signature[] getApkContentsSigners(){return keys;}
    public long version=123002;
    public long getLongVersionCode(){return version;}
}''',
    'android.content.pm.PackageManager': '''
public class PackageManager {
    public static final int GET_SIGNING_CERTIFICATES=1,GET_PERMISSIONS=2,GET_ACTIVITIES=4,GET_RECEIVERS=8,
        GET_PROVIDERS=16,GET_SERVICES=32,GET_INSTRUMENTATION=64,MATCH_DISABLED_COMPONENTS=128,SIGNATURE_MATCH=0;
    public static class NameNotFoundException extends Exception {}
    public boolean approved;
    public PackageInfo archive=new PackageInfo(),installed,host=new PackageInfo();
    public boolean canRequestPackageInstalls(){return approved;}
    public PackageInfo getPackageInfo(String pkg,int flags)throws NameNotFoundException{
        if(pkg.equals("io.akeyo.genie.qa"))return host;
        if(installed==null)throw new NameNotFoundException();
        return installed;
    }
    public PackageInfo getPackageArchiveInfo(String name,int flags){assert flags==255;return archive;}
    public int checkSignatures(String a,String b){return 0;}
}''',
    'android.content.Context': '''
public abstract class Context {
    public abstract android.content.pm.PackageManager getPackageManager();
    public abstract String getPackageName();
}''',
    'android.app.Activity': '''
public class Activity extends android.content.Context {
    public android.content.Intent opened;
    public android.content.pm.PackageManager pm=new android.content.pm.PackageManager();
    public android.content.pm.PackageManager getPackageManager(){return pm;}
    public String getPackageName(){return "io.akeyo.genie.qa";}
    public boolean isFinishing(){return false;}
    public boolean isDestroyed(){return false;}
    public void startActivity(android.content.Intent intent){opened=intent;}
}''',
}
test = r'''
package io.akeyo.genie.qa;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.zip.*;
import javax.net.ssl.HttpsURLConnection;
import android.content.pm.*;
import android.app.Activity;

class UpdateProvider {
    static File runtimeDirectory(Activity app){return new File("temp");}
    static String uri(String file){assert file.matches("Codex-[0-9a-f]{32}[.]apk");return file;}
}
class InstallerTest {
    static byte[] apk;
    static long size;
    static int downloads;
    static String redirect;
    static class Connection extends HttpsURLConnection {
        Connection(URL u){super(u);}
        public void connect(){}
        public void disconnect(){}
        public boolean usingProxy(){return false;}
        public String getCipherSuite(){return null;}
        public java.security.cert.Certificate[] getLocalCertificates(){return null;}
        public java.security.cert.Certificate[] getServerCertificates(){return null;}
        public int getResponseCode(){assert !getInstanceFollowRedirects();return redirect==null?200:302;}
        public String getHeaderField(String key){return redirect;}
        public long getContentLengthLong(){return size;}
        public InputStream getInputStream(){
            if(!url.getPath().endsWith(".txt"))downloads++;
            return new ByteArrayInputStream(url.getPath().endsWith(".txt")?"0.123.2\n".getBytes():apk);
        }
    }
    static void asset(String name)throws Exception{
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        try(ZipOutputStream out=new ZipOutputStream(bytes)){
            out.putNextEntry(new ZipEntry(name));out.write(1);
        }
        apk=bytes.toByteArray();size=apk.length;
    }
    interface Action {void call()throws Exception;}
    static void reject(Action test)throws Exception{
        try{test.call();throw new AssertionError("expected rejection");}catch(IOException expected){}
    }
    static void inaccessible(String name){
        try{CodexInstaller.resolve(name);throw new AssertionError("stale URI");}
        catch(IllegalArgumentException expected){}
    }
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(s->new URLStreamHandler(){
            protected URLConnection openConnection(URL u){
                assert u.toString().startsWith(CodexPackage.RELEASE);
                return new Connection(u);
            }
        });
        Activity a=new Activity();
        CodexInstaller installer=new CodexInstaller(a);
        List<Integer> progress=new ArrayList<>();
        Action prepare=()->installer.prepare(progress::add);
        asset("lib/arm64-v8a/libcodex_app_server.so");
        prepare.call();
        assert progress.get(0)==0&&progress.get(progress.size()-1)==100;
        assert !installer.launch()&&a.opened.action.equals("settings");
        a.pm.approved=true;
        assert installer.launch()&&a.opened.action.equals("install");
        String first=a.opened.url;
        File verified=CodexInstaller.resolve(first);
        assert verified.getName().equals("verified-123002.apk");
        inaccessible(verified.getName());inaccessible("../"+first);
        assert UpdateProvider.runtimeDirectory(a).list().length==1;
        installer.clean();
        inaccessible(first);
        assert verified.isFile();
        assert downloads==1&&UpdateProvider.runtimeDirectory(a).list().length==1;
        CodexInstaller retry=new CodexInstaller(a);
        retry.prepare(n->{});
        assert retry.launch()&&!first.equals(a.opened.url)&&downloads==1;
        String stale=a.opened.url;
        // A new app process, even if the previous grant was never cleaned up.
        prepare.call();
        assert !new File(UpdateProvider.runtimeDirectory(a),stale).exists();
        assert installer.launch()&&!a.opened.url.equals(stale)&&downloads==1;
        inaccessible(stale);
        retry.cancel();
        assert CodexInstaller.resolve(a.opened.url).equals(verified);
        a.pm.installed=new PackageInfo(); // Another installer won this race.
        CodexInstaller.pruneInstalled(a,CodexPackage.installed(a));
        reject(installer::launch);
        installer.clean();reject(installer::launch);reject(prepare);
        a.pm.installed.version++;reject(prepare);
        a.pm.installed=null;
        redirect="https://invalid.example/file";reject(prepare);redirect=null;
        size=200000000;reject(prepare);
        size=apk.length+1;reject(prepare);
        size=-1;progress.clear();prepare.call();assert progress.get(0)==-1;
        installer.clean();
        File cached=new File(UpdateProvider.runtimeDirectory(a),"verified-123002.apk");
        assert cached.isFile();
        try(FileOutputStream out=new FileOutputStream(cached)){out.write(1);}
        int before=downloads;
        prepare.call();
        assert downloads==before+1; // corrupt cache cannot be granted
        installer.clean();
        CodexInstaller.pruneInstalled(a,123002);
        reject(()->installer.prepare(value->installer.clean()));
        reject(installer::launch);
        a.pm.archive.keys[0].b=2;reject(prepare);
        a.pm.archive=new PackageInfo();a.pm.archive.packageName="other";reject(prepare);
        a.pm.archive=new PackageInfo();a.pm.archive.version--;reject(prepare);
        a.pm.archive=new PackageInfo();a.pm.archive.applicationInfo.flags=4;reject(prepare);
        a.pm.archive=new PackageInfo();a.pm.archive.services=new Object[1];reject(prepare);
        a.pm.archive=new PackageInfo();a.pm.archive.requestedPermissions=new Object[1];reject(prepare);
        a.pm.archive=new PackageInfo();asset("classes.dex");reject(prepare);
        installer.cancel();reject(prepare);reject(installer::launch);
        assert UpdateProvider.runtimeDirectory(a).list().length==0;
        System.out.println("Codex installer checks passed");
    }
}
'''

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    for qualified, source in stubs.items():
        package, name = qualified.rsplit('.', 1)
        (root / (name + '.java')).write_text(f'package {package};\n{source}')
    signer = hashlib.sha256(bytes([1])).hexdigest()
    feed = re.sub(r'(?<=SIGNER=")[a-f0-9]{64}', signer, (app / 'UpdateFeed.java').read_text())
    (root / 'UpdateFeed.java').write_text(feed)
    (root / 'InstallerTest.java').write_text(test)
    subprocess.run(['javac', '--release', '8', '-d', root, app / 'CodexPackage.java', app / 'CodexInstaller.java',
                    *root.glob('*.java')], check=True)
    subprocess.run(['java', '-ea', '-cp', root, 'io.akeyo.genie.qa.InstallerTest'], cwd=root, check=True, timeout=15)
