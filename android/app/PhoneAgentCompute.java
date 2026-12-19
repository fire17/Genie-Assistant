package io.akeyo.genie.qa;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.*;
import java.io.IOException;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Background caller. Each binding is to a unique, single-use isolated UID. */
final class PhoneAgentCompute implements ServiceConnection {
    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private final CountDownLatch done = new CountDownLatch(1);
    private final String program, input;
    private String result, error;
    private boolean sent;

    private PhoneAgentCompute(String program, String input) {
        this.program = program; this.input = input;
    }
    static String run(Context context, String program, String input) throws IOException {
        PhoneAgentComputeVM.validate(program, input);
        if (Thread.currentThread().isInterrupted()) throw new IOException("cancelled");
        if (Looper.myLooper() == Looper.getMainLooper()) throw new IOException("compute-unavailable");
        Context app = context.getApplicationContext();
        PhoneAgentCompute job = new PhoneAgentCompute(program, input);
        if (!BUSY.compareAndSet(false, true)) throw new IOException("busy");
        try {
            if (!app.bindIsolatedService(new Intent(app, PhoneAgentComputeService.class),
                    Context.BIND_AUTO_CREATE | Context.BIND_NOT_FOREGROUND,
                    "job" + UUID.randomUUID().toString().replace("-", ""), app.getMainExecutor(), job))
                throw new IOException("compute-unavailable");
            if (!job.done.await(4, TimeUnit.SECONDS)) throw new IOException("compute-limit");
            if (job.error != null) throw new IOException(job.error);
            return job.result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("cancelled");
        } catch (RuntimeException e) {
            throw new IOException("compute-unavailable");
        } finally {
            job.done.countDown();
            try { app.unbindService(job); } catch (RuntimeException ignored) {}
            BUSY.set(false);
        }
    }
    private void finish(String text, String failure) {
        if (done.getCount() == 0) return;
        result = text;
        error = failure;
        done.countDown();
    }
    @Override public void onServiceConnected(ComponentName name, IBinder binder) {
        if (sent || done.getCount() == 0) return;
        sent = true;
        Message request = Message.obtain();
        request.getData().putString("program", program);
        request.getData().putString("input", input);
        request.replyTo = new Messenger(new Handler(Looper.getMainLooper(), msg -> {
            String value = msg.getData().getString("result");
            if (msg.what == 1 && value != null && value.length() <= 16384) finish(value, null);
            else finish(null, msg.what == 2 ? "compute-limit" : "compute-error");
            return true;
        }));
        try { new Messenger(binder).send(request); }
        catch (RemoteException | RuntimeException e) { finish(null, "compute-unavailable"); }
    }
    @Override public void onServiceDisconnected(ComponentName name) { finish(null, "compute-unavailable"); }
    @Override public void onNullBinding(ComponentName name) { finish(null, "compute-unavailable"); }
    @Override public void onBindingDied(ComponentName name) { finish(null, "compute-unavailable"); }
}
