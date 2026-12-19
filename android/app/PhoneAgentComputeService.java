package io.akeyo.genie.qa;

import android.app.Service;
import android.content.Intent;
import android.os.*;
import android.os.Process;
import java.io.IOException;

/** Never host a script in Genie itself. Do not expose the Binder or any
 * application object to Lua. Terminate the sandbox on every unbind. */
public final class PhoneAgentComputeService extends Service {
    private boolean started;
    private Handler main;
    private static long used() {
        Runtime r = Runtime.getRuntime();
        return r.totalMemory() - r.freeMemory();
    }
    private static void terminate() {
        if (Process.isIsolated()) Process.killProcess(Process.myPid());
    }
    @Override public void onCreate() {
        super.onCreate();
        if (!Process.isIsolated()) return;
        main = new Handler(Looper.getMainLooper());
        // The looper remains independent of compiler/VM progress. Enforce
        // a second, process-wide deadline and guard against heap pressure.
        long deadline = SystemClock.elapsedRealtime() + 2000, ceiling = used() + (24L << 20);
        main.post(new Runnable() {
            @Override public void run() {
                if (SystemClock.elapsedRealtime() >= deadline || used() > ceiling) terminate();
                else main.postDelayed(this, 40);
            }
        });
    }
    @Override public IBinder onBind(Intent intent) {
        if (!Process.isIsolated() || main == null || started) return null;
        return new Messenger(new Handler(main.getLooper(), msg -> {
            if (started || msg.replyTo == null) return true;
            started = true;
            Messenger reply = msg.replyTo;
            String program = msg.getData().getString("program"), input = msg.getData().getString("input");
            new Thread(() -> {
                Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
                Message response = Message.obtain();
                try {
                    response.getData().putString("result", PhoneAgentComputeVM.evaluate(program, input));
                    response.what = 1;
                } catch (IOException e) {
                    response.what = "compute-limit".equals(e.getMessage()) ? 2 : 3;
                }
                try { reply.send(response); } catch (RemoteException e) { terminate(); }
            }, "Genie calculation").start();
            return true;
        })).getBinder();
    }
    @Override public boolean onUnbind(Intent intent) { terminate(); return false; }
    @Override public void onDestroy() { super.onDestroy(); terminate(); }
}
