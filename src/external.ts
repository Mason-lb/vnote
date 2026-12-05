import { Browser } from '@capacitor/browser';
import { isNativeApp } from './platform';

export async function openExternal(url: string): Promise<void> {
  if (isNativeApp) {
    await Browser.open({ url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
