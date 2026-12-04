import type { ChineseDefinitionGroup, ChineseInfo } from '../types';
import type { LlmConfig } from './llm';
import type { ChatPromptMessage } from './prompt';
import { completeChat } from './llm';
import { requestJson } from './http';

const YOUDAO_CHINESE_URL = 'https://dict.youdao.com/jsonapi';
const YOUDAO_TIMEOUT_MS = 6_000;
const MAX_GROUPS = 12;
const MAX_DEFINITIONS_PER_GROUP = 8;
const MAX_DEFINITION_CHARS = 200;
const POS_PREFIX_PATTERN = /^([a-zA-Z]{1,6}\.)\s+(.+)$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Normalizes a ChineseInfo payload, de-duplicating and length-limiting groups.
 * Returns null when there is nothing usable, so callers can skip the section.
 */
export function normalizeChineseInfo(raw: unknown): ChineseInfo | null {
  if (!isObject(raw)) return null;
  const groups: ChineseDefinitionGroup[] = [];
  const groupIndex = new Map<string, ChineseDefinitionGroup>();

  for (const item of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!isObject(item)) continue;
    const partOfSpeech = asString(item.partOfSpeech).trim();
    const rawDefinitions = Array.isArray(item.definitions)
      ? item.definitions
      : typeof item.definitions === 'string'
        ? [item.definitions]
        : [];
    const definitions: string[] = [];
    for (const definition of rawDefinitions) {
      const text = asString(definition).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const limited = text.slice(0, MAX_DEFINITION_CHARS);
      if (definitions.includes(limited)) continue;
      definitions.push(limited);
      if (definitions.length >= MAX_DEFINITIONS_PER_GROUP) break;
    }
    if (definitions.length === 0) continue;

    const key = partOfSpeech || '';
    const existing = groupIndex.get(key);
    if (existing) {
      for (const definition of definitions) {
        if (existing.definitions.length >= MAX_DEFINITIONS_PER_GROUP) break;
        if (!existing.definitions.includes(definition)) existing.definitions.push(definition);
      }
      continue;
    }
    if (groups.length >= MAX_GROUPS) break;
    const group: ChineseDefinitionGroup = { partOfSpeech, definitions };
    groupIndex.set(key, group);
    groups.push(group);
  }

  if (groups.length === 0) return null;
  return { source: raw.source === 'deepseek' ? 'deepseek' : 'youdao', groups };
}

/**
 * Parses Youdao jsonapi `ec.word[0].trs[].tr[].l.i[]` strings such as
 * "n. 意外发现美好事物的运气，机缘巧合" into POS-prefixed groups.
 */
export function parseYoudaoChinese(payload: unknown): ChineseInfo | null {
  const ec = isObject(payload) && isObject(payload.ec) ? payload.ec : null;
  const words = ec && Array.isArray(ec.word) ? ec.word : [];
  const firstWord = isObject(words[0]) ? words[0] : null;
  const trs = firstWord && Array.isArray(firstWord.trs) ? firstWord.trs : [];

  const groups: ChineseDefinitionGroup[] = [];
  const groupIndex = new Map<string, ChineseDefinitionGroup>();

  for (const translation of trs) {
    if (!isObject(translation)) continue;
    const lines = Array.isArray(translation.tr) ? translation.tr : [];
    for (const line of lines) {
      if (!isObject(line)) continue;
      const l = isObject(line.l) ? line.l : null;
      const items = l && Array.isArray(l.i) ? l.i : [];
      for (const item of items) {
        const text = asString(item).trim();
        if (!text) continue;
        const match = POS_PREFIX_PATTERN.exec(text);
        const partOfSpeech = match ? match[1].toLowerCase() : '';
        const definition = (match ? match[2] : text).replace(/\s+/g, ' ').trim();
        if (!definition) continue;

        let group = groupIndex.get(partOfSpeech);
        if (!group) {
          group = { partOfSpeech, definitions: [] };
          groupIndex.set(partOfSpeech, group);
          groups.push(group);
        }
        if (group.definitions.length < MAX_DEFINITIONS_PER_GROUP) {
          group.definitions.push(definition.slice(0, MAX_DEFINITION_CHARS));
        }
      }
    }
  }

  return normalizeChineseInfo({ source: 'youdao', groups });
}

/** Youdao lookup used by the Android/local backend. Never throws: null on failure. */
export async function lookupChinese(term: string): Promise<ChineseInfo | null> {
  const clean = term.trim();
  if (!clean) return null;
  try {
    const response = await requestJson<unknown>({
      url: `${YOUDAO_CHINESE_URL}?q=${encodeURIComponent(clean)}`,
      timeoutMs: YOUDAO_TIMEOUT_MS,
    });
    if (response.status < 200 || response.status >= 300) return null;
    return parseYoudaoChinese(response.data);
  } catch {
    return null;
  }
}

export function buildChineseMessages(term: string): ChatPromptMessage[] {
  return [
    {
      role: 'system',
      content:
        '你是一位严谨的英汉词典编辑。只输出一个 JSON 对象，不要使用 markdown 代码块，不要解释。' +
        'JSON 结构为 {"groups":[{"partOfSpeech":"n.","definitions":["简洁的中文释义"]}]}。' +
        'partOfSpeech 使用 n./v./adj./adv./prep./conj./pron. 等缩写；释义要简短、准确、常用；最多 3 组，每组最多 4 条。',
    },
    {
      role: 'user',
      content: `英文单词：${term}\n请给出它最常见的中文释义。`,
    },
  ];
}

/** Parses the DeepSeek JSON reply (tolerates ```json fences). */
export function parseLlmChineseReply(reply: string): ChineseInfo | null {
  const text = asString(reply).trim();
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) {
    return normalizeChineseInfo({ source: 'deepseek', groups: parsed });
  }
  if (!isObject(parsed)) return null;
  return normalizeChineseInfo({ source: 'deepseek', groups: parsed.groups });
}

/** DeepSeek fallback for Youdao misses. Only call when an API key is configured. */
export async function lookupChineseWithLlm(
  term: string,
  config: LlmConfig,
): Promise<ChineseInfo | null> {
  const clean = term.trim();
  if (!clean || !config.apiKey.trim()) return null;
  try {
    const reply = await completeChat({ config, messages: buildChineseMessages(clean) });
    return parseLlmChineseReply(reply);
  } catch {
    return null;
  }
}

/** Alias for callers that name the provider explicitly. */
export const lookupChineseWithDeepSeek = lookupChineseWithLlm;

/**
 * Convenience helper: Youdao first, then (only when a key exists) DeepSeek.
 * Never throws so enrichment can always continue.
 */
export async function lookupChineseWithFallback(
  term: string,
  config?: LlmConfig | null,
): Promise<ChineseInfo | null> {
  const youdao = await lookupChinese(term);
  if (youdao) return youdao;
  if (config && config.apiKey.trim()) return lookupChineseWithLlm(term, config);
  return null;
}
