package com.vnote.app;

import android.content.Intent;
import android.os.Bundle;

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
