"""Drive NativePanels' WebView callback and Android pre-draw in either order."""
from pathlib import Path
import re
import subprocess
import tempfile
from xml.etree import ElementTree


# Run the real methods on a stock JDK. The clock and callbacks below let us
# force a missed frame without relying on emulator speed or a sleep.
root = Path(__file__).resolve().parent
source = (root / 'app/NativePanels.java').read_text()
android = '{http://schemas.android.com/apk/res/android}'
launcher = next(node for node in ElementTree.parse(root / 'AndroidManifest.xml').iter('activity')
                if node.get(android + 'name') == '.GenieChat')
assert launcher.get(android + 'screenOrientation', 'unspecified') == 'unspecified'
assert {'orientation', 'screenSize', 'smallestScreenSize', 'screenLayout'} <= set(
    launcher.get(android + 'configChanges', '').split('|')), 'Rotating would recreate the live chat'


def method(name):
    declaration = re.search(rf'\bprivate\s+(?:static\s+float|void|int)\s+{name}\s*\([^)]*\)\s*{{', source)
    if not declaration:
        raise ValueError(f'Missing NativePanels.{name}')
    depth = 1
    for token in re.finditer(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|[{}]', source[declaration.end():], re.S):
        depth += (token[0] == '{') - (token[0] == '}')
        if not depth:
            return source[declaration.start():declaration.end() + token.end()]
    raise ValueError(f'Unterminated NativePanels.{name}')


test = """
import java.util.HashMap;
class Handoff {
    static long now;
    static class android {
        static class os {static class SystemClock {static long uptimeMillis(){return now;}}}
        static class util {static class Log {static void w(String tag,String msg){}}}
    }
    static class JSONObject {
        JSONArray list=new JSONArray();
        JSONArray optJSONArray(String key){return list;}
        int optInt(String key,int fallback){return 4;}
        String optString(String key){return "history";}
    }
    static class JSONArray {
        int count=1;
        int length(){return count;}
        JSONObject optJSONObject(int i){return new JSONObject();}
    }
    static class Layer {JSONObject bound=new JSONObject();}
    static class ViewTreeObserver {
        interface OnPreDrawListener {boolean onPreDraw();}
        OnPreDrawListener listener;
        void addOnPreDrawListener(OnPreDrawListener x){listener=x;}
        void removeOnPreDrawListener(OnPreDrawListener x){if(listener==x)listener=null;}
        boolean isAlive(){return true;}
        boolean draw(){return listener==null||listener.onPreDraw();}
    }
    static class WebView {
        interface VisualStateCallback {void onComplete(long id);}
        VisualStateCallback callback;
        boolean fallback;
        void postVisualStateCallback(long id,VisualStateCallback c){callback=c;}
        void invalidate(){}
        void evaluateJavascript(String script,Object cb){fallback=script.contains("fallback");}
    }
    boolean destroyed,needsLayout,malformed,cleared;
    int transaction=1,applied;
    Object lock=new Object();
    JSONObject queued=new JSONObject();
    HashMap<Integer,Layer> active=new HashMap<>(),accepted=new HashMap<>();
    ViewTreeObserver tree=new ViewTreeObserver();
    WebView web=new WebView();
    boolean dockOnlyChange(JSONArray a){return false;}
    boolean isShown(){return true;}
    boolean isAttachedToWindow(){return true;}
    boolean isLayoutRequested(){return needsLayout;}
    ViewTreeObserver getViewTreeObserver(){return tree;}
    void postInvalidateOnAnimation(){}
    void clear(){cleared=true;}
    void apply(JSONObject scene){
        assert !Thread.holdsLock(lock);
        if(malformed)throw new IllegalArgumentException();
        applied++;
        needsLayout=true;
    }
    Handoff(){now=0;accepted.put(4,new Layer());}
    float imeScale;
    boolean landscape;
""" + method('commitFrame') + '\n' + method('drain') + '\n' + method('panelScale') + '\n' + method('imeEdge') + """
    public static void main(String[] args){
        float css=411f,dpr=2.625f,scale=panelScale(1080,css*dpr,dpr,390);
        assert Math.abs(820*scale-820*css/390*dpr)<.01 : "Composer shifted on fractional-width display";
        assert panelScale(1080,2365,dpr,390)==1080/390f : "Stale pre-rotation width";
        assert panelScale(1080,1080,dpr,390)==1080/390f;
        float rotated=panelScale(2365,901*dpr,dpr,901);
        assert Math.abs(rotated-dpr)<.001 : "Landscape stretched to portrait width";
        assert Math.round(46*rotated)==121 : "Composer no longer matches WebView";
        assert Math.round((901-28)*rotated)==2292 : "Side cutout subtracted twice";
        assert panelScale(760,760,2,390)==760/390f : "Small split-screen window";

        Handoff s=new Handoff();
        s.imeScale=rotated;s.landscape=true;
        assert s.imeEdge(0,0)==13&&s.imeEdge(0,70)==83 : "Side navigation or bottom inset";
        assert s.imeEdge(480,70)==493 : "Landscape IME moved off the composer";
        s.imeScale=scale;s.landscape=false;
        assert s.imeEdge(0,0)==Math.round(31*scale);
        assert s.imeEdge(704,66)==704+Math.round(7*scale);
        s.commitFrame(1,false);
        now=47;
        assert !s.tree.draw()&&s.applied==0;
        now=48;
        assert !s.tree.draw()&&s.applied==1 : "Masked WebView exposed before native layout";
        s.needsLayout=false;
        assert s.tree.draw();
        s.web.callback.onComplete(1);
        assert s.applied==1 : "Late callback applied the same controls twice";

        for(boolean lateLayout:new boolean[]{true,false}){
            s=new Handoff();s.commitFrame(1,false);s.web.callback.onComplete(1);
            s.needsLayout=lateLayout;
            assert s.applied==1&&s.tree.draw()!=lateLayout : "Took over with unmeasured controls";
            s.needsLayout=false;
            assert s.tree.draw();
        }
        for(boolean destroy:new boolean[]{true,false}){
            s=new Handoff();s.commitFrame(1,false);
            if(destroy)s.destroyed=true;else s.transaction++;
            now=70;
            assert s.tree.draw();
            s.web.callback.onComplete(1);
            assert s.applied==0 : "Canceled controls resurfaced";
        }
        s=new Handoff();s.active.put(4,new Layer());s.accepted.clear();s.queued.list.count=0;
        s.commitFrame(1,false);now=55;
        assert s.tree.draw()&&s.applied==0 : "Removed native content before WebView was ready";
        s.web.callback.onComplete(1);
        assert s.applied==1;

        s=new Handoff();s.malformed=true;s.commitFrame(1,false);now=60;
        assert !s.tree.draw()&&s.cleared&&s.web.fallback;
        assert s.tree.draw();
        s=new Handoff();s.active.put(4,new Layer());s.commitFrame(1,false);
        assert s.tree.draw()&&s.web.callback==null&&s.applied==1 : "Extra frame during resize";
        System.out.println("Native panel handoff, cancellation, fallback and resize passed");
    }
}
"""
with tempfile.TemporaryDirectory() as tmp:
    fixture = Path(tmp) / 'Handoff.java'
    fixture.write_text(test)
    subprocess.run(['javac', '--release', '8', '-d', tmp, fixture], check=True)
    subprocess.run(['java', '-ea', '-cp', tmp, 'Handoff'], check=True)
