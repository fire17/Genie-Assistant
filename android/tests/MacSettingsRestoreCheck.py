"""Run actual settings restore and unlink handlers against deterministic Android boundaries."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess

source = (Path(__file__).resolve().parents[1] / 'app/MacPairActivity.java').read_text()
assert 'if(getIntent().getDataString()==null)resumeSettings();' in source
assert 'if(settingsPanel!=null)pauseSettings();' in source
assert source.index('settingsPanel=panel;') < source.index('identityControls(panel);')
assert source.index('if(MacDirectory.secondaryPhone(target))') < source.index('MacInbox.controls(this,panel,target)')
handlers = source[source.index('    private LinearLayout settingsPanel;'):source.index('    private void linkedControls(')]
handlers += source[source.index('    private void unlink('):source.index('    private void directoryControls(')]

test = '''
import java.util.ArrayDeque;
final class RestoreCheck {
    static void check(boolean ok) { if(!ok) throw new AssertionError(); }
    static class View {
        static final int GONE=8,VISIBLE=0;
        int visible=GONE;
        java.util.function.Consumer<View> click;
        void setVisibility(int v){visible=v;}
        void setText(String text){}
        void setOnClickListener(java.util.function.Consumer<View> listener){click=listener;}
    }
    static class Queue {
        ArrayDeque<Runnable> tasks=new ArrayDeque<>();
        Runnable delay;
        void post(Runnable r){tasks.add(r);}
        void execute(Runnable r){tasks.add(r);}
        void postDelayed(Runnable r,int ms){check(ms>0&&ms<=10000);delay=r;}
        void removeCallbacks(Runnable r){if(r==delay)delay=null;}
        void run(){tasks.remove().run();}
    }
    static class LinearLayout {}
    static class MacWire {}
    static class MacPhotos {
        static Queue network=new Queue(),main=new Queue();
        static MacWire peer;
        static boolean saved=true,fail;
        static int forgotten;
        static boolean saved(Object a){return saved;}
        static boolean current(MacWire w){return w!=null&&peer==w;}
        static MacWire connection(){return peer;}
        static void restore(Object c){
            if(fail)throw new IllegalStateException();
            if(saved&&peer==null)peer=new MacWire();
        }
        static void forget(Object c,MacWire w){check(current(w));forgotten++;}
    }
    static class MacInbox { static void resume(RestoreCheck a){a.resumes++;} }
    static class MacDirectory {
        static MacWire active;
        static void restore(Object c){check(MacPhotos.peer!=null);active=MacPhotos.peer;}
        static boolean active(MacWire w){return w==active;}
        static String primaryTitle(MacWire w){check(w!=null);return "Mac";}
    }
    final View action=new View(),info=new View();
    int renders,resumes,recreated;
    boolean resumed=true,dead;
    boolean isFinishing(){return dead;}
    boolean isDestroyed(){return dead;}
    void finish(){dead=true;}
    void recreate(){recreated++;}
    static String l(String en,String he){return en;}
    android.content.Context getApplicationContext(){return null;}
    void identityControls(LinearLayout p){}
    void directoryControls(LinearLayout p){}
    void linkedControls(LinearLayout p,MacWire w){
        check(MacPhotos.current(w)&&MacDirectory.active(w));
        renders++;unlink(w);
    }
''' + handlers + '''
    RestoreCheck(){settingsPanel=new LinearLayout();}
    static void flush(){MacPhotos.network.run();MacPhotos.main.run();}
    public static void main(String[] args){
        RestoreCheck cold=new RestoreCheck();
        cold.resumeSettings();
        check(cold.renders==0&&cold.resumes==0&&cold.action.visible==View.GONE);
        cold.unlink(null);
        check(cold.action.click==null);
        MacPhotos.main.delay.run();
        check(cold.action.visible==View.VISIBLE&&cold.renders==0);
        flush();
        check(cold.renders==1&&cold.resumes==1&&MacPhotos.main.delay==null);
        cold.resumeSettings();
        check(cold.renders==1&&cold.resumes==2);
        MacPhotos.peer=null;
        cold.action.click.accept(cold.action);
        check(MacPhotos.forgotten==0);
        cold.resumeSettings();
        check(cold.recreated==1);

        RestoreCheck stopped=new RestoreCheck();
        stopped.resumeSettings();stopped.resumed=false;stopped.pauseSettings();
        check(MacPhotos.main.delay==null);
        stopped.resumed=true;stopped.resumeSettings();
        flush();
        check(stopped.resumes==0&&stopped.renders==0);
        flush();
        check(stopped.renders==1&&stopped.resumes==1);
        RestoreCheck warm=new RestoreCheck();
        warm.resumeSettings();
        check(warm.renders==1&&MacPhotos.network.tasks.isEmpty());
        MacPhotos.peer=new MacWire();
        warm.action.click.accept(warm.action);
        check(MacPhotos.forgotten==0);

        RestoreCheck retry=new RestoreCheck();
        MacPhotos.peer=null;MacPhotos.fail=true;
        retry.resumeSettings();flush();
        check(retry.action.visible==View.VISIBLE&&retry.renders==0&&retry.resumes==0);
        MacPhotos.fail=false;
        retry.action.click.accept(retry.action);flush();
        check(retry.renders==1&&retry.resumes==1);
        retry.action.click.accept(retry.action);
        check(MacPhotos.forgotten==1&&retry.dead);

        RestoreCheck gone=new RestoreCheck();
        MacPhotos.peer=null;
        gone.resumeSettings();MacPhotos.network.run();
        MacPhotos.saved=false;MacPhotos.peer=null;
        MacPhotos.main.run();
        check(gone.renders==0&&gone.resumes==0&&gone.recreated==1);
        System.out.println("Mac settings cold/warm restore, delayed link, pause, retry and stale unlink passed");
    }
}
'''
with TemporaryDirectory() as tmp:
    Path(tmp,'RestoreCheck.java').write_text(test)
    Path(tmp,'Context.java').write_text('package android.content; public class Context {}')
    subprocess.run(['javac','-d',tmp,'RestoreCheck.java','Context.java'], cwd=tmp, check=True)
    subprocess.run(['java','-cp',tmp,'RestoreCheck'], cwd=tmp, check=True)
