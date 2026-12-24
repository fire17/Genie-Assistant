"""Offline JVM checks for VideoStream. No live URLs, accounts, or media.
Use ANDROID_HOME for the API 35 compilation and GENIE_VIDEO_DEPS for a local
directory of the project's pinned okhttp/okio jars (default build/lib).
"""
import os
from pathlib import Path
import subprocess
import tempfile

android = Path(__file__).resolve().parents[1]
stubs = {
    "io.akeyo.genie.qa.WhatsApp": """
final class WhatsApp { byte[] noteBytes(byte[] ignored){ throw new AssertionError(); } }""",
    "android.content.Context": """
public class Context { public java.io.File getNoBackupFilesDir(){throw new AssertionError();} }""",
    "android.net.Uri": """
public class Uri {
 private final String url;
 public Uri(String url){this.url=url;}
 public String toString(){return url;}
}""",
    "android.webkit.WebResourceRequest": """
public class WebResourceRequest {
 public String method="GET";
 public boolean main;
 public final java.util.Map<String,String> headers=new java.util.HashMap<>();
 private final android.net.Uri url;
 public WebResourceRequest(String url){this.url=new android.net.Uri(url);}
 public String getMethod(){return method;}
 public android.net.Uri getUrl(){return url;}
 public boolean isForMainFrame(){return main;}
 public java.util.Map<String,String> getRequestHeaders(){return headers;}
}""",
    "android.webkit.WebResourceResponse": """
public class WebResourceResponse {
 public final int status;
 public final String mime;
 public final java.util.Map<String,String> headers;
 public final java.io.InputStream data;
 public WebResourceResponse(String m,String encoding,int code,String description,
   java.util.Map<String,String> h,java.io.InputStream in){
  mime=m;status=code;headers=h;data=in;
 }
}""",
    "org.json.JSONObject": """
public class JSONObject {
 private final java.util.Map<String,Object> values=new java.util.HashMap<>();
 public JSONObject(){}
 public JSONObject(String raw){throw new AssertionError();}
 public JSONObject put(String key,Object value){values.put(key,value);return this;}
 public String getString(String key){return (String)values.get(key);}
 public long getLong(String key){return (long)values.get(key);}
 public String optString(String key,String fallback){return (String)values.getOrDefault(key,fallback);}
 public double optDouble(String key,double fallback){return ((Number)values.getOrDefault(key,fallback)).doubleValue();}
 public JSONObject optJSONObject(String key){return (JSONObject)values.get(key);}
}"""
}

def check(temp):
    lib = Path(os.getenv("GENIE_VIDEO_DEPS", android.parent / "build/lib"))
    cp = []
    for name, version in (("okhttp", "3.14.9"), ("okio", "1.17.2")):
        file = lib / (name + ".jar")
        if not file.exists():
            file = lib / (name + "-" + version + ".jar")
        cp.append(str(file))
    sources = [android / "app/ChatPlayback.java", android / "app/VideoStream.java"]
    for entry, content in stubs.items():
        package, name = entry.rsplit(".", 1)
        path = temp / (name + ".java")
        path.write_text("package " + package + ";\n" + content)
        sources.append(path)
    compiler = ["javac", "--release", "8", "-encoding", "UTF-8"]
    if os.getenv("ANDROID_HOME"):
        sdk = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"
        subprocess.run([*compiler, "-cp", os.pathsep.join([*cp, str(sdk)]), "-d",
                        temp / "sdk", *sources[:3]], check=True)
    subprocess.run([*compiler, "-cp", os.pathsep.join(cp), "-d", temp, *sources,
                    android / "tests/VideoStreamTest.java"], check=True)
    subprocess.run(["java", "-ea", "-cp", os.pathsep.join([str(temp), *cp]),
                    "io.akeyo.genie.qa.VideoStreamTest", temp], check=True, timeout=20)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        check(Path(folder))
