package com.vnote.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridges Android system text capture (ACTION_SEND / ACTION_PROCESS_TEXT) into
 * the web layer.
 *
 * Delivery protocol (exactly-once):
 * - While the web layer is listening ({@code addCaptureListener}), the text is
 *   pushed immediately with {@code notifyListeners("capture", { text })} and is
 *   not kept as pending, so a JS reader of {@code getPending()} cannot see the
 *   same capture twice.
 * - When nobody is listening yet (cold start, or a capture that arrives before
 *   the App registered its listener) the text is kept as pending and returned
 *   once by {@code getPending()}, which also clears it.
 */
@CapacitorPlugin(name = "QuickCapture")
public class QuickCapturePlugin extends Plugin {

    /** Hard cap for a single captured text, in characters. */
    public static final int MAX_TEXT_LENGTH = 5000;

    private static final String CAPTURE_EVENT = "capture";
    private static final Object PENDING_LOCK = new Object();

    private static volatile QuickCapturePlugin instance;
    private static String pendingText;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (PENDING_LOCK) {
            if (instance == this) {
                instance = null;
            }
        }
        super.handleOnDestroy();
    }

    /**
     * Called by {@link MainActivity} for both the cold-start intent and intents
     * delivered through {@code onNewIntent}. Trims and truncates the incoming
     * text, then either notifies the running web layer or stores it as pending.
     */
    public static void deliver(String rawText) {
        String text = normalize(rawText);
        if (text == null) {
            return;
        }

        QuickCapturePlugin plugin = instance;
        boolean listening = plugin != null && plugin.hasListeners(CAPTURE_EVENT);

        synchronized (PENDING_LOCK) {
            pendingText = listening ? null : text;
        }

        if (listening) {
            JSObject data = new JSObject();
            data.put("text", text);
            plugin.notifyListeners(CAPTURE_EVENT, data);
        }
    }

    /** Returns the pending capture (or an empty object) and clears it. */
    @PluginMethod
    public void getPending(PluginCall call) {
        String text;
        synchronized (PENDING_LOCK) {
            text = pendingText;
            pendingText = null;
        }

        JSObject result = new JSObject();
        if (text != null) {
            result.put("text", text);
        }
        call.resolve(result);
    }

    private static String normalize(String rawText) {
        if (rawText == null) {
            return null;
        }
        String text = rawText.trim();
        if (text.isEmpty()) {
            return null;
        }
        if (text.length() > MAX_TEXT_LENGTH) {
            text = text.substring(0, MAX_TEXT_LENGTH);
        }
        return text;
    }
}
