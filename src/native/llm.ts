import { ApiError } from '../errors';
import type { ChatPromptMessage } from './prompt';
import { requestJson } from './http';

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  if (!base) throw new ApiError('还没有配置 DeepSeek 服务地址，请先在设置中填写。', 400);
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

function abortError(): DOMException {
  return new DOMException('请求已取消', 'AbortError');
}

function upstreamErrorMessage(data: unknown): string {
  if (typeof data === 'object' && data !== null) {
    const error = (data as { error?: unknown }).error;
    if (typeof error === 'string') return error;
    if (typeof error === 'object' && error !== null && 'message' in error) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') return message;
    }
    if (typeof (data as { message?: unknown }).message === 'string') {
      return (data as { message: string }).message;
    }
  }
  if (typeof data === 'string') return data.slice(0, 300);
  return '';
}

export async function completeChat({
  config,
  messages,
  signal,
}: {
  config: LlmConfig;
  messages: ChatPromptMessage[];
  signal?: AbortSignal;
}): Promise<string> {
  if (signal?.aborted) throw abortError();

  let response;
  try {
    response = await requestJson<unknown>({
      url: chatCompletionsUrl(config.baseUrl),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      json: {
        model: config.model,
        messages,
        stream: false,
        temperature: 0.7,
      },
      timeoutMs: 90_000,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error;
    if (error instanceof ApiError) {
      throw new ApiError(
        error.code === 'network_error'
          ? '无法连接 DeepSeek 服务，请检查手机网络后重试。'
          : error.message,
        502,
        error.code,
        error,
      );
    }
    throw new ApiError('无法连接 DeepSeek 服务，请稍后重试。', 502);
  }

  if (signal?.aborted) throw abortError();

  if (response.status === 401 || response.status === 403) {
    throw new ApiError('DeepSeek API Key 无效或已过期，请到设置中检查。', response.status);
  }
  if (response.status < 200 || response.status >= 300) {
    const detail = upstreamErrorMessage(response.data);
    throw new ApiError(
      `DeepSeek 服务返回错误（HTTP ${response.status}）${detail ? `：${detail}` : ''}`,
      502,
      'llm_http',
    );
  }

  const data = response.data as {
    choices?: Array<{ message?: { content?: unknown } }>;
  } | null;
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new ApiError('DeepSeek 没有返回内容，请稍后重试。', 502, 'empty_reply');
  }
  return content.trim();
}
