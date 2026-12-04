import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { lookupYoudaoChinese, normalizeChineseInfo } from './chinese.js';
import {
  arrayOfStrings,
  asString,
  isPlainObject,
  nowIso,
  uniqueStrings,
} from './util.js';

export const DICTIONARY_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const DICTIONARY_API_BASE = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const DATAMUSE_BASE = 'https://api.datamuse.com/words';
const DICTIONARY_TIMEOUT_MS = 8_000;
const DATAMUSE_TIMEOUT_MS = 4_000;

export class DictionaryError extends Error {
  constructor(message, { status = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'DictionaryError';
    this.status = status;
  }
}

/** Normalize a stored/remote dictionary payload so every documented field exists. */
export function normalizeDictionaryInfo(raw) {
  const source = isPlainObject(raw) ? raw : {};
  const phonetics = Array.isArray(source.phonetics)
    ? source.phonetics
        .filter(isPlainObject)
        .map((item) => ({
          text: asString(item.text).trim(),
          audio: asString(item.audio).trim(),
          sourceUrl: asString(item.sourceUrl).trim(),
        }))
        .filter((item) => item.text || item.audio)
    : [];
  const meanings = Array.isArray(source.meanings)
    ? source.meanings
        .filter(isPlainObject)
        .map((meaning) => ({
          partOfSpeech: asString(meaning.partOfSpeech).trim(),
          definitions: Array.isArray(meaning.definitions)
            ? meaning.definitions
                .filter(isPlainObject)
                .map((definition) => ({
                  definition: asString(definition.definition).trim(),
                  example: asString(definition.example).trim(),
                  synonyms: uniqueStrings(arrayOfStrings(definition.synonyms)),
                  antonyms: uniqueStrings(arrayOfStrings(definition.antonyms)),
                }))
                .filter((definition) => definition.definition)
            : [],
          synonyms: uniqueStrings(arrayOfStrings(meaning.synonyms)),
          antonyms: uniqueStrings(arrayOfStrings(meaning.antonyms)),
        }))
        .filter((meaning) => meaning.partOfSpeech || meaning.definitions.length > 0)
    : [];
  const phonetic =
    asString(source.phonetic).trim() || phonetics.find((item) => item.text)?.text || '';
  return {
    word: asString(source.word).trim(),
    phonetic,
    phonetics,
    meanings,
    origin: asString(source.origin).trim(),
    sourceUrls: uniqueStrings(arrayOfStrings(source.sourceUrls)),
    synonyms: uniqueStrings(arrayOfStrings(source.synonyms)),
    antonyms: uniqueStrings(arrayOfStrings(source.antonyms)),
    related: uniqueStrings(arrayOfStrings(source.related)),
    chinese: normalizeChineseInfo(source.chinese),
    fetchedAt: isoOrNowString(source.fetchedAt),
    source: asString(source.source).trim() || 'dictionaryapi.dev',
  };
}

function isoOrNowString(value) {
  if (typeof value === 'string') {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  return nowIso();
}

export function normalizeDictionaryApiEntry(entry, term) {
  return normalizeDictionaryInfo({
    ...(isPlainObject(entry) ? entry : {}),
    word: asString(entry?.word).trim() || term,
    fetchedAt: nowIso(),
    source: 'dictionaryapi.dev',
  });
}

function synonymsFromDictionary(dictionary) {
  const out = [];
  for (const meaning of dictionary.meanings ?? []) {
    out.push(...(meaning.synonyms ?? []));
    for (const definition of meaning.definitions ?? []) out.push(...(definition.synonyms ?? []));
  }
  return out;
}

function antonymsFromDictionary(dictionary) {
  const out = [];
  for (const meaning of dictionary.meanings ?? []) {
    out.push(...(meaning.antonyms ?? []));
    for (const definition of meaning.definitions ?? []) out.push(...(definition.antonyms ?? []));
  }
  return out;
}

function mergeEnrichment(base, { synonyms = [], antonyms = [], related = [], datamuseOk = false }) {
  return {
    ...base,
    synonyms: uniqueStrings([...synonyms, ...synonymsFromDictionary(base)], {
      exclude: [base.word],
      limit: 30,
    }),
    antonyms: uniqueStrings([...antonyms, ...antonymsFromDictionary(base)], {
      exclude: [base.word],
      limit: 30,
    }),
    related: uniqueStrings(related, { exclude: [base.word], limit: 30 }),
    source: datamuseOk ? 'dictionaryapi.dev+datamuse' : 'dictionaryapi.dev',
  };
}

function cacheFileName(term) {
  const lower = term.toLowerCase();
  const slug = lower.replace(/[^a-z0-9\u4e00-\u9fa5-]+/g, '_').slice(0, 48) || 'word';
  const hash = createHash('sha1').update(lower).digest('hex').slice(0, 12);
  return `${slug}-${hash}.json`;
}

async function fetchDatamuse(fetchImpl, rel, term) {
  try {
    const response = await fetchImpl(`${DATAMUSE_BASE}?${rel}=${encodeURIComponent(term)}&max=20`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(DATAMUSE_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, words: [] };
    const payload = await response.json();
    if (!Array.isArray(payload)) return { ok: true, words: [] };
    return {
      ok: true,
      words: uniqueStrings(payload.map((item) => (isPlainObject(item) ? item.word : ''))),
    };
  } catch {
    return { ok: false, words: [] };
  }
}

/**
 * Creates a dictionary service backed by dictionaryapi.dev, enriched with Datamuse.
 * `fetchImpl` and `cacheDir` are injectable so tests never touch the network or user data.
 */
export function createDictionaryService({
  fetchImpl = globalThis.fetch,
  cacheDir = null,
  ttlMs = DICTIONARY_CACHE_TTL_MS,
  logger = console,
  now = () => Date.now(),
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('createDictionaryService 需要一个 fetch 实现');
  }

  async function readCache(term) {
    if (!cacheDir) return null;
    try {
      const raw = await fs.readFile(path.join(cacheDir, cacheFileName(term)), 'utf8');
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed) || !isPlainObject(parsed.data) || typeof parsed.cachedAt !== 'string') {
        return null;
      }
      const age = now() - Date.parse(parsed.cachedAt);
      if (!Number.isFinite(age) || age < 0 || age > ttlMs) return null;
      return normalizeDictionaryInfo(parsed.data);
    } catch {
      return null;
    }
  }

  async function writeCache(term, data) {
    if (!cacheDir) return;
    const file = path.join(cacheDir, cacheFileName(term));
    const tmp = `${file}.${process.pid}.${now()}.tmp`;
    try {
      await fs.mkdir(cacheDir, { recursive: true });
      await fs.writeFile(
        tmp,
        `${JSON.stringify({ cachedAt: new Date(now()).toISOString(), data }, null, 2)}\n`,
        'utf8',
      );
      await fs.rename(tmp, file);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      logger.warn?.('[vnote] 词典缓存写入失败：', error?.message ?? error);
    }
  }

  async function fetchBaseDictionary(term) {
    let response;
    try {
      response = await fetchImpl(`${DICTIONARY_API_BASE}${encodeURIComponent(term)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(DICTIONARY_TIMEOUT_MS),
      });
    } catch (error) {
      throw new DictionaryError('无法连接词典服务，请检查网络后重试。', { cause: error });
    }
    if (response.status === 404) {
      throw new DictionaryError(`没有找到「${term}」的词典释义，请检查拼写是否正确。`, {
        status: 404,
      });
    }
    if (!response.ok) {
      throw new DictionaryError(
        `词典服务暂时不可用（HTTP ${response.status}），请稍后重试。`,
        { status: response.status },
      );
    }
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new DictionaryError('词典服务返回了无法解析的数据。', { cause: error });
    }
    if (!Array.isArray(payload) || payload.length === 0) {
      throw new DictionaryError(`没有找到「${term}」的词典释义，请检查拼写是否正确。`, {
        status: 404,
      });
    }
    return normalizeDictionaryApiEntry(payload[0], term);
  }

  async function lookup(term) {
    const cleaned = String(term ?? '').trim();
    if (!cleaned) throw new DictionaryError('词条为空，无法查询词典。');
    const cached = await readCache(cleaned);
    if (cached) {
      // Self-heal a cache entry written while Youdao was temporarily unavailable.
      if (!cached.chinese) {
        const chinese = await lookupYoudaoChinese(cleaned, { fetchImpl });
        if (chinese) {
          const healed = { ...cached, chinese };
          await writeCache(cleaned, healed);
          return healed;
        }
      }
      return cached;
    }
    const base = await fetchBaseDictionary(cleaned);
    const [synonyms, antonyms, related, chinese] = await Promise.all([
      fetchDatamuse(fetchImpl, 'rel_syn', cleaned),
      fetchDatamuse(fetchImpl, 'rel_ant', cleaned),
      fetchDatamuse(fetchImpl, 'rel_trg', cleaned),
      // Youdao failures are tolerated: they must never fail enrich.
      lookupYoudaoChinese(cleaned, { fetchImpl }),
    ]);
    const merged = mergeEnrichment(base, {
      synonyms: synonyms.words,
      antonyms: antonyms.words,
      related: related.words,
      datamuseOk: synonyms.ok || antonyms.ok || related.ok,
    });
    const result = { ...merged, chinese: chinese ?? null };
    await writeCache(cleaned, result);
    return result;
  }

  return { lookup };
}
