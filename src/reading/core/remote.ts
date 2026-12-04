/**
 * Remote text fetching for the reading feature.
 *
 * - Browser/web build: goes through the local `/api/proxy?url=...` endpoint to
 *   bypass CORS (the server only proxies http/https and caps the response size).
 * - Capacitor/APK: uses `requestText` from `src/native/http.ts`, which talks to
 *   the native HTTP stack and does not pass through the proxy.
 */

import { requestText } from '../../native/http';
import { isNativeApp } from '../../platform';

const PROXY_PATH = '/api/proxy';
const DEFAULT_TIMEOUT_MS = 25_000;

/** Fetch an RSS/Atom feed or an article HTML page as text. */
export async function fetchRemoteText(
  url: string,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<string> {
  if (isNativeApp) {
    if (signal?.aborted) throw new Error('已取消。');
    const response = await requestText({ url, timeoutMs });
    if (signal?.aborted) throw new Error('已取消。');
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`请求失败（HTTP ${response.status}）。`);
    }
    return response.text;
  }
  return fetchViaProxy(url, signal, timeoutMs);
}

async function fetchViaProxy(
  url: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<string> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(`${PROXY_PATH}?url=${encodeURIComponent(url)}`, {
      signal: controller.signal,
    });
    const body = await response.text();
    if (!response.ok) throw new Error(proxyErrorMessage(response.status, body));
    return body;
  } catch (error) {
    if (timedOut) throw new Error('请求超时，请稍后重试。');
    if (signal?.aborted) throw new Error('已取消。');
    throw error instanceof Error ? error : new Error('网络请求失败。');
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

function proxyErrorMessage(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: unknown; message?: unknown };
    const message =
      typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.message === 'string'
          ? parsed.message
          : '';
    if (message) return `代理请求失败：${message}`;
  } catch {
    // Not JSON: fall back to the status code below.
  }
  return `代理请求失败（HTTP ${status}）。`;
}
