import { ApiError } from '../errors';
import type { DictionaryDefinition, DictionaryInfo, DictionaryMeaning, PhoneticInfo } from '../types';
import { requestJson } from './http';

const DICTIONARY_API_BASE = 'https://api.dictionaryapi.dev/api/v2/entries/en/';
const DATAMUSE_BASE = 'https://api.datamuse.com/words';

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

function uniqueStrings(values: string[], exclude?: string): string[] {
  const seen = new Set<string>();
  const excluded = exclude?.toLowerCase();
  const output: string[] = [];
  for (const item of values) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (key === excluded || seen.has(key)) continue;
    seen.add(key);
    output.push(clean);
  }
  return output;
}

function normalizePhonetics(raw: unknown[]): PhoneticInfo[] {
  return raw
    .filter(isObject)
    .map((item) => ({
      text: asString(item.text).trim(),
      audio: asString(item.audio).trim(),
      sourceUrl: asString(item.sourceUrl).trim(),
    }))
    .filter((item) => item.text || item.audio);
}

function normalizeDefinitions(raw: unknown): DictionaryDefinition[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .map((item) => ({
      definition: asString(item.definition).trim(),
      example: asString(item.example).trim(),
      synonyms: uniqueStrings(stringArray(item.synonyms)),
      antonyms: uniqueStrings(stringArray(item.antonyms)),
    }))
    .filter((item) => item.definition);
}

function normalizeMeanings(raw: unknown): DictionaryMeaning[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .map((item) => ({
      partOfSpeech: asString(item.partOfSpeech).trim(),
      definitions: normalizeDefinitions(item.definitions),
      synonyms: uniqueStrings(stringArray(item.synonyms)),
      antonyms: uniqueStrings(stringArray(item.antonyms)),
    }))
    .filter((item) => item.partOfSpeech || item.definitions.length > 0);
}

function normalizeEntry(raw: unknown, term: string): DictionaryInfo {
  const source = isObject(raw) ? raw : {};
  const phonetics = normalizePhonetics(Array.isArray(source.phonetics) ? source.phonetics : []);
  const meanings = normalizeMeanings(source.meanings);
  return {
    word: asString(source.word).trim() || term,
    phonetic: asString(source.phonetic).trim() || phonetics.find((item) => item.text)?.text || '',
    phonetics,
    meanings,
    origin: asString(source.origin).trim(),
    sourceUrls: uniqueStrings(stringArray(source.sourceUrls)),
    synonyms: uniqueStrings(stringArray(source.synonyms)),
    antonyms: uniqueStrings(stringArray(source.antonyms)),
    related: [],
    chinese: null,
    fetchedAt: new Date().toISOString(),
    source: 'dictionaryapi.dev',
  };
}

function collectFromDictionary(
  dictionary: DictionaryInfo,
  key: 'synonyms' | 'antonyms',
): string[] {
  const values: string[] = [...dictionary[key]];
  for (const meaning of dictionary.meanings) {
    values.push(...meaning[key]);
    for (const definition of meaning.definitions) values.push(...definition[key]);
  }
  return values;
}

async function fetchDatamuse(rel: string, term: string): Promise<string[]> {
  try {
    const response = await requestJson<unknown>({
      url: `${DATAMUSE_BASE}?${rel}=${encodeURIComponent(term)}&max=20`,
      timeoutMs: 6_000,
    });
    if (response.status < 200 || response.status >= 300 || !Array.isArray(response.data)) return [];
    return uniqueStrings(
      response.data
        .filter(isObject)
        .map((item) => asString(item.word))
        .filter(Boolean),
    );
  } catch {
    return [];
  }
}

export async function lookupDictionary(term: string): Promise<DictionaryInfo> {
  const clean = term.trim();
  if (!clean) throw new ApiError('词条为空，无法查询词典。', 400, 'invalid_term');

  let response;
  try {
    response = await requestJson<unknown>({
      url: `${DICTIONARY_API_BASE}${encodeURIComponent(clean)}`,
      timeoutMs: 15_000,
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('无法连接词典服务，请检查网络后重试。', 0, 'dictionary_network');
  }

  if (response.status === 404) {
    throw new ApiError(
      `没有找到「${clean}」的词典释义，请检查拼写是否正确。`,
      404,
      'word_not_found',
    );
  }
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError(
      `词典服务暂时不可用（HTTP ${response.status}），请稍后重试。`,
      502,
      'dictionary_http',
    );
  }
  if (!Array.isArray(response.data) || response.data.length === 0) {
    throw new ApiError(
      `没有找到「${clean}」的词典释义，请检查拼写是否正确。`,
      404,
      'word_not_found',
    );
  }

  const base = normalizeEntry(response.data[0], clean);
  const [synonyms, antonyms, related] = await Promise.all([
    fetchDatamuse('rel_syn', clean),
    fetchDatamuse('rel_ant', clean),
    fetchDatamuse('rel_trg', clean),
  ]);

  const datamuseOk = synonyms.length + antonyms.length + related.length > 0;
  return {
    ...base,
    synonyms: uniqueStrings([...synonyms, ...collectFromDictionary(base, 'synonyms')], base.word).slice(0, 30),
    antonyms: uniqueStrings([...antonyms, ...collectFromDictionary(base, 'antonyms')], base.word).slice(0, 30),
    related: uniqueStrings(related, base.word).slice(0, 30),
    source: datamuseOk ? 'dictionaryapi.dev+datamuse' : 'dictionaryapi.dev',
  };
}
