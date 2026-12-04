package com.vnote.app;

import android.content.Context;
import android.util.AttributeSet;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import com.getcapacitor.CapacitorWebView;

/**
 * A Capacitor WebView that adds a "vnote 取词" item to Android's native text
 * selection action mode. Tapping it sends the selected text to the web layer,
 * which opens the regular CaptureDialog (translate / add to Inbox).
 *
 * This is needed because Android's native selection popup otherwise covers the
 * app's own floating selection toolbar.
 */
public class VnoteWebView extends CapacitorWebView {

    private static final int MENU_VNOTE = 0x00FF0001;

    public VnoteWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback) {
        return super.startActionMode(wrap(callback));
    }

    @Override
    public ActionMode startActionMode(ActionMode.Callback callback, int type) {
        return super.startActionMode(wrap(callback), type);
    }

    private ActionMode.Callback wrap(ActionMode.Callback callback) {
        return new ActionMode.Callback() {
            @Override
            public boolean onCreateActionMode(ActionMode mode, Menu menu) {
                boolean created = callback.onCreateActionMode(mode, menu);
                if (created) {
                    menu.add(Menu.NONE, MENU_VNOTE, Menu.NONE, "vnote 取词");
                }
                return created;
            }

            @Override
            public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
                return callback.onPrepareActionMode(mode, menu);
            }

            @Override
            public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
                if (item.getItemId() == MENU_VNOTE) {
                    // Keep the native selection alive until the JS event has been
                    // dispatched, then close the action mode.
                    evaluateJavascript(
                        "(function(){var t=window.getSelection?String(window.getSelection()).trim():'';" +
                        "if(t){window.dispatchEvent(new CustomEvent('vnote-native-selection',{detail:{text:t}}));}})()",
                        value -> mode.finish()
                    );
                    return true;
                }
                return callback.onActionItemClicked(mode, item);
            }

            @Override
            public void onDestroyActionMode(ActionMode mode) {
                callback.onDestroyActionMode(mode);
            }
        };
    }
}
