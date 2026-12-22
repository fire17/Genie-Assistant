package io.akeyo.genie.qa;

import android.app.Activity;
import android.app.KeyguardManager;
import android.graphics.Bitmap;
import android.graphics.Rect;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * One instance per opted-in foreground lease. Like LabCapture, copy only the
 * app window clipped to its visible chat view. There is no polling, history
 * or display token. The consumer owns each non-null bitmap and must recycle it.
 */
final class DeviceDevFrames {
    private static final String POLICY = "window.genieDeviceDevCanFrame?.()===true";
    private static final int MAX_EDGE = 800, INTERVAL_MS = 125, TIMEOUT_MS = 1050;
    private final Handler main = new Handler(Looper.getMainLooper());
    private long next;
    private Request pending;
    private boolean copying;

    /** Called on the UI thread. Missing policy, busy, unsafe and stale all return no pixels. */
    void request(Activity host, WebView web, BooleanSupplier allowed, Consumer<Bitmap> done) {
        long now = SystemClock.elapsedRealtime();
        if (pending != null || copying || now < next) {
            done.accept(null);
            return;
        }
        next = now + INTERVAL_MS;
        pending = new Request(host, web, allowed, done, now + TIMEOUT_MS);
        main.postDelayed(pending, TIMEOUT_MS);
        pending.check(false);
    }

    private final class Request implements Runnable {
        final Activity host;
        final WebView web;
        final BooleanSupplier allowed;
        final Consumer<Bitmap> done;
        final long deadline;
        final Runnable committed = this::copy;
        Window window;
        Rect bounds;
        ViewTreeObserver observer;
        Bitmap image;

        Request(Activity host, WebView web, BooleanSupplier allowed, Consumer<Bitmap> done, long deadline) {
            this.host = host;
            this.web = web;
            this.allowed = allowed;
            this.done = done;
            this.deadline = deadline;
        }

        private boolean safe() {
            if (pending != this || SystemClock.elapsedRealtime() >= deadline || !allowed.getAsBoolean()
                    || host.isFinishing() || host.isDestroyed() || !host.hasWindowFocus()
                    || !web.isAttachedToWindow() || !web.isShown() || !web.hasWindowFocus()
                    || web.getWindowVisibility() != View.VISIBLE || !web.isHardwareAccelerated()) return false;
            Window source = host.getWindow();
            if (source == null || (window != null && source != window)
                    || (source.getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0) return false;
            View root = source.peekDecorView();
            if (root == null || web.getRootView() != root || !root.hasWindowFocus()) return false;
            KeyguardManager lock = host.getSystemService(KeyguardManager.class);
            PowerManager power = host.getSystemService(PowerManager.class);
            if (lock == null || lock.isDeviceLocked() || lock.isKeyguardLocked()
                    || power == null || !power.isInteractive()) return false;
            Rect visible = new Rect();
            if (!web.getLocalVisibleRect(visible)) return false;
            int[] pos = new int[2];
            web.getLocationInWindow(pos);
            visible.offset(pos[0], pos[1]);
            if (!visible.intersect(0, 0, root.getWidth(), root.getHeight())
                    || (bounds != null && !bounds.equals(visible))) return false;
            bounds = visible;
            window = source;
            return true;
        }

        private void check(boolean copied) {
            try {
                if (!safe()) { run(); return; }
                web.evaluateJavascript(POLICY, value -> approved(copied, value));
            } catch (RuntimeException unavailable) { run(); }
        }

        private void approved(boolean copied, String value) {
            try {
                if (!"true".equals(value) || !safe()) { run(); return; }
                if (copied) { finish(true); return; }
                // An allowed DOM can still have a sensitive previous frame on screen.
                // Wait for the renderer and a fresh buffer before reading the window.
                web.postVisualStateCallback(deadline, new WebView.VisualStateCallback() {
                    @Override public void onComplete(long ignored) {
                        if (pending != Request.this) return;
                        try {
                            observer = web.getViewTreeObserver();
                            observer.registerFrameCommitCallback(committed);
                            web.invalidate();
                        } catch (RuntimeException unavailable) { run(); }
                    }
                });
            } catch (RuntimeException unavailable) { run(); }
        }

        private void copy() {
            observer = null;
            Bitmap target = null;
            try {
                if (!safe()) { run(); return; }
                float scale = Math.min(1f, (float) MAX_EDGE / Math.max(bounds.width(), bounds.height()));
                target = Bitmap.createBitmap(Math.max(1, Math.round(bounds.width() * scale)),
                        Math.max(1, Math.round(bounds.height() * scale)), Bitmap.Config.ARGB_8888);
                // PixelCopy owns the destination until its callback, even after timeout.
                Bitmap buffer = target;
                copying = true;
                PixelCopy.request(window, new Rect(bounds), buffer, result -> {
                    copying = false;
                    if (pending != this) { buffer.recycle(); return; }
                    image = buffer;
                    if (result == PixelCopy.SUCCESS) check(true);
                    else run();
                }, main);
            } catch (RuntimeException | OutOfMemoryError unavailable) {
                copying = false;
                if (target != null) target.recycle();
                run();
            }
        }

        @Override public void run() { finish(false); }

        private void finish(boolean send) {
            if (pending != this) return;
            pending = null;
            main.removeCallbacks(this);
            if (observer != null && observer.isAlive()) observer.unregisterFrameCommitCallback(committed);
            Bitmap result = image;
            image = null;
            if (!send && result != null) result.recycle();
            done.accept(send ? result : null);
        }
    }
}
