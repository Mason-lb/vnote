import { CapacitorHttp } from '@capacitor/core';
import { ApiError } from '../errors';
import { isNativeApp } from '../platform';

export interface JsonRequestOptions {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  json?: unknown;
  timeoutMs?: number;
}

export interface JsonResponse<T> {
  status: number;
  data: T;
  headers: Record<string, string>;
}

function parseMaybeJson<T>(value: unknown): T {
  if (typeof value !== 'string') return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return value as T;
  }
}

/**
 * Native HTTP goes through CapacitorHttp (OkHttp on Android), which bypasses
 * the WebView's CORS policy. In a browser (`?local=1` development mode) the
 * same function falls back to regular fetch.
 */
export async function requestJson<T>({
  url,
  method = 'GET',
  headers = {},
  json,
  timeoutMs = 20_000,
}: JsonRequestOptions): Promise<JsonResponse<T>> {
  if (isNativeApp) {
    try {
      const response = await CapacitorHttp.request({
        url,
        method,
        headers: {
          Accept: 'application/json',
          ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        ...(json !== undefined ? { data: json } : {}),
        connectTimeout: Math.min(timeoutMs, 15_000),
        readTimeout: timeoutMs,
        responseType: 'json',
      });
      return {
        status: response.status,
        data: parseMaybeJson<T>(response.data),
        headers: (response.headers ?? {}) as Record<string, string>,
      };
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') throw error;
      throw new ApiError('无法连接网络，请检查手机网络后重试。', 0, 'network_error', error);
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      signal: controller.signal,
    });
    const text = await response.text();
    return {
      status: response.status,
      data: parseMaybeJson<T>(text),
      headers: Object.fromEntries(response.headers.entries()),
    };
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw new ApiError('请求超时，请稍后重试。', 0, 'timeout');
    }
    throw new ApiError('无法连接网络，请检查网络后重试。', 0, 'network_error', error);
  } finally {
    window.clearTimeout(timer);
  }
}

export interface TextRequestOptions {
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface TextResponse {
  status: number;
  text: string;
  headers: Record<string, string>;
}

/**
 * Fetch a remote text document (RSS / HTML). On Android it uses native HTTP to
 * avoid WebView CORS restrictions. In the browser, callers should go through the
 * local `/api/proxy` endpoint; this direct fallback is only for completeness.
 */
export async function requestText({
  url,
  headers = {},
  timeoutMs = 25_000,
}: TextRequestOptions): Promise<TextResponse> {
  if (isNativeApp) {
    try {
      const response = await CapacitorHttp.request({
        url,
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          ...headers,
        },
        connectTimeout: Math.min(timeoutMs, 15_000),
        readTimeout: timeoutMs,
        responseType: 'text',
      });
      return {
        status: response.status,
        text: typeof response.data === 'string' ? response.data : JSON.stringify(response.data),
        headers: (response.headers ?? {}) as Record<string, string>,
      };
    } catch (error) {
      throw new ApiError('无法连接网络，请检查手机网络后重试。', 0, 'network_error', error);
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    return {
      status: response.status,
      text: await response.text(),
      headers: Object.fromEntries(response.headers.entries()),
    };
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw new ApiError('请求超时，请稍后重试。', 0, 'timeout');
    }
    throw new ApiError('无法连接网络，请检查网络后重试。', 0, 'network_error', error);
  } finally {
    window.clearTimeout(timer);
  }
}
