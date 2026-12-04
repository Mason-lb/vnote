import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface QuickCapturePendingResult {
  text?: string | null;
}

interface QuickCaptureNativePlugin {
  getPending(): Promise<QuickCapturePendingResult>;
  addListener(
    eventName: 'capture',
    listenerFunc: (event: { text: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const QuickCapture = registerPlugin<QuickCaptureNativePlugin>('QuickCapture');

/**
 * Android system-level text capture (share sheet / "process text" selection
 * menu). The native side is `QuickCapturePlugin`; this module is the only
 * typed entry point the UI needs.
 *
 * Delivery is exactly-once: while a listener is attached the native plugin
 * pushes `capture` events, otherwise the text is kept as pending and returned
 * once by {@link getPendingCapture}.
 */

/** Returns text captured while the App was not listening, then clears it. */
export async function getPendingCapture(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) {
    return null;
  }

  try {
    const result = await QuickCapture.getPending();
    const text = result?.text;
    return typeof text === 'string' && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

/** Subscribes to text captured while the App is running; resolves with a remover. */
export async function addCaptureListener(cb: (text: string) => void): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  const handle = await QuickCapture.addListener('capture', (event) => {
    const text = event?.text;
    if (typeof text === 'string' && text.length > 0) {
      cb(text);
    }
  });

  return () => {
    void handle.remove();
  };
}
