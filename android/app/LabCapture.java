package io.akeyo.genie.qa;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.hardware.*;
import android.os.*;
import android.util.Base64;
import android.view.PixelCopy;
import android.view.WindowManager;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** A foreground gesture and a pull-only stream of the visible Genie view.
 * No display projection, screenshots on disk, audio service or background listener. */
final class LabCapture implements SensorEventListener {
    private final Activity owner;
    private final WebView web;
    private final BooleanSupplier allowed;
    private final SensorManager sensors;
    private final Sensor motion;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = new ThreadPoolExecutor(0, 1, 5, TimeUnit.SECONDS,
            new LinkedBlockingQueue<>());
    private boolean enabled, resumed, listening, busy, high;
    private int hits, generation;
    private long last, cooldown;
    LabCapture(Activity host, WebView view, BooleanSupplier safe) {
        owner = host;
        web = view;
        allowed = safe;
        sensors = host.getSystemService(SensorManager.class);
        motion = sensors == null ? null : sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    }
    boolean available() { return motion != null; }
    void arm(boolean value) { enabled = value; update(); }
    void resume() { resumed = true; update(); }
    void pause() {
        resumed = false;
        generation++;
        update();
        web.evaluateJavascript("window.genieLab?.pause()", null);
    }
    void destroy() { resumed = false; update(); worker.shutdown(); }
    private void update() {
        boolean need = enabled && resumed && available() && !worker.isShutdown();
        if (need == listening) return;
        hits = 0;
        high = false;
        if (need) listening = sensors.registerListener(this, motion, SensorManager.SENSOR_DELAY_GAME, main);
        else { sensors.unregisterListener(this); listening = false; }
    }
    private boolean safe() {
        return resumed && allowed.getAsBoolean() && owner.hasWindowFocus() && web.isShown()
            && (owner.getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) == 0;
    }
    @Override public void onSensorChanged(SensorEvent event) {
        float[] v = event.values;
        float force = v[0]*v[0] + v[1]*v[1] + v[2]*v[2];
        if (force < 270) high = false;
        if (!listening || high || force < 540) return;
        high = true;
        long now = event.timestamp / 1000000L;
        if (now < cooldown || now - last < 90) return;
        if (now - last > 460) hits = 0;
        last = now;
        if (++hits < 3) return;
        cooldown = now + 3000;
        hits = 0;
        if (safe()) web.evaluateJavascript("window.genieLab?.shake()", null);
    }
    @Override public void onAccuracyChanged(Sensor s, int value) {}
    void frame(int ticket) {
        if (busy || !safe() || Build.VERSION.SDK_INT < 26) return;
        Rect bounds = new Rect();
        if (!web.getLocalVisibleRect(bounds) || bounds.isEmpty()) return;
        int[] pos = new int[2];
        web.getLocationInWindow(pos);
        bounds.offset(pos[0], pos[1]);
        float scale = Math.min(1f, 1080f / Math.max(bounds.width(), bounds.height()));
        Bitmap image = Bitmap.createBitmap(Math.max(2, Math.round(bounds.width()*scale)),
                Math.max(2, Math.round(bounds.height()*scale)), Bitmap.Config.ARGB_8888);
        int epoch = generation;
        busy = true;
        try {
            PixelCopy.request(owner.getWindow(), bounds, image, result -> {
                if (result != PixelCopy.SUCCESS || epoch != generation || !safe() || worker.isShutdown()) {
                    image.recycle();
                    busy = false;
                    return;
                }
                worker.execute(() -> {
                    try {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        if (!image.compress(Bitmap.CompressFormat.JPEG, 80, out)) return;
                        String data = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                        main.post(() -> {
                            if (generation == epoch && safe()) web.evaluateJavascript(
                                "window.genieLab?.frame("+ticket+",'"+data+"')", null);
                        });
                    } finally {
                        image.recycle();
                        main.post(() -> busy = false);
                    }
                });
            }, main);
        } catch (IllegalArgumentException e) { image.recycle(); busy = false; }
    }
}
