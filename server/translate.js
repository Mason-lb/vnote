import { asString, charLength, isPlainObject } from './util.js';

export const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';
export const MYMEMORY_TIMEOUT_MS = 12_000;
export const MAX_TRANSLATE_CHARS = 2_000;

/** Returns `{value}` for a valid translation input, or `{error}` for a 400 response. */
export function validateTranslationText(value) {
  if (typeof value !== 'string') return { error: '翻译内容不能为空' };
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (!text) return { error: '翻译内容不能为空' };
  if (charLength(text) > MAX_TRANSLATE_CHARS) {
    return { error: `翻译内容最多 ${MAX_TRANSLATE_CHARS} 个字符` };
  }
  return { value: text };
}

export function parseMyMemoryTranslation(payload) {
  if (!isPlainObject(payload)) return '';
  const data = isPlainObject(payload.responseData) ? payload.responseData : null;
  const translated = asString(data?.translatedText).trim();
  if (!translated) return '';
  // MyMemory returns its quota/limit warnings inside translatedText.
  if (/^MYMEMORY WARNING/i.test(translated)) return '';
  if (/QUERY LENGTH LIMIT/i.test(translated)) return '';
  if (/INVALID LANGUAGE PAIR|PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(translated)) return '';
  return translated;
}

/** MyMemory lookup. Never throws; returns '' when unavailable or over quota. */
export async function translateWithMyMemory(
  text,
  { fetchImpl = globalThis.fetch, timeoutMs = MYMEMORY_TIMEOUT_MS } = {},
) {
  if (typeof fetchImpl !== 'function') return '';
  try {
    const url = `${MYMEMORY_ENDPOINT}?q=${encodeURIComponent(text)}&langpair=en%7Czh-CN`;
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return '';
    return parseMyMemoryTranslation(await response.json());
  } catch {
    return '';
  }
}

export function buildTranslationMessages(text) {
  return [
    {
      role: 'system',
      content:
        '你是一位专业翻译。把用户给出的英文翻译成简体中文，只输出译文本身，保留原文的换行与段落结构，不要解释，不要加引号或前后缀。',
    },
    { role: 'user', content: text },
  ];
}

/** DeepSeek fallback translation. Never throws; returns '' on failure. */
export async function translateWithLlm({
  text,
  llmService,
  apiKey,
  baseUrl,
  model,
  signal,
}) {
  if (!apiKey || !llmService || typeof llmService.complete !== 'function') return '';
  try {
    const content = await llmService.complete({
      apiKey,
      baseUrl,
      model,
      messages: buildTranslationMessages(text),
      temperature: 0.2,
      signal,
    });
    return asString(content).trim();
  } catch {
    return '';
  }
}
