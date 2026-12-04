import { asString, isPlainObject } from './util.js';

export const YOUDAO_CHINESE_URL = 'https://dict.youdao.com/jsonapi';
export const YOUDAO_TIMEOUT_MS = 6_000;

const MAX_GROUPS = 12;
const MAX_DEFINITIONS_PER_GROUP = 8;
const MAX_DEFINITION_CHARS = 200;
const POS_PREFIX_PATTERN = /^([a-zA-Z]{1,6}\.)\s+(.+)$/;

/**
 * Normalizes a `ChineseInfo` payload ({source, groups:[{partOfSpeech, definitions}]}).
 * Every group/definition is trimmed, de-duplicated and length-limited; invalid input
 * becomes null so callers can safely skip Chinese enrichment.
 */
export function normalizeChineseInfo(raw) {
  if (!isPlainObject(raw)) return null;
  const groups = [];
  const groupIndex = new Map();
  for (const item of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!isPlainObject(item)) continue;
    const partOfSpeech = asString(item.partOfSpeech).trim();
    const rawDefinitions = Array.isArray(item.definitions)
      ? item.definitions
      : typeof item.definitions === 'string'
        ? [item.definitions]
        : [];
    const definitions = [];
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
    const group = { partOfSpeech, definitions };
    groupIndex.set(key, group);
    groups.push(group);
  }
  if (groups.length === 0) return null;
  return { source: raw.source === 'deepseek' ? 'deepseek' : 'youdao', groups };
}

/**
 * Parses a Youdao jsonapi response. Chinese definitions live at
 * `ec.word[0].trs[].tr[].l.i[]`, e.g. "n. 意外发现美好事物的运气，机缘巧合".
 * Returns null when the payload has no usable Chinese definitions.
 */
export function parseYoudaoChinese(payload) {
  const ec = isPlainObject(payload?.ec) ? payload.ec : null;
  const words = Array.isArray(ec?.word) ? ec.word : [];
  const firstWord = isPlainObject(words[0]) ? words[0] : null;
  const trs = Array.isArray(firstWord?.trs) ? firstWord.trs : [];
  const groups = [];
  const groupIndex = new Map();

  for (const translation of trs) {
    if (!isPlainObject(translation)) continue;
    const lines = Array.isArray(translation.tr) ? translation.tr : [];
    for (const line of lines) {
      const items = Array.isArray(line?.l?.i) ? line.l.i : [];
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

/** Look up Youdao Chinese definitions. Never throws; returns null on any failure. */
export async function lookupYoudaoChinese(
  term,
  { fetchImpl = globalThis.fetch, timeoutMs = YOUDAO_TIMEOUT_MS } = {},
) {
  const clean = String(term ?? '').trim();
  if (!clean || typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(
      `${YOUDAO_CHINESE_URL}?q=${encodeURIComponent(clean)}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) return null;
    return parseYoudaoChinese(await response.json());
  } catch {
    return null;
  }
}

export function buildChineseMessages(term) {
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

/** Parses the JSON reply of the DeepSeek Chinese fallback; tolerant of code fences. */
export function parseLlmChineseReply(reply) {
  const text = asString(reply).trim();
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let parsed;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) parsed = { groups: parsed };
  if (!isPlainObject(parsed)) return null;
  return normalizeChineseInfo({ source: 'deepseek', groups: parsed.groups });
}

/**
 * DeepSeek fallback for Youdao misses. Only call when an API key is configured.
 * Never throws: a failure simply yields null so enrich still succeeds.
 */
export async function lookupChineseWithLlm({
  term,
  llmService,
  apiKey,
  baseUrl,
  model,
  signal,
}) {
  const clean = String(term ?? '').trim();
  if (!clean || !apiKey || !llmService || typeof llmService.complete !== 'function') {
    return null;
  }
  try {
    const content = await llmService.complete({
      apiKey,
      baseUrl,
      model,
      messages: buildChineseMessages(clean),
      temperature: 0.2,
      signal,
    });
    return parseLlmChineseReply(content);
  } catch {
    return null;
  }
}
