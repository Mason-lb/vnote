import { asString, isPlainObject } from './util.js';

export class LlmError extends Error {
  constructor(message, { status = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'LlmError';
    this.status = status;
  }
}

function abortError(message = '请求已取消') {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function mapStreamError(error, { signal, timeoutSignal }) {
  if (error instanceof LlmError) return error;
  if (signal?.aborted) return abortError();
  if (timeoutSignal?.aborted || error?.name === 'TimeoutError') {
    return new LlmError('DeepSeek 请求超时，请稍后重试。');
  }
  if (error?.name === 'AbortError') return abortError();
  return new LlmError(`无法连接 DeepSeek 服务：${error?.message ?? '未知网络错误'}`, {
    cause: error,
  });
}

/** baseUrl may be `https://host`, `https://host/v1`, or already end in /chat/completions. */
export function chatCompletionsUrl(baseUrl) {
  const base = asString(baseUrl).trim().replace(/\/+$/, '');
  if (!base) throw new LlmError('还没有配置 DeepSeek 服务地址，请先在设置中填写。');
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

async function* readSsePayloads(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines = [];

  const takePayload = () => {
    const payload = dataLines.join('\n');
    dataLines = [];
    return payload;
  };
  const handleLine = (line) => {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''));
    }
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (line === '') {
          const payload = takePayload();
          if (payload !== '') yield payload;
        } else if (!line.startsWith(':')) {
          handleLine(line);
        }
      }
    }
    buffer += decoder.decode();
    for (const rawLine of buffer.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (line === '' || line.startsWith(':')) continue;
      handleLine(line);
    }
    const payload = takePayload();
    if (payload !== '') yield payload;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // The stream may already be closed; nothing to clean up.
    }
  }
}

export function createLlmService({ fetchImpl = globalThis.fetch, timeoutMs = 90_000 } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('createLlmService 需要一个 fetch 实现');
  }
  return {
    /** Yields content deltas from an OpenAI-compatible streaming chat completion. */
    async *stream({ apiKey, baseUrl, model, messages, signal, temperature = 0.7 }) {
      const url = chatCompletionsUrl(baseUrl);
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      let response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, messages, stream: true, temperature }),
          signal: combined,
        });
      } catch (error) {
        throw mapStreamError(error, { signal, timeoutSignal });
      }

      if (!response.ok) {
        let detail = '';
        try {
          detail = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
        } catch {
          detail = '';
        }
        const suffix = detail ? `：${detail}` : '';
        throw new LlmError(`DeepSeek 服务返回错误（HTTP ${response.status}）${suffix}`, {
          status: response.status,
        });
      }
      const contentType = response.headers?.get?.('content-type') ?? '';
      if (contentType.includes('application/json')) {
        // Some compatible gateways answer 200 with a JSON error instead of SSE.
        let detail = '';
        try {
          const payload = await response.json();
          detail =
            asString(payload?.error?.message) ||
            asString(payload?.message) ||
            JSON.stringify(payload).slice(0, 300);
        } catch {
          detail = '';
        }
        throw new LlmError(
          `DeepSeek 服务返回了非流式响应${detail ? `：${detail}` : ''}`,
          { status: response.status },
        );
      }
      if (!response.body) throw new LlmError('DeepSeek 服务没有返回任何内容。');

      try {
        for await (const payload of readSsePayloads(response.body)) {
          const text = payload.trim();
          if (!text) continue;
          if (text === '[DONE]') return;
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            continue; // Keep-alive / non-JSON frames are ignored.
          }
          if (isPlainObject(data?.error)) {
            throw new LlmError(
              `DeepSeek 服务返回错误：${asString(data.error.message) || '未知错误'}`,
            );
          }
          const choice = Array.isArray(data?.choices) ? data.choices[0] : undefined;
          const content = choice?.delta?.content;
          if (typeof content === 'string' && content !== '') yield content;
        }
      } catch (error) {
        throw mapStreamError(error, { signal, timeoutSignal });
      }
    },

    /** Non-streaming chat completion used by translation / Chinese fallbacks. */
    async complete({ apiKey, baseUrl, model, messages, temperature = 0.7, signal }) {
      const url = chatCompletionsUrl(baseUrl);
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

      let response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, messages, stream: false, temperature }),
          signal: combined,
        });
      } catch (error) {
        throw mapStreamError(error, { signal, timeoutSignal });
      }

      if (!response.ok) {
        let detail = '';
        try {
          detail = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
        } catch {
          detail = '';
        }
        const suffix = detail ? `：${detail}` : '';
        throw new LlmError(`DeepSeek 服务返回错误（HTTP ${response.status}）${suffix}`, {
          status: response.status,
        });
      }

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new LlmError('无法解析 DeepSeek 服务的响应。');
      }
      if (isPlainObject(payload?.error)) {
        throw new LlmError(
          `DeepSeek 服务返回错误：${asString(payload.error.message) || '未知错误'}`,
        );
      }
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new LlmError('DeepSeek 没有返回内容，请稍后重试。');
      }
      return content.trim();
    },
  };
}
