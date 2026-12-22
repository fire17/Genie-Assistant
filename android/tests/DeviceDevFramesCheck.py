"""Source-level lease and callback tests. No Android session, screen or pixel data."""
from pathlib import Path
import subprocess
import tempfile

APP = Path(__file__).resolve().parents[1] / "app"
FILES = {
    "os.Looper": "public static Looper getMainLooper(){return new Looper();}",
    "os.SystemClock": "public static long now; public static long elapsedRealtime(){return now;}",
    "os.Handler": """
    public static Runnable timeout;
    public Handler(Looper l){}
    public boolean postDelayed(Runnable r,long delay){assert timeout==null&&delay<1300; timeout=r; return true;}
    public void removeCallbacks(Runnable r){assert timeout==r; timeout=null;}
""",
    "os.PowerManager": "public boolean on=true; public boolean isInteractive(){return on;}",
    "app.KeyguardManager": """
    public boolean locked,keyguard;
    public boolean isDeviceLocked(){return locked;}
    public boolean isKeyguardLocked(){return keyguard;}
""",
    "app.Activity": """
    public Window window=new Window();
    public PowerManager power=new PowerManager();
    public KeyguardManager lock=new KeyguardManager();
    public boolean focus=true,dead;
    public boolean hasWindowFocus(){return focus;}
    public boolean isDestroyed(){return dead;}
    public boolean isFinishing(){return false;}
    public Window getWindow(){return window;}
    public <T> T getSystemService(Class<T> c){return c.cast(c==PowerManager.class?power:lock);}
""",
    "view.WindowManager": "public static class LayoutParams{public static final int FLAG_SECURE=8192;public int flags;}",
    "view.Window": """
    public View root=new View();
    public WindowManager.LayoutParams params=new WindowManager.LayoutParams();
    public View peekDecorView(){return root;}
    public WindowManager.LayoutParams getAttributes(){return params;}
""",
    "view.View": """
    public static final int VISIBLE=0;
    public boolean hasWindowFocus(){return true;}
    public int getWidth(){return 1000;}
    public int getHeight(){return 1900;}
""",
    "view.ViewTreeObserver": """
    public Runnable commit;
    public boolean isAlive(){return true;}
    public void registerFrameCommitCallback(Runnable r){assert commit==null; commit=r;}
    public boolean unregisterFrameCommitCallback(Runnable r){assert r==commit; commit=null; return true;}
    public void draw(){Runnable r=commit; commit=null; r.run();}
""",
    "webkit.WebView": """
    public abstract static class VisualStateCallback {public abstract void onComplete(long id);}
    public final ViewTreeObserver observer=new ViewTreeObserver();
    public View root;
    public boolean shown=true;
    public int position=100;
    public Consumer<String> policy;
    public boolean isAttachedToWindow(){return true;}
    public boolean isShown(){return shown;}
    public boolean hasWindowFocus(){return true;}
    public int getWindowVisibility(){return 0;}
    public boolean isHardwareAccelerated(){return true;}
    public View getRootView(){return root;}
    public boolean getLocalVisibleRect(Rect r){r.w=1100; r.h=1600; return true;}
    public void getLocationInWindow(int[] pos){pos[0]=200; pos[1]=position;}
    public ViewTreeObserver getViewTreeObserver(){return observer;}
    public void evaluateJavascript(String js,Consumer<String> callback){
        assert js.equals("window.genieDeviceDevCanFrame?.()===true")&&policy==null; policy=callback;
    }
    public void approve(String s){Consumer<String> cb=policy; policy=null; cb.accept(s);}
    public void postVisualStateCallback(long id,VisualStateCallback cb){cb.onComplete(id);}
    public void invalidate(){assert observer.commit!=null;}
""",
    "graphics.Rect": """
    public int x,y,w,h;
    public Rect(){}
    public Rect(Rect r){x=r.x;y=r.y;w=r.w;h=r.h;}
    public void offset(int left,int top){x+=left; y+=top;}
    public int width(){return w;}
    public int height(){return h;}
    public boolean intersect(int a,int b,int c,int d){w=Math.min(c-x,w);h=Math.min(d-y,h);return w>0&&h>0;}
    public boolean equals(Object obj){Rect r=(Rect)obj;return x==r.x&&y==r.y&&w==r.w&&h==r.h;}
""",
    "graphics.Bitmap": """
    public enum Config{ARGB_8888}
    public static int held;
    public boolean recycled;
    public static Bitmap createBitmap(int w,int h,Config c){
        assert w==400&&h==800; held++; return new Bitmap();
    }
    public void recycle(){assert !recycled;recycled=true;held--;}
""",
    "view.PixelCopy": """
    public static final int SUCCESS=0;
    public static Window expected;
    public static boolean fail;
    public static Consumer<Integer> copying;
    public static void request(Window w,Rect r,Bitmap b,Consumer<Integer> cb,Handler h){
        assert w==expected&&r.x==200&&r.y==100&&r.w==800&&r.h==1600&&copying==null;
        r.offset(12,34); // The platform can adjust its copy of the source rect.
        if(fail)throw new IllegalArgumentException();
        copying=cb;
    }
    public static void finish(int code){Consumer<Integer> cb=copying; copying=null; cb.accept(code);}
""",
}

SCENARIOS = """
package io.akeyo.genie.qa;
import android.app.*;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.webkit.WebView;
import java.util.function.Consumer;

class FramesCheck {
    final Activity host=new Activity();
    final WebView web=new WebView();
    final DeviceDevFrames source=new DeviceDevFrames();
    boolean allowed=true;
    int received,skipped;
    FramesCheck(){web.root=host.window.root;PixelCopy.expected=host.window;}
    void request(){
        source.request(host,web,()->allowed,b->{if(b==null)skipped++;else{received++;b.recycle();}});
    }
    void copy(){
        request();web.approve("true");assert Bitmap.held==0;
        web.observer.draw();
    }
    void clean(int count){
        assert received==0&&skipped==count&&Bitmap.held==0&&Handler.timeout==null;
        assert PixelCopy.copying==null&&web.observer.commit==null;
    }
    static void guard(Consumer<FramesCheck> stop){
        FramesCheck a=new FramesCheck(); stop.accept(a); a.request(); a.clean(1);
        FramesCheck b=new FramesCheck(); b.copy(); PixelCopy.finish(0); stop.accept(b); b.web.approve("true"); b.clean(1);
    }
    public static void main(String[] args){
        guard(c->c.allowed=false);
        guard(c->c.host.lock.locked=true);
        guard(c->c.host.lock.keyguard=true);
        guard(c->c.host.power.on=false);
        guard(c->c.host.focus=false);
        guard(c->c.host.dead=true);
        guard(c->c.host.window.params.flags=WindowManager.LayoutParams.FLAG_SECURE);
        guard(c->c.web.root=new View());
        guard(c->c.web.shown=false);
        FramesCheck c=new FramesCheck();
        c.request(); c.web.approve("null"); c.clean(1);
        SystemClock.now+=150;
        c.copy(); PixelCopy.finish(0); c.web.approve("false"); c.clean(2);
        SystemClock.now+=150;
        c.copy(); c.web.position++; PixelCopy.finish(0); c.clean(3); c.web.position--;
        SystemClock.now+=150;
        PixelCopy.fail=true; c.copy(); c.clean(4); PixelCopy.fail=false;
        SystemClock.now+=150;
        c.copy(); PixelCopy.finish(1); c.clean(5);
        SystemClock.now+=150;
        c.request(); c.web.approve("true"); Handler.timeout.run(); c.clean(6);
        SystemClock.now+=150;
        c.copy(); Handler.timeout.run(); assert Bitmap.held==1;
        SystemClock.now+=1200;
        c.request(); assert c.skipped==8&&c.web.policy==null;
        PixelCopy.finish(0); assert Bitmap.held==0;
        c.request();
        c.web.approve("true"); c.web.observer.draw(); PixelCopy.finish(0);
        Handler.timeout.run(); c.web.approve("true"); c.clean(9);
        SystemClock.now+=150;
        c.copy(); SystemClock.now+=1200; PixelCopy.finish(0); c.clean(10);
        for(int i=1;i<=500;i++){
            SystemClock.now+=125;
            c.copy(); c.request(); PixelCopy.finish(0); c.web.approve("true"); c.request();
            assert c.received==i&&c.skipped==10+2*i&&Bitmap.held==0&&Handler.timeout==null;
        }
    }
}
"""

with tempfile.TemporaryDirectory() as td:
    root = Path(td)
    for name, body in FILES.items():
        package, cls = name.split(".")
        (root / f"{cls}.java").write_text(
            f"package android.{package}; import android.view.*; import android.os.*; "
            "import android.graphics.*; import java.util.function.Consumer;\n"
            f"public class {cls} {{{body}}}\n"
        )
    (root / "FramesCheck.java").write_text(SCENARIOS)
    subprocess.run(["javac", "-d", td, APP / "DeviceDevFrames.java", *root.glob("*.java")], check=True)
    subprocess.run(["java", "-ea", "-cp", td, "io.akeyo.genie.qa.FramesCheck"], check=True)
    print("DeviceDevFrames lifecycle, consent, crop, timeout and buffer ownership passed.")
