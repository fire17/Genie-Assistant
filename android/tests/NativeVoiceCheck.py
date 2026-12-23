"""Exercise the real native voice controller with virtual time, no SDK, audio or network."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
STUBS = {
    "android.content.Context": """
public class Context { public Context getApplicationContext(){return this;} }
""",
    "android.os.Looper": """
public final class Looper {
    static final Looper MAIN=new Looper();
    public static Looper getMainLooper(){return MAIN;}
    public static Looper myLooper(){return MAIN;}
}
""",
    "android.os.SystemClock": """
public final class SystemClock {
    static long now=100000;
    public static long uptimeMillis(){return now;}
    public static long elapsedRealtime(){return now;}
}
""",
    "android.os.Handler": """
import java.util.*;
public final class Handler {
    static final class Job {
        Handler owner;
        Runnable task;
        long when,order;
        Object token;
    }
    static long sequence;
    static final PriorityQueue<Job> queue=new PriorityQueue<>(
        Comparator.comparingLong((Job j)->j.when).thenComparingLong(j->j.order));
    public Handler(Looper l){}
    public boolean post(Runnable task){return postDelayed(task,0);}
    public boolean postDelayed(Runnable task,long delay){return postAtTime(task,null,SystemClock.now+delay);}
    public boolean postAtTime(Runnable task,Object token,long when){
        Job j=new Job();j.owner=this;j.task=task;j.token=token;j.when=when;j.order=sequence++;
        return queue.add(j);
    }
    public void removeCallbacks(Runnable task){queue.removeIf(j->j.owner==this&&j.task==task);}
    public void removeCallbacksAndMessages(Object token){
        queue.removeIf(j->j.owner==this&&(token==null||j.token==token));
    }
    public static void advance(long ms){
        long until=SystemClock.now+ms;int steps=0;
        while(!queue.isEmpty()&&queue.peek().when<=until){
            if(++steps>1000)throw new AssertionError("Unbounded timer loop");
            Job j=queue.remove();SystemClock.now=j.when;j.task.run();
        }
        SystemClock.now=until;
    }
}
""",
    "io.akeyo.genie.qa.NativeVoicePeer": """
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import org.json.JSONObject;

final class NativeVoicePeer implements AutoCloseable {
    interface Sink {
        void offer(String sdp);
        void event(String type,String value);
        void level(int percent);
    }
    static NativeVoicePeer last;
    final Sink sink;
    final boolean callMode;
    boolean muted=true,hushed,closed;
    int starts,answers,probes,unmutes;
    long packets=50,bytes=180,samples=48000,concealed;
    double energy,level;
    boolean defer;
    NativeVoicePeer(Context c,boolean callMode,Sink sink){
        this.callMode=callMode;this.sink=sink;last=this;
    }
    void start(){starts++;sink.offer("synthetic-offer");}
    void answer(String sdp){assert "synthetic-answer".equals(sdp);answers++;}
    void mute(boolean value){
        if(!value){assert !closed;unmutes++;}
        muted=value;
    }
    void hush(boolean value){hushed=value;}
    void probe(){
        probes++;
        String stats=new JSONObject().put("packets",packets).put("bytes",bytes).put("samples",samples)
            .put("concealed",concealed).put("energy",energy).put("level",level).toString();
        if(!defer)new Handler(Looper.getMainLooper()).post(()->sink.event("stats",stats));
    }
    void advanceSilent(){
        packets+=100;bytes+=300;samples+=96000;
    }
    public void close(){closed=muted=hushed=true;}
}
""",
}


def run(directory):
    deps = runpy.run_path(str(ROOT / "test-friend-native.py"))
    jar = deps["dependency"](deps["DESKTOP"][1], directory, "--ci" in sys.argv)
    sources = [ROOT / "app/NativeVoiceSession.java", ROOT / "app/DevLiveAudio.java", ROOT / "tests/NativeVoiceTest.java"]
    for name, body in STUBS.items():
        package, cls = name.rsplit(".", 1)
        src = directory / (cls + ".java")
        src.write_text(f"package {package};\n{body}", encoding="utf-8")
        sources.append(src)
    subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-cp", jar,
                    "-d", directory, *sources], check=True)
    subprocess.run(["java", "-ea", "-cp", os.pathsep.join([str(directory), jar]),
                    "io.akeyo.genie.qa.NativeVoiceTest"], check=True, timeout=15)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp))
