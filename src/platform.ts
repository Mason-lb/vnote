import { Capacitor } from '@capacitor/core';

/**
 * True inside the Capacitor Android/iOS shell. `?local=1` is a development
 * switch that exercises the on-device storage/API implementation in a browser.
 */
export const isNativeApp = Capacitor.isNativePlatform();

const params = new URLSearchParams(window.location.search);

export const isLocalMode =
  isNativeApp || params.get('local') === '1' || import.meta.env.VITE_LOCAL_MODE === '1';

export const platformLabel = isNativeApp ? 'android' : isLocalMode ? 'local' : 'web';
