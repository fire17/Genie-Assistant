"""Exercise phone media tools offline with synthetic Android service callbacks."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]

# Production code compiles against the SDK. Only the JVM run shadows the
# platform with test doubles. No Android runtime, user clips or device required.
FAKES = {
    "android.graphics.BitmapFactory": """
    public class BitmapFactory {
        public static boolean image;
        public static class Options {
            public boolean inJustDecodeBounds;
            public int outWidth,outHeight;
            public String outMimeType;
        }
        public static Bitmap decodeFileDescriptor(java.io.FileDescriptor fd,Rect r,Options o){
            if(!fd.valid()||!o.inJustDecodeBounds)throw new AssertionError();
            if(image){o.outWidth=4000;o.outHeight=3000;o.outMimeType="image/png";}
            return null;
        }
    }""",
    "android.graphics.Bitmap": """
    public class Bitmap {
        public static int live;
        public static boolean fail;
        final int w,h;
        public Bitmap(int w,int h){this.w=w;this.h=h;live++;}
        public int getWidth(){return w;}
        public int getHeight(){return h;}
        public enum CompressFormat {JPEG}
        public boolean compress(CompressFormat f,int q,java.io.OutputStream out){
            try{out.write(42);return !fail;}catch(Exception e){throw new AssertionError(e);}
        }
        public void recycle(){live--;}
    }""",
    "android.util.Size": """public class Size {
        public int getWidth(){return 4000;}
        public int getHeight(){return 3000;}
    }""",
    "android.graphics.ImageDecoder": """
    public class ImageDecoder {
        public static class Source {}
        public static class ImageInfo { public android.util.Size getSize(){return new android.util.Size();} }
        public interface OnHeaderDecodedListener {
            void onHeaderDecoded(ImageDecoder d,ImageInfo i,Source s);
        }
        public static Source createSource(java.io.File file){return new Source();}
        private int w,h;
        public void setAllocator(int n){}
        public void setTargetSize(int a,int b){w=a;h=b;}
        public static Bitmap decodeBitmap(Source s,OnHeaderDecodedListener handler){
            ImageDecoder d=new ImageDecoder();
            handler.onHeaderDecoded(d,new ImageInfo(),s);return new Bitmap(d.w,d.h);
        }
    }""",
    "android.media.MediaMetadataRetriever": """
    public class MediaMetadataRetriever {
        public static long requested;
        public static int live;
        public MediaMetadataRetriever(){live++;}
        public void setDataSource(java.io.FileDescriptor fd){if(!fd.valid())throw new AssertionError();}
        public String extractMetadata(int key){return "500";}
        public android.graphics.Bitmap getScaledFrameAtTime(long t,int mode,int w,int h){
            requested=t;return new android.graphics.Bitmap(w,h/2);
        }
        public void release(){live--;}
    }""",
    "android.media.MediaFormat": """
    public class MediaFormat {
        final String mime;
        MediaFormat(String m){mime=m;}
        public boolean containsKey(String k){return !"pcm-encoding".equals(k);}
        public long getLong(String k){return MediaExtractor.unknown?0:20000;}
        public int getInteger(String k){
            switch(k){
                case "channel-count":return 2;
                case "sample-rate":return 48000;
                case "width":return 1920;
                case "height":return 1080;
                case "rotation-degrees":return 90;
                default:throw new AssertionError(k);
            }
        }
        public String getString(String k){return mime;}
    }""",
    "android.media.MediaExtractor": """
    public class MediaExtractor {
        public static int live;
        public static boolean raw,video,encrypted,unknown;
        int i;
        public MediaExtractor(){live++;}
        public void setDataSource(java.io.FileDescriptor fd){if(!fd.valid())throw new AssertionError();}
        public int getTrackCount(){return 1;}
        public MediaFormat getTrackFormat(int i){
            return new MediaFormat(video?"video/avc":raw?"audio/raw":"audio/opus");
        }
        public void selectTrack(int i){}
        public void seekTo(long t,int mode){i=video?(int)(t/10000)*2:0;}
        public long getSampleTime(){return i*(video?5000L:10000L);}
        public int getSampleTrackIndex(){return i<(video?10:2)?0:-1;}
        public int getSampleFlags(){return encrypted?2:i%2==0?1:0;}
        public long getSampleSize(){return 480*4;}
        public int readSampleData(java.nio.ByteBuffer b,int start){
            b.order(java.nio.ByteOrder.nativeOrder());
            for(int n=0;n<480;n++)b.putShort((short)(i==0?16384:-16384)).putShort((short)8192);
            return 480*4;
        }
        public boolean advance(){i++;return getSampleTrackIndex()>=0;}
        public void release(){live--;}
    }""",
    "android.media.MediaCodec": """
    import java.nio.ByteBuffer;
    public class MediaCodec {
        public static int live;
        public static class BufferInfo {
            public int offset,size,flags;
            public long presentationTimeUs;
            public void set(int o,int n,long t,int f){offset=o;size=n;presentationTimeUs=t;flags=f;}
        }
        ByteBuffer bytes=ByteBuffer.allocate(4096);
        BufferInfo queued;
        public static MediaCodec createDecoderByType(String mime){live++;return new MediaCodec();}
        public void configure(MediaFormat f,android.view.Surface s,MediaCrypto m,int flags){}
        public void start(){}
        public int dequeueInputBuffer(long timeout){return 0;}
        public ByteBuffer getInputBuffer(int i){return bytes;}
        public void queueInputBuffer(int i,int o,int n,long time,int flags){
            queued=new BufferInfo();queued.set(o,n,time,flags);
        }
        public int dequeueOutputBuffer(BufferInfo b,long timeout){
            b.set(queued.offset,queued.size,queued.presentationTimeUs,queued.flags);return 0;
        }
        public MediaFormat getOutputFormat(){return new MediaFormat("audio/raw");}
        public ByteBuffer getOutputBuffer(int i){return bytes;}
        public void releaseOutputBuffer(int i,boolean render){queued=null;}
        public void release(){live--;}
    }""",
    "android.media.MediaMuxer": """
    public class MediaMuxer {
        public static final java.util.List<Long> times=new java.util.ArrayList<>();
        public static int live,rotation;
        final java.io.FileOutputStream out;
        public MediaMuxer(java.io.FileDescriptor fd,int format){live++;times.clear();out=new java.io.FileOutputStream(fd);}
        public int addTrack(MediaFormat f){return 0;}
        public void setOrientationHint(int n){rotation=n;}
        public void start(){}
        public void writeSampleData(int track,java.nio.ByteBuffer b,MediaCodec.BufferInfo i){
            times.add(i.presentationTimeUs);
            try{out.write(7);}catch(Exception e){throw new AssertionError(e);}
        }
        public void stop(){}
        public void release(){live--;}
    }""",
}

if __name__ == "__main__":
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    with tempfile.TemporaryDirectory() as tmp:
        jar = deps["dependency"](deps["DESKTOP"][1], Path(tmp), "--ci" in sys.argv)
        sdk = str(Path(os.environ["ANDROID_HOME"]) / "platforms/android-35/android.jar")
        cp = os.pathsep.join((tmp, jar, sdk))
        compile_java = ["javac", "--release", "8", "-encoding", "UTF-8", "-d", tmp, "-cp"]
        subprocess.run(compile_java + [sdk, ROOT / "app/PhoneAgentMedia.java"], check=True)
        sources = []
        for name, source in FAKES.items():
            package, _, cls = name.rpartition(".")
            path = Path(tmp) / (cls + ".java")
            path.write_text(f"package {package};\n{source}")
            sources.append(path)
        subprocess.run(compile_java + [cp, *sources, ROOT / "tests/PhoneAgentMediaTest.java"], check=True)
        subprocess.run(["java", "-cp", cp, "io.akeyo.genie.qa.PhoneAgentMediaTest", tmp], check=True, timeout=20)
