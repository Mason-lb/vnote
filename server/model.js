import { newGroupId, newMessageId, newWordId } from './id.js';
import { normalizeDictionaryInfo } from './dictionary.js';
import { asText, isPlainObject, isoOrNow, nowIso, uniqueStrings } from './util.js';

export const MAX_CHAT_MESSAGES = 200;
export const WORD_STATUSES = ['learning', 'mastered'];
export const DICTIONARY_STATUSES = ['idle', 'loading', 'ready', 'error'];

export const DEFAULT_LLM = Object.freeze({
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-chat',
});

export function defaultSettings() {
  return { llm: { ...DEFAULT_LLM } };
}

export function normalizeSettings(raw) {
  const llm = isPlainObject(raw?.llm) ? raw.llm : {};
  const settings = defaultSettings();
  if (typeof llm.apiKey === 'string') settings.llm.apiKey = llm.apiKey;
  if (typeof llm.baseUrl === 'string' && llm.baseUrl.trim()) {
    settings.llm.baseUrl = llm.baseUrl.trim();
  }
  if (typeof llm.model === 'string' && llm.model.trim()) {
    settings.llm.model = llm.model.trim();
  }
  return settings;
}

export function normalizeGroup(raw) {
  if (!isPlainObject(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newGroupId(),
    name,
    createdAt: isoOrNow(raw.createdAt),
  };
}

export function normalizeChatMessage(raw) {
  if (!isPlainObject(raw)) return null;
  const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : null;
  const content = asText(raw.content);
  if (!role || (role === 'user' && !content.trim())) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newMessageId(),
    role,
    content,
    at: isoOrNow(raw.at),
  };
}

export function normalizeWord(raw) {
  if (!isPlainObject(raw)) return null;
  const status = raw.status === 'mastered' ? 'mastered' : 'learning';
  let dictionaryStatus = DICTIONARY_STATUSES.includes(raw.dictionaryStatus)
    ? raw.dictionaryStatus
    : raw.dictionary
      ? 'ready'
      : 'idle';
  let dictionaryError = asText(raw.dictionaryError).trim();
  const dictionary =
    isPlainObject(raw.dictionary) && Object.keys(raw.dictionary).length > 0
      ? normalizeDictionaryInfo(raw.dictionary)
      : null;
  if (dictionaryStatus === 'ready' && !dictionary) dictionaryStatus = 'idle';
  if (dictionaryStatus === 'loading') {
    // A persisted "loading" state means the process stopped mid-fetch.
    dictionaryStatus = 'error';
    dictionaryError = dictionaryError || '上次词典查询没有完成，请重试。';
  }
  if (dictionaryStatus === 'error' && !dictionaryError) {
    dictionaryError = '词典查询失败，请重试。';
  }
  const createdAt = isoOrNow(raw.createdAt);
  const chat = Array.isArray(raw.chat)
    ? raw.chat
        .map(normalizeChatMessage)
        .filter(Boolean)
        .slice(-MAX_CHAT_MESSAGES)
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newWordId(),
    term: asText(raw.term).trim(),
    status,
    groupIds: uniqueStrings(
      Array.isArray(raw.groupIds) ? raw.groupIds : [],
    ),
    note: asText(raw.note),
    context: asText(raw.context),
    dictionaryStatus,
    dictionaryError,
    dictionary,
    chat,
    createdAt,
    updatedAt: isoOrNow(raw.updatedAt ?? raw.createdAt),
    masteredAt:
      status === 'mastered'
        ? isoOrNow(raw.masteredAt ?? createdAt)
        : null,
  };
}

export function normalizeState(raw) {
  if (!isPlainObject(raw)) return null;
  const groups = [];
  const seenGroupNames = new Set();
  for (const item of Array.isArray(raw.groups) ? raw.groups : []) {
    const group = normalizeGroup(item);
    if (!group) continue;
    const key = group.name.toLowerCase();
    if (seenGroupNames.has(key)) continue;
    seenGroupNames.add(key);
    groups.push(group);
  }
  const knownGroupIds = new Set(groups.map((group) => group.id));

  const words = [];
  const seenWordIds = new Set();
  for (const item of Array.isArray(raw.words) ? raw.words : []) {
    const word = normalizeWord(item);
    if (!word || !word.term) continue;
    if (seenWordIds.has(word.id)) word.id = newWordId();
    seenWordIds.add(word.id);
    word.groupIds = word.groupIds.filter((id) => knownGroupIds.has(id));
    words.push(word);
  }

  return {
    version: 1,
    createdAt: isoOrNow(raw.createdAt),
    groups,
    words,
    settings: normalizeSettings(raw.settings),
  };
}

export function emptyState() {
  return {
    version: 1,
    createdAt: nowIso(),
    groups: [],
    words: [],
    settings: defaultSettings(),
  };
}

export function createWord({ term, groupIds = [], note = '', context = '' }) {
  const timestamp = nowIso();
  return {
    id: newWordId(),
    term: String(term).trim(),
    status: 'learning',
    groupIds: uniqueStrings(groupIds),
    note: asText(note),
    context: asText(context),
    dictionaryStatus: 'idle',
    dictionaryError: '',
    dictionary: null,
    chat: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    masteredAt: null,
  };
}

export function appendChatMessage(word, message) {
  word.chat.push(message);
  if (word.chat.length > MAX_CHAT_MESSAGES) {
    word.chat = word.chat.slice(-MAX_CHAT_MESSAGES);
  }
}

export function touchWord(word, timestamp = nowIso()) {
  word.updatedAt = timestamp;
}

export function sanitizeGroupIds(input, groups) {
  if (!Array.isArray(input)) return [];
  const known = new Set(groups.map((group) => group.id));
  const out = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (id && known.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

export function findWordById(state, id) {
  return state.words.find((word) => word.id === id) ?? null;
}

export function findWordByTerm(state, term) {
  const key = String(term ?? '').trim().toLowerCase();
  if (!key) return null;
  return state.words.find((word) => word.term.trim().toLowerCase() === key) ?? null;
}

export function findGroupById(state, id) {
  return state.groups.find((group) => group.id === id) ?? null;
}
