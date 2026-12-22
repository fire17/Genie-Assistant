"""Run the actual Codex setup controller with deterministic lifecycle, clock and worker queues."""
from pathlib import Path
import subprocess
import tempfile

SOURCE = Path(__file__).resolve().parents[1] / "app" / "CodexSetup.java"
STUBS = {
    "android.app.Activity": """
public class Activity {
    public boolean focus=true;
    public int downloads, launches, cancelled, cleaned;
    public final android.content.pm.PackageManager pm=new android.content.pm.PackageManager();
    public android.content.pm.PackageManager getPackageManager(){return pm;}
    public boolean hasWindowFocus(){return focus;}
}""",
    "android.content.pm.PackageManager": """
public class PackageManager {
    public boolean granted;
    public boolean canRequestPackageInstalls(){return granted;}
}""",
    "android.os.Looper": """
public class Looper {
    public static Looper getMainLooper(){return new Looper();}
}""",
    "android.os.SystemClock": """
public class SystemClock {
    static long now;
    public static long uptimeMillis(){return now;}
}""",
    "android.os.Handler": """
import java.util.*;
public class Handler {
    static final class Job {
        Runnable action;
        Object token;
        long time,order;
    }
    static long sequence;
    static final PriorityQueue<Job> events=new PriorityQueue<>(
        Comparator.comparingLong((Job j)->j.time).thenComparingLong(j->j.order));
    public Handler(Looper loop){}
    public void post(Runnable r){postAtTime(r,null,SystemClock.now);}
    public void postAtTime(Runnable r,Object token,long time){
        Job j=new Job();j.action=r;j.token=token;j.time=time;j.order=sequence++;events.add(j);
    }
    public void removeCallbacks(Runnable r){events.removeIf(j->j.action==r);}
    public void removeCallbacksAndMessages(Object token){events.removeIf(j->token==null||j.token==token);}
    public static void advance(long ms){
        long end=SystemClock.now+ms;
        while(!events.isEmpty()&&events.peek().time<=end){
            Job j=events.remove();SystemClock.now=j.time;j.action.run();
        }
        SystemClock.now=end;
    }
}""",
    "io.akeyo.genie.qa.CodexInstaller": """
import android.app.Activity;
import java.util.function.IntConsumer;
final class CodexInstaller {
    final Activity phone;
    CodexInstaller(Activity phone){this.phone=phone;}
    void prepare(IntConsumer progress){
        phone.downloads++;
        progress.accept(40);progress.accept(40);progress.accept(100);
    }
    boolean launch(){
        assert phone.hasWindowFocus();
        phone.launches++;
        return phone.getPackageManager().canRequestPackageInstalls();
    }
    void cancel(){phone.cancelled++;clean();}
    void clean(){phone.cleaned++;}
}""",
    "io.akeyo.genie.qa.SetupCheck": """
import android.os.Handler;
import android.app.Activity;
import java.io.IOException;
import java.util.*;
import java.util.function.Consumer;

public class SetupCheck implements CodexSetup.Host {
    final Activity phone=new Activity();
    final Queue<Runnable> workers=new ArrayDeque<>();
    final CodexSetup setup=new CodexSetup(phone,workers::add,this);
    final List<String> events=new ArrayList<>();
    String state="missing",failure;
    boolean foreground=true,hold;
    Consumer<String> deferred;
    int logins,stops,changes;
    Runnable duringLogin=()->{};

    public void inspect(Consumer<String> result){
        if(hold){hold=false;deferred=result;}
        else result.accept(state);
    }
    public void progress(boolean jerry,String phase,int percent){
        assert foreground;
        events.add((jerry?"":"provider/")+phase+(percent<0?"":":"+percent));
    }
    public boolean visible(){return foreground;}
    boolean codeLogin;
    public void signIn(boolean code)throws IOException{
        codeLogin=code;
        logins++;duringLogin.run();
        if(failure!=null)throw new IOException(failure);
    }
    public void stopLogin(){stops++;}
    public String error(Exception e){return e.getMessage();}
    public void changed(){changes++;}
    void drain(){
        Handler.advance(0);
        while(!workers.isEmpty()){workers.remove().run();Handler.advance(0);}
    }
    void pause(){foreground=false;phone.focus=false;setup.pause();}
    void resume(){foreground=true;phone.focus=true;setup.resume();drain();}
    void ends(String value){
        assert !events.isEmpty()&&value.equals(events.get(events.size()-1)):events;
    }
    void settled(){
        drain();
        int count=events.size();
        resume();Handler.advance(21*60000L);drain();
        assert !setup.busy()&&!setup.holdsPage()&&events.size()==count:events;
        assert changes==1&&phone.cleaned==1&&phone.cancelled==1;
    }
    void install(){
        setup.start(true);drain();ends("permission");
        assert phone.launches==1&&phone.downloads==1;
        assert Collections.frequency(events,"downloading:40")==1;
        setup.start(true);setup.start(false);ends("provider/busy");
        setup.cancel(false);resume(); // Spurious resume must not advance an installer.
        assert setup.busy()&&phone.launches==1;
        pause();phone.pm.granted=true;resume();ends("installing");
        assert phone.launches==2;
        pause();resume();ends("checking"); // Package visibility can lag onResume.
        Handler.advance(450);state="signin";Handler.advance(450);drain();
        ends("ready");settled();
        assert logins==1&&phone.launches==2&&phone.downloads==1;
    }
    void connected(){
        state="ready";setup.status();drain();ends("ready");
        assert !setup.busy()&&changes==0&&logins==0;
        setup.start(true);drain();ends("ready");settled();
        assert logins==0&&phone.downloads==0&&phone.launches==0;
    }
    void update(){
        state="update";phone.pm.granted=true;setup.start(false);drain();ends("provider/installing");
        pause();state="ready";resume();ends("provider/ready");settled();
        assert phone.downloads==1&&phone.launches==1&&logins==0;
    }
    void signInOnly(){
        state="signin";pause();setup.start(true);resume();assert events.isEmpty();
        phone.focus=false;setup.start(true);assert !setup.busy();
        phone.focus=true;setup.start(true);pause();drain();assert logins==0;
        duringLogin=this::pause;
        resume();ends("authorizing");assert !setup.busy()&&setup.holdsPage()&&logins==1;
        resume();ends("ready");settled();
        assert !codeLogin&&logins==1&&phone.downloads==0&&phone.launches==0;
    }
    void explicitCode(){
        state="signin";setup.start(true,true);drain();ends("ready");
        assert codeLogin&&logins==1;settled();
    }
    void waiting(){
        phone.pm.granted=true;
        setup.start(true);Handler.advance(0);pause();drain();
        assert phone.downloads==1&&phone.launches==0;
        foreground=true;setup.resume();Handler.advance(250);assert phone.launches==0;
        phone.focus=true;Handler.advance(250);ends("installing");
        assert phone.launches==1;
        pause();resume();Handler.advance(6000);drain();ends("cancelled");settled();
        assert phone.launches==1&&logins==0;
    }
    void denied(){
        setup.start(true);drain();pause();resume();ends("cancelled");settled();
        assert phone.launches==1&&logins==0;
    }
    void lateResult(){
        hold=true;setup.start(true);setup.cancel(true);deferred.accept("missing");drain();
        ends("cancelled");settled();assert logins==0&&phone.downloads==0;
    }
    void staleStatus(){
        hold=true;setup.status();state="signin";failure="subscription";
        setup.start(true);deferred.accept("ready");drain();ends("subscription");settled();
        assert !events.contains("ready")&&logins==1;
    }
    void stop(){
        state="signin";duringLogin=()->setup.cancel(true);
        setup.start(true);drain();ends("cancelled");settled();
        assert logins==1&&stops==1&&!events.contains("ready");
    }
    void destroy(){
        setup.start(true);Handler.advance(0);setup.destroy();
        int count=events.size();drain();resume();Handler.advance(21*60000L);
        assert !setup.busy()&&!setup.holdsPage()&&events.size()==count&&changes==0;
        assert phone.cleaned==1&&phone.launches==0&&logins==0;
    }
    public static void main(String[] args){
        new SetupCheck().install();new SetupCheck().connected();new SetupCheck().update();
        new SetupCheck().signInOnly();new SetupCheck().explicitCode();new SetupCheck().waiting();new SetupCheck().denied();
        new SetupCheck().lateResult();new SetupCheck().staleStatus();
        new SetupCheck().stop();new SetupCheck().destroy();
        System.out.println("Codex setup passed installation, auth, lifecycle, cancellation and replay checks");
    }
}""",
}


def run(source=SOURCE):
    with tempfile.TemporaryDirectory(prefix="genie-codex-setup-") as tmp:
        files = []
        for qualified, text in STUBS.items():
            package, name = qualified.rsplit(".", 1)
            path = Path(tmp) / (name + ".java")
            path.write_text(f"package {package};\n{text}\n", encoding="utf-8")
            files.append(path)
        subprocess.run(["javac", "--release", "8", "-encoding", "UTF-8", "-d", tmp,
                        source, *files], check=True, timeout=30)
        subprocess.run(["java", "-ea", "-cp", tmp, "io.akeyo.genie.qa.SetupCheck"],
                       check=True, timeout=20)


if __name__ == "__main__":
    run()
