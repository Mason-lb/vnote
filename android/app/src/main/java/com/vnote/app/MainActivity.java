package com.vnote.app;

import android.content.Intent;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** The intent that was already turned into a capture, to avoid double delivery. */
    private Intent handledCaptureIntent;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(QuickCapturePlugin.class);
        super.onCreate(savedInstanceState);

        // BridgeActivity.load() dispatches getIntent() through onNewIntent, which
        // normally handles the cold-start capture. The explicit fallback keeps the
        // behavior correct if that internal dispatch ever changes.
        if (getIntent() != handledCaptureIntent) {
            handleCaptureIntent(getIntent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleCaptureIntent(intent);
    }

    /**
     * BridgeActivity.onCreate() has already inflated its layout at this point.
     * Swap the CapacitorWebView for our VnoteWebView before the Bridge is built,
     * so Android's native text-selection menu gets the extra "vnote 取词" item.
     */
    @Override
    protected void load() {
        replaceWebView();
        super.load();
    }

    private void replaceWebView() {
        ViewGroup content = findViewById(android.R.id.content);
        if (content == null) return;
        WebView current = findWebView(content);
        if (current == null || current instanceof VnoteWebView) return;
        ViewGroup parent = (ViewGroup) current.getParent();
        if (parent == null) return;

        int index = parent.indexOfChild(current);
        int webViewId = current.getId();
        ViewGroup.LayoutParams params = current.getLayoutParams();
        parent.removeView(current);

        VnoteWebView replacement = new VnoteWebView(this, null);
        replacement.setId(webViewId);
        parent.addView(replacement, index, params);
    }

    private WebView findWebView(ViewGroup root) {
        for (int index = 0; index < root.getChildCount(); index++) {
            android.view.View child = root.getChildAt(index);
            if (child instanceof WebView) {
                return (WebView) child;
            }
            if (child instanceof ViewGroup) {
                WebView nested = findWebView((ViewGroup) child);
                if (nested != null) return nested;
            }
        }
        return null;
    }

    private void handleCaptureIntent(Intent intent) {
        if (intent == null || intent == handledCaptureIntent) {
            return;
        }

        String action = intent.getAction();
        if (action == null) {
            return;
        }

        String text = null;
        if (Intent.ACTION_SEND.equals(action)) {
            CharSequence value = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (value != null) {
                text = value.toString();
            }
        } else if (Intent.ACTION_PROCESS_TEXT.equals(action)) {
            CharSequence value = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            if (value == null) {
                // Some senders only provide the read-only flavour of the extra.
                value = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT_READONLY);
            }
            if (value != null) {
                text = value.toString();
            }
        } else {
            return;
        }

        if (text == null) {
            return;
        }

        handledCaptureIntent = intent;
        QuickCapturePlugin.deliver(text);
    }
}
