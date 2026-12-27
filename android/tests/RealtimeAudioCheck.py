"""Compile the real Android event handler with fake I/O. No service or microphone."""
from pathlib import Path
import os
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SHIMS = {
    "android.content.Context": "public class Context {public java.io.File getNoBackupFilesDir(){throw new AssertionError();}}",
    "android.database.Cursor": """public interface Cursor extends AutoCloseable {
        boolean moveToFirst();String getString(int i);void close();
    }""",
    "android.database.sqlite.SQLiteDatabase": """public abstract class SQLiteDatabase implements AutoCloseable {
        public static final int OPEN_READONLY=1;
        public static SQLiteDatabase openDatabase(String p,Object f,int o){throw new AssertionError();}
        public abstract android.database.Cursor rawQuery(String q,String[] a);
        public abstract void close();
    }""",
    "android.os.Process": """public class Process {
        public static int THREAD_PRIORITY_AUDIO;
        public static void setThreadPriority(int x){throw new AssertionError();}
    }""",
    "android.util.Base64": """public class Base64 {
        public static int DEFAULT,NO_WRAP;
        public static byte[] decode(String text,int flags){return java.util.Base64.getDecoder().decode(text);}
        public static String encodeToString(byte[] a,int o,int n,int f){throw new AssertionError();}
    }""",
    "okhttp3.Response": "public class Response {public int code(){return 200;}}",
    "okhttp3.Request": """public class Request {
        final String url;
        public Request(String url){this.url=url;}
        public String url(){return url;}
        public static class Builder {
        private String endpoint;private int headers;
        public Builder url(String url){endpoint=url;return this;}
        public Builder header(String key,String value){
            if(++headers!=1||!key.equals("Authorization")||!value.equals("Bearer synthetic-session-for-voice"))throw new AssertionError();
            return this;
        }
        public Request build(){if(headers!=1)throw new AssertionError();return new Request(endpoint);}
    }}""",
    "okhttp3.WebSocket": """public class WebSocket {
        public int sent,cancelled; public java.util.List<String> data=new java.util.ArrayList<>();
        public boolean send(String s){sent++;data.add(s);return true;}
        public long queueSize(){return 0;}
        public void cancel(){cancelled++;}
    }""",
    "okhttp3.WebSocketListener": """public class WebSocketListener {
        public void onOpen(WebSocket ws,Response r){}
        public void onMessage(WebSocket ws,String raw){}
        public void onClosing(WebSocket ws,int code,String reason){}
        public void onFailure(WebSocket ws,Throwable err,Response r){}
    }""",
    "okhttp3.OkHttpClient": """public class OkHttpClient {
        public static class Builder {
            public Builder followRedirects(boolean f){return this;}
            public Builder followSslRedirects(boolean f){return this;}
            public Builder pingInterval(int n,java.util.concurrent.TimeUnit unit){return this;}
            public OkHttpClient build(){return new OkHttpClient();}
        }
        public WebSocket newWebSocket(Request r,WebSocketListener w){return new WebSocket();}
    }"""
}

if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        files = [ROOT / "app" / (name + ".java") for name in ("Realtime","VoiceTurns","EchoFilter","OpeningAudio","LineContinuity","AssistantLine","CodexLineSession")]
        for name, source in SHIMS.items():
            package, cls = name.rsplit(".",1)
            path = Path(tmp) / (cls + ".java")
            path.write_text("package " + package + ";\n" + source)
            files.append(path)
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar, "-d", tmp,
                        *files, ROOT / "tests/RealtimeAudioTest.java"], check=True)
        subprocess.run(["java", "-cp", os.pathsep.join([tmp, jar]), "io.akeyo.genie.qa.RealtimeAudioTest",tmp],
                       check=True, timeout=20)
