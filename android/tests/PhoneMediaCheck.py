"""Exercise private staging and offline dictation. No phone, mic or provider account."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

# Compile production sources against the real SDK. Shadow just the services
# used in the JVM lifecycle check, with no cloud recognizer or live microphone.
FAKES = {
    "android.graphics.Bitmap": """public class Bitmap {
      public enum CompressFormat {JPEG}
      public static int live;
      public Bitmap(){if(++live>1)throw new AssertionError("Unreleased bitmap");}
      public boolean compress(CompressFormat fmt,int quality,java.io.OutputStream out){
        try{out.write(42);return true;}catch(java.io.IOException e){return false;}
      }
      public void recycle(){live--;}
    }""",
    "android.graphics.ImageDecoder": """public class ImageDecoder {
      public static boolean animated;
      public static class Source {}
      public static class ImageInfo {
        public String getMimeType(){return "image/png";}
        public boolean isAnimated(){return animated;}
      }
      public interface OnHeaderDecodedListener {
        void onHeaderDecoded(ImageDecoder d,ImageInfo info,Source s);
      }
      public static Source createSource(java.io.File file){return new Source();}
      public static Bitmap decodeBitmap(Source s,OnHeaderDecodedListener cb){
        cb.onHeaderDecoded(new ImageDecoder(),new ImageInfo(),s);return new Bitmap();
      }
      public void setTargetSize(int w,int h){if(w!=1||h!=1)throw new AssertionError();}
      public void setAllocator(int n){}
    }""",
    "android.media.MediaMetadataRetriever": """public class MediaMetadataRetriever {
      public static int failAt=-1, released;
      public static final java.util.List<Long> times=new java.util.ArrayList<>();
      public void setDataSource(java.io.FileDescriptor fd){times.clear();}
      public String extractMetadata(int k){return "8000";}
      public android.graphics.Bitmap getScaledFrameAtTime(long t,int mode,int w,int h){
        if(w>1280||h>1280)throw new AssertionError("Oversized frame");
        times.add(t);
        return times.size()==failAt?null:new android.graphics.Bitmap();
      }
      public void release(){released++;}
    }""",
    "android.content.Context": "public class Context {}",
    "android.app.Activity": """public class Activity extends android.content.Context {
      public int code, grant = -1;
      public int checkSelfPermission(String p){return grant;}
      public void requestPermissions(String[] p,int n){code=n;}
    }""",
    "android.content.Intent": """public class Intent {
      public String language;
      public boolean offline;
      public Intent(String action){}
      public Intent putExtra(String key,String value){
        if(android.speech.RecognizerIntent.EXTRA_LANGUAGE.equals(key))language=value;
        return this;
      }
      public Intent putExtra(String key,boolean b){
        if(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE.equals(key))offline=b;
        return this;
      }
      public Intent putExtra(String key,int n){return this;}
    }""",
    "android.os.Build": "public class Build {public static class VERSION {public static int SDK_INT=30;}}",
    "android.os.Looper": "public class Looper { public static Looper getMainLooper(){return new Looper();} }",
    "android.os.Handler": """public class Handler {
      public static Runnable timeout;
      public Handler(Looper l){}
      public boolean postDelayed(Runnable task,long d){timeout=task;return true;}
      public void removeCallbacks(Runnable task){if(task==timeout)timeout=null;}
    }""",
    "android.os.Bundle": """public class Bundle {
      private final String text;
      public Bundle(String s){text=s;}
      public java.util.ArrayList<String> getStringArrayList(String k){
        return new java.util.ArrayList<>(java.util.Collections.singletonList(text));
      }
    }""",
    "android.speech.SpeechRecognizer": """public class SpeechRecognizer {
      public static SpeechRecognizer last;
      public static boolean available;
      public boolean stopped,cancelled,destroyed;
      public RecognitionListener callback;
      public android.content.Intent intent;
      public static boolean isOnDeviceRecognitionAvailable(android.content.Context c){return available;}
      public static SpeechRecognizer createOnDeviceSpeechRecognizer(android.content.Context c){
        return last=new SpeechRecognizer();
      }
      public void setRecognitionListener(RecognitionListener cb){callback=cb;}
      public void startListening(android.content.Intent i){intent=i;}
      public void stopListening(){stopped=true;}
      public void cancel(){cancelled=true;}
      public void destroy(){destroyed=true;}
    }""",
}


if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        sdk = Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar"
        cp = os.pathsep.join([tmp, jar, str(sdk)])
        compile_java = ["javac", "--release", "8", "-encoding", "UTF-8", "-cp", cp, "-d", tmp]
        subprocess.run(compile_java + [ROOT / "app/PhoneMedia.java", ROOT / "app/PhoneDictation.java",
                                       ROOT / "app/PhoneAgentTools.java", ROOT / "app/PhoneAgentWorkspace.java",
                                       ROOT / "app/PhoneAgentMedia.java"], check=True)
        sources = []
        for name, source in FAKES.items():
            package, _, cls = name.rpartition(".")
            path = Path(tmp) / (cls + ".java")
            path.write_text(f"package {package};\n{source}")
            sources.append(path)
        subprocess.run(compile_java + sources + [ROOT / "tests/PhoneDictationTest.java",
                                                 ROOT / "tests/PhoneMediaTest.java"], check=True)
        subprocess.run(["java", "-cp", cp, "io.akeyo.genie.qa.PhoneMediaTest", tmp], check=True, timeout=25)
        subprocess.run(["java", "-cp", cp, "io.akeyo.genie.qa.PhoneDictationTest"], check=True, timeout=15)
