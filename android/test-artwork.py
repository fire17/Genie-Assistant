"""Exercise the real ChatArtwork and ChatPlayback range logic with a virtual APK."""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parent
sources = {
    'AssetManager': '''package android.content.res;
public class AssetManager {
    public String path;
    public boolean missing;
    public AssetFileDescriptor openFd(String name) throws java.io.IOException {
        if (missing) throw new java.io.FileNotFoundException();
        path = name;
        return new AssetFileDescriptor();
    }
}''',
    'AssetFileDescriptor': '''package android.content.res;
public class AssetFileDescriptor {
    public static long start = (1L << 32) + 147, size = 10;
    public static int live;
    private boolean closed;
    public AssetFileDescriptor(){ live++; }
    public long getDeclaredLength(){ return size; }
    public long getStartOffset(){ return start; }
    public java.io.FileDescriptor getFileDescriptor(){ assert !closed; return new java.io.FileDescriptor(); }
    public void close() throws java.io.IOException { assert !closed; closed = true; live--; }
}''',
    'ErrnoException': 'package android.system; public class ErrnoException extends Exception {}',
    'Os': '''package android.system;
import static android.content.res.AssetFileDescriptor.*;
public class Os {
    public static int calls;
    public static boolean fail;
    public static int pread(java.io.FileDescriptor fd,byte[] b,int off,int n,long pos) throws ErrnoException {
        calls++;
        assert pos >= start && pos + n <= start + size;
        if (fail) throw new ErrnoException();
        n = Math.min(3,n); // Exercise short reads from the backing descriptor.
        for(int i=0;i<n;i++) b[off+i]=(byte)(200+pos-start+i);
        return n;
    }
}''',
    'WebResourceRequest': '''package android.webkit;
import java.util.*;
public class WebResourceRequest {
    public boolean main;
    public String url, method="GET";
    public Map<String,String> headers = new HashMap<>();
    public String getUrl(){return url;}
    public String getMethod(){return method;}
    public boolean isForMainFrame(){return main;}
    public Map<String,String> getRequestHeaders(){return headers;}
}''',
    'WebResourceResponse': '''package android.webkit;
public class WebResourceResponse {
    public final String mime;
    public final int status;
    public final java.util.Map<String,String> headers;
    public final java.io.InputStream body;
    public WebResourceResponse(String mime,String enc,int code,String reason,
                               java.util.Map<String,String> headers, java.io.InputStream data) {
        this.mime=mime; status=code; this.headers=headers; body=data;
    }
}''',
    # ChatPlayback.open is never used. Its provider stub cannot fetch anything.
    'JSONObject': '''package org.json;
public class JSONObject {
    public JSONObject(){throw new AssertionError();}
    public JSONObject(String s){throw new AssertionError();}
    public JSONObject put(String name,Object value){throw new AssertionError();}
    public String getString(String name){throw new AssertionError();}
    public long getLong(String name){throw new AssertionError();}
}''',
    'ArtworkTest': '''package io.akeyo.genie.qa;
import android.content.res.*;
import static android.content.res.AssetFileDescriptor.*;
import android.system.Os;
import android.webkit.*;
import java.io.*;
class WhatsApp { byte[] noteBytes(byte[] b){throw new AssertionError();} }
public class ArtworkTest {
    static final AssetManager assets = new AssetManager();
    static final String base = ChatArtwork.PREFIX;
    static WebResourceResponse get(String url,String method,String range,int status) {
        WebResourceRequest req = new WebResourceRequest();
        req.url=url; req.main="main".equals(method); req.method=req.main?"GET":method;
        if(range!=null)req.headers.put("rAnGe",range);
        int before=Os.calls;
        WebResourceResponse r=ChatArtwork.open(assets,req);
        assert r.status==status && before==Os.calls;
        assert "same-origin".equals(r.headers.get("Cross-Origin-Resource-Policy"));
        assert "nosniff".equals(r.headers.get("X-Content-Type-Options"));
        if(status>=400 || method.equals("HEAD")) assert live==0;
        if(status>=400) assert "0".equals(r.headers.get("Content-Length"));
        return r;
    }
    static void range(String value,int first,int last)throws IOException {
        WebResourceResponse r=get(base+"opal.mp4","GET",value,206);
        int length=last-first+1;
        assert ("bytes "+first+"-"+last+"/10").equals(r.headers.get("Content-Range"));
        assert String.valueOf(length).equals(r.headers.get("Content-Length"));
        try(InputStream in=r.body){
            assert live==1 && in.available()==length;
            byte[] b=new byte[20];
            int total=0,n;
            while((n=in.read(b,2,16))!=-1){
                for(int i=0;i<n;i++)assert (b[i+2]&255)==200+first+total++;
            }
            assert total==length && in.available()==0 && in.read()==-1 && in.read(b,0,0)==0;
        }
        assert live==0;
    }
    public static void main(String[] args)throws IOException {
        for(String name:new String[]{"home.webp","backdrop.webp","sun.png","opal1.jpg","opal2.jpg","opal3.jpg","poster.jpg","opal.mp4"}){
            WebResourceResponse r=get(base+name,"GET",null,200);
            assert r.mime.equals(name.endsWith("webp")?"image/webp":name.endsWith("jpg")?"image/jpeg":
                                 name.endsWith("png")?"image/png":"video/mp4");
            assert assets.path.equals("art/"+name) && "10".equals(r.headers.get("Content-Length"));
            assert r.body.read()==200 && r.body.skip(-3)==0 && r.body.skip(6)==6 && r.body.read()==207;
            assert r.body.skip(99)==2 && r.body.read()==-1;
            r.body.close(); r.body.close();
            assert live==0;
        }
        range("bytes=0-0",0,0); range("bytes=3-7",3,7); range("bytes=7-",7,9);
        range("bytes=-2",8,9); range("bytes=9-99",9,9);
        for(String range:new String[]{"bytes=10-","bytes=7-2","bytes=-0","bytes=0-1,5-6","other=0-1"})
            assert "bytes */10".equals(get(base+"opal.mp4","GET",range,416).headers.get("Content-Range"));
        WebResourceResponse head=get(base+"opal.mp4","HEAD","bytes=5-7",206);
        assert head.body.read()==-1 && "3".equals(head.headers.get("Content-Length"));
        assert get(base+"home.webp","HEAD",null,200).body.read()==-1;
        assets.path=null;
        for(String url:new String[]{base+"../home.webp",base+"%68ome.webp",base+"opal.mp4?x",
                base+"poster.jpg#fragment",base+"opal4.jpg","https://example.invalid/art/opal.mp4"})
            get(url,"GET",null,404);
        get(base+"home.webp","main",null,404); get(base+"home.webp","POST",null,404);
        assert assets.path==null;
        assets.missing=true; get(base+"home.webp","GET",null,404); assets.missing=false;
        size=-1; get(base+"opal.mp4","GET",null,404);
        size=Long.MAX_VALUE; get(base+"opal.mp4","GET",null,404);
        size=1L<<32; // Seek directly into an asset larger than the test heap.
        InputStream end=get(base+"opal.mp4","GET","bytes=-1",206).body;
        assert end.read()==199 && end.read()==-1;
        end.close();
        Os.fail=true;
        try {get(base+"poster.jpg","GET",null,200).body.read();throw new AssertionError();}
        catch(IOException expected){assert live==0;}
        System.out.println("Bundled artwork paths, ranges, HEAD, streaming and descriptor cleanup passed.");
    }
}'''
}
with tempfile.TemporaryDirectory() as temp:
    files = [root / 'app/ChatPlayback.java', root / 'app/ChatArtwork.java']
    for name, source in sources.items():
        path = Path(temp) / (name + '.java')
        path.write_text(source)
        files.append(path)
    subprocess.run(['javac', '-J-Xmx96m', '--release', '8', '-d', temp, *files], check=True, timeout=20)
    subprocess.run(['java', '-ea', '-Xmx24m', '-cp', temp, 'io.akeyo.genie.qa.ArtworkTest'], check=True, timeout=10)
