import { ApiError } from '../errors';
import type { TranslateResult } from '../types';
import type { LlmConfig } from './llm';
import { completeChat } from './llm';
import { requestJson } from './http';

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';
const MYMEMORY_TIMEOUT_MS = 12_000;
const MAX_TRANSLATE_CHARS = 2_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Extracts a usable translation; MyMemory embeds quota warnings in translatedText. */
export function parseMyMemoryTranslation(payload: unknown): string {
  if (!isObject(payload) || !isObject(payload.responseData)) return '';
  const translated = payload.responseData.translatedText;
  if (typeof translated !== 'string') return '';
  const text = translated.trim();
  if (!text) return '';
  if (/^MYMEMORY WARNING/i.test(text)) return '';
  if (/QUERY LENGTH LIMIT/i.test(text)) return '';
  if (/INVALID LANGUAGE PAIR|PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(text)) return '';
  return text;
}

async function translateWithMyMemory(text: string): Promise<string> {
  try {
    const response = await requestJson<unknown>({
      url: `${MYMEMORY_ENDPOINT}?q=${encodeURIComponent(text)}&langpair=en%7Czh-CN`,
      timeoutMs: MYMEMORY_TIMEOUT_MS,
    });
    if (response.status < 200 || response.status >= 300) return '';
    return parseMyMemoryTranslation(response.data);
  } catch {
    return '';
  }
}

async function translateWithLlm(text: string, config: LlmConfig): Promise<string> {
  if (!config.apiKey.trim()) return '';
  try {
    const translation = await completeChat({
      config,
      messages: [
        {
          role: 'system',
          content:
            '你是一位专业翻译。把用户给出的英文翻译成简体中文，只输出译文本身，保留原文的换行与段落结构，不要解释，不要加引号或前后缀。',
        },
        { role: 'user', content: text },
      ],
    });
    return translation.trim();
  } catch {
    return '';
  }
}

/**
 * Web/native-enriched translation used by the Android client:
 * MyMemory first, DeepSeek only when an API key is configured.
 * Throws ApiError only when both providers fail (or the input is invalid).
 */
export async function translateText(text: string, config: LlmConfig): Promise<TranslateResult> {
  const clean = typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : '';
  if (!clean) throw new ApiError('翻译内容不能为空', 400, 'invalid_text');
  if (Array.from(clean).length > MAX_TRANSLATE_CHARS) {
    throw new ApiError(`翻译内容最多 ${MAX_TRANSLATE_CHARS} 个字符`, 400, 'invalid_text');
  }

  const mymemory = await translateWithMyMemory(clean);
  if (mymemory) return { translation: mymemory, source: 'mymemory' };

  const llm = await translateWithLlm(clean, config);
  if (llm) return { translation: llm, source: 'deepseek' };

  throw new ApiError('翻译服务暂时不可用，请稍后重试。', 502, 'translate_failed');
}
