import { ApiError } from '../errors';
import type {
  ChatStreamOptions,
  CreateWordInput,
  SettingsInput,
  UpdateWordInput,
  VnoteApi,
} from '../apiTypes';
import type {
  AppSettings,
  AppState,
  ChatMessage,
  Counts,
  DictionaryInfo,
  ImportResult,
  LearningBackup,
  LibraryGroup,
  TranslateResult,
  WordDetail,
  WordStatus,
  WordSummary,
} from '../types';
import { lookupDictionary } from './dictionary';
import { lookupChineseWithFallback } from './chinese';
import { translateText } from './translate';
import { completeChat } from './llm';
import { buildChatMessages } from './prompt';
import { loadStoredState, persistStoredState, requestPersistentStorage } from './storage';
import { createLearningBackup } from '../backup';

const MAX_CHAT_MESSAGES = 200;
const WORD_STATUSES: WordStatus[] = ['learning', 'mastered'];
const DEFAULT_SETTINGS: LocalSettings = {
  llm: {
    apiKey: '',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
  },
};

interface LocalSettings {
  llm: {
    apiKey: string;
    baseUrl: string;
    model: string;
  };
}

interface LocalWord {
  id: string;
  term: string;
  status: WordStatus;
  groupIds: string[];
  note: string;
  context: string;
  dictionaryStatus: 'idle' | 'loading' | 'ready' | 'error';
  dictionaryError: string;
  dictionary: DictionaryInfo | null;
  chat: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  masteredAt: string | null;
}

interface LocalState {
  version: 1;
  createdAt: string;
  groups: LibraryGroup[];
  words: LocalWord[];
  settings: LocalSettings;
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${raw.slice(0, 20)}`;
}

function clone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()))];
}

function defaultState(): LocalState {
  return {
    version: 1,
    createdAt: nowIso(),
    groups: [],
    words: [],
    settings: clone(DEFAULT_SETTINGS),
  };
}

function normalizeChatMessage(raw: unknown): ChatMessage | null {
  if (!isObject(raw)) return null;
  const role = raw.role === 'user' || raw.role === 'assistant' ? raw.role : null;
  const content = asText(raw.content);
  if (!role || !content.trim()) return null;
  return {
    id: asText(raw.id) || newId('msg'),
    role,
    content,
    at: asText(raw.at) || nowIso(),
  };
}

function normalizeWord(raw: unknown): LocalWord | null {
  if (!isObject(raw) || !asText(raw.term).trim()) return null;
  const status: WordStatus = raw.status === 'mastered' ? 'mastered' : 'learning';
  let dictionaryStatus = ['idle', 'loading', 'ready', 'error'].includes(asText(raw.dictionaryStatus))
    ? (asText(raw.dictionaryStatus) as LocalWord['dictionaryStatus'])
    : 'idle';
  const dictionary = isObject(raw.dictionary)
    ? (raw.dictionary as unknown as DictionaryInfo)
    : null;
  if (dictionaryStatus === 'ready' && !dictionary) dictionaryStatus = 'idle';
  if (dictionaryStatus === 'loading') dictionaryStatus = 'error';
  const createdAt = asText(raw.createdAt) || nowIso();
  return {
    id: asText(raw.id) || newId('wrd'),
    term: asText(raw.term).trim(),
    status,
    groupIds: uniqueStrings(Array.isArray(raw.groupIds) ? raw.groupIds.filter((id): id is string => typeof id === 'string') : []),
    note: asText(raw.note),
    context: asText(raw.context),
    dictionaryStatus,
    dictionaryError: asText(raw.dictionaryError),
    dictionary,
    chat: Array.isArray(raw.chat)
      ? raw.chat.map(normalizeChatMessage).filter((message): message is ChatMessage => Boolean(message)).slice(-MAX_CHAT_MESSAGES)
      : [],
    createdAt,
    updatedAt: asText(raw.updatedAt) || createdAt,
    masteredAt: status === 'mastered' ? asText(raw.masteredAt) || createdAt : null,
  };
}

function normalizeState(raw: unknown): LocalState {
  if (!isObject(raw) || !Array.isArray(raw.groups) || !Array.isArray(raw.words)) {
    return defaultState();
  }
  const groups: LibraryGroup[] = [];
  const names = new Set<string>();
  for (const item of raw.groups) {
    if (!isObject(item)) continue;
    const name = asText(item.name).trim();
    if (!name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    groups.push({
      id: asText(item.id) || newId('grp'),
      name: name.slice(0, 24),
      createdAt: asText(item.createdAt) || nowIso(),
    });
  }
  const groupIds = new Set(groups.map((group) => group.id));
  const words: LocalWord[] = [];
  const wordIds = new Set<string>();
  for (const item of raw.words) {
    const word = normalizeWord(item);
    if (!word || wordIds.has(word.id)) continue;
    wordIds.add(word.id);
    word.groupIds = word.groupIds.filter((id) => groupIds.has(id));
    words.push(word);
  }
  return {
    version: 1,
    createdAt: asText(raw.createdAt) || nowIso(),
    groups,
    words,
    settings: normalizeSettings(raw.settings),
  };
}

function normalizeSettings(raw: unknown): LocalSettings {
  const settings = clone(DEFAULT_SETTINGS);
  if (!isObject(raw) || !isObject(raw.llm)) return settings;
  const llm = raw.llm;
  if (typeof llm.apiKey === 'string') settings.llm.apiKey = llm.apiKey.trim();
  if (typeof llm.baseUrl === 'string' && llm.baseUrl.trim()) {
    settings.llm.baseUrl = llm.baseUrl.trim();
  }
  if (typeof llm.model === 'string' && llm.model.trim()) settings.llm.model = llm.model.trim();
  return settings;
}

function maskSettings(settings: LocalSettings): AppSettings {
  return {
    llm: {
      baseUrl: settings.llm.baseUrl,
      model: settings.llm.model,
      hasApiKey: Boolean(settings.llm.apiKey.trim()),
      apiKeySource: settings.llm.apiKey.trim() ? 'settings' : 'none',
    },
  };
}

function preferredPhonetic(word: LocalWord): string {
  if (!word.dictionary) return '';
  return (
    word.dictionary.phonetic ||
    word.dictionary.phonetics.find((item) => item.text)?.text ||
    ''
  );
}

function wordPreview(word: LocalWord): string {
  for (const meaning of word.dictionary?.meanings ?? []) {
    for (const definition of meaning.definitions) {
      const text = definition.definition.replace(/\s+/g, ' ').trim();
      if (text) return text.slice(0, 160);
    }
  }
  return '';
}

function toSummary(word: LocalWord): WordSummary {
  return {
    id: word.id,
    term: word.term,
    status: word.status,
    groupIds: [...word.groupIds],
    phonetic: preferredPhonetic(word),
    preview: wordPreview(word),
    notePreview: word.note.replace(/\s+/g, ' ').trim().slice(0, 80),
    hasDictionary: Boolean(word.dictionary),
    hasChat: word.chat.length > 0,
    createdAt: word.createdAt,
    updatedAt: word.updatedAt,
    masteredAt: word.masteredAt,
  };
}

function toDetail(word: LocalWord): WordDetail {
  return {
    ...toSummary(word),
    note: word.note,
    context: word.context,
    dictionaryStatus: word.dictionaryStatus,
    dictionaryError: word.dictionaryError,
    dictionary: word.dictionary ? clone(word.dictionary) : null,
    chat: clone(word.chat),
  };
}

function buildCounts(groups: LibraryGroup[], words: LocalWord[]): Counts {
  const counts: Counts = { all: words.length, inbox: 0, done: 0, groups: {} };
  for (const group of groups) counts.groups[group.id] = { inbox: 0, done: 0 };
  for (const word of words) {
    const mastered = word.status === 'mastered';
    if (mastered) counts.done += 1;
    else counts.inbox += 1;
    for (const groupId of word.groupIds) {
      const bucket = counts.groups[groupId];
      if (!bucket) continue;
      if (mastered) bucket.done += 1;
      else bucket.inbox += 1;
    }
  }
  return counts;
}

function findWord(state: LocalState, id: string): LocalWord | null {
  return state.words.find((word) => word.id === id) ?? null;
}

function requireWord(state: LocalState, id: string): LocalWord {
  const word = findWord(state, id);
  if (!word) throw new ApiError('词条不存在', 404, 'not_found');
  return word;
}

function findWordByTerm(state: LocalState, term: string): LocalWord | null {
  const key = term.trim().toLowerCase();
  return state.words.find((word) => word.term.toLowerCase() === key) ?? null;
}

function sanitizeGroupIds(input: unknown, state: LocalState): string[] {
  if (!Array.isArray(input)) return [];
  const known = new Set(state.groups.map((group) => group.id));
  return uniqueStrings(input.filter((id): id is string => typeof id === 'string')).filter((id) =>
    known.has(id),
  );
}

function validateTerm(term: unknown): string {
  if (typeof term !== 'string') throw new ApiError('单词不能为空', 400, 'invalid_term');
  const clean = term.trim();
  if (!clean) throw new ApiError('单词不能为空', 400, 'invalid_term');
  if (Array.from(clean).length > 80) {
    throw new ApiError('单词太长了，最多 80 个字符', 400, 'invalid_term');
  }
  return clean;
}

function validateGroupName(name: unknown): string {
  if (typeof name !== 'string') throw new ApiError('词库名称不能为空', 400, 'invalid_name');
  const clean = name.trim();
  if (!clean) throw new ApiError('词库名称不能为空', 400, 'invalid_name');
  if (Array.from(clean).length > 24) {
    throw new ApiError('词库名称最多 24 个字符', 400, 'invalid_name');
  }
  return clean;
}

function appendNote(current: string, extra: string): string {
  if (!extra) return current;
  if (current.includes(extra)) return current;
  return current ? `${current}\n\n${extra}` : extra;
}

function appendChat(word: LocalWord, message: ChatMessage): void {
  word.chat.push(message);
  if (word.chat.length > MAX_CHAT_MESSAGES) {
    word.chat = word.chat.slice(-MAX_CHAT_MESSAGES);
  }
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

class LocalApi implements VnoteApi {
  private data: LocalState | null = null;
  private initPromise: Promise<LocalState> | null = null;
  private taskQueue: Promise<unknown> = Promise.resolve();
  private writeQueue: Promise<void> = Promise.resolve();

  private async ensureState(): Promise<LocalState> {
    if (this.data) return this.data;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const raw = await loadStoredState();
        this.data = normalizeState(raw);
        await requestPersistentStorage();
        if (!raw) await persistStoredState(this.data);
        return this.data;
      })().catch((error) => {
        this.initPromise = null;
        throw new ApiError(
          '无法读取本地数据，请重新打开 App 试试。',
          0,
          'storage_error',
          error,
        );
      });
    }
    return this.initPromise;
  }

  private save(): Promise<void> {
    const run = async () => {
      const state = await this.ensureState();
      await persistStoredState(clone(state));
    };
    this.writeQueue = this.writeQueue.then(run, run);
    return this.writeQueue;
  }

  private mutate<T>(fn: (state: LocalState) => T): Promise<T> {
    const run = async () => {
      const state = await this.ensureState();
      const result = fn(state);
      await this.save();
      return result;
    };
    const task = this.taskQueue.then(run, run);
    this.taskQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  async state(): Promise<AppState> {
    const state = await this.ensureState();
    const words = [...state.words].sort((a, b) => {
      const byCreated = b.createdAt.localeCompare(a.createdAt);
      return byCreated !== 0 ? byCreated : a.id.localeCompare(b.id);
    });
    return {
      groups: clone(state.groups),
      words: words.map(toSummary),
      counts: buildCounts(state.groups, state.words),
      settings: maskSettings(state.settings),
    };
  }

  async createGroup(name: string): Promise<LibraryGroup> {
    return this.mutate((state) => {
      const clean = validateGroupName(name);
      if (state.groups.some((group) => group.name.toLowerCase() === clean.toLowerCase())) {
        throw new ApiError('已存在同名词库', 409, 'group_exists');
      }
      const group: LibraryGroup = {
        id: newId('grp'),
        name: clean,
        createdAt: nowIso(),
      };
      state.groups.push(group);
      return clone(group);
    });
  }

  async renameGroup(id: string, name: string): Promise<LibraryGroup> {
    return this.mutate((state) => {
      const group = state.groups.find((item) => item.id === id);
      if (!group) throw new ApiError('词库不存在', 404, 'not_found');
      const clean = validateGroupName(name);
      const collision = state.groups.find(
        (item) => item.id !== id && item.name.toLowerCase() === clean.toLowerCase(),
      );
      if (collision) throw new ApiError('已存在同名词库', 409, 'group_exists');
      group.name = clean;
      return clone(group);
    });
  }

  async deleteGroup(id: string): Promise<{ ok: boolean }> {
    return this.mutate((state) => {
      const index = state.groups.findIndex((group) => group.id === id);
      if (index === -1) throw new ApiError('词库不存在', 404, 'not_found');
      state.groups.splice(index, 1);
      for (const word of state.words) {
        if (word.groupIds.includes(id)) {
          word.groupIds = word.groupIds.filter((groupId) => groupId !== id);
          word.updatedAt = nowIso();
        }
      }
      return { ok: true };
    });
  }

  async createWord(input: CreateWordInput): Promise<{ word: WordDetail; created: boolean }> {
    return this.mutate((state) => {
      const term = validateTerm(input.term);
      const groupIds = sanitizeGroupIds(input.groupIds ?? [], state);
      const existing = findWordByTerm(state, term);
      if (existing) {
        let changed = false;
        const merged = [...existing.groupIds];
        for (const groupId of groupIds) {
          if (!merged.includes(groupId)) {
            merged.push(groupId);
            changed = true;
          }
        }
        if (changed) existing.groupIds = merged;
        const extraNote = asText(input.note).trim();
        if (extraNote) {
          const next = appendNote(existing.note, extraNote);
          if (next !== existing.note) {
            existing.note = next;
            changed = true;
          }
        }
        const extraContext = asText(input.context).trim();
        if (extraContext) {
          const next = appendNote(existing.context, extraContext);
          if (next !== existing.context) {
            existing.context = next;
            changed = true;
          }
        }
        if (changed) existing.updatedAt = nowIso();
        return { word: toDetail(existing), created: false };
      }

      const timestamp = nowIso();
      const word: LocalWord = {
        id: newId('wrd'),
        term,
        status: 'learning',
        groupIds,
        note: asText(input.note),
        context: asText(input.context),
        dictionaryStatus: 'idle',
        dictionaryError: '',
        dictionary: null,
        chat: [],
        createdAt: timestamp,
        updatedAt: timestamp,
        masteredAt: null,
      };
      state.words.push(word);
      return { word: toDetail(word), created: true };
    });
  }

  async getWord(id: string): Promise<WordDetail> {
    const state = await this.ensureState();
    return toDetail(requireWord(state, id));
  }

  async updateWord(id: string, input: UpdateWordInput): Promise<WordDetail> {
    return this.mutate((state) => {
      const word = requireWord(state, id);
      let changed = false;

      if (input.term !== undefined) {
        const term = validateTerm(input.term);
        const collision = findWordByTerm(state, term);
        if (collision && collision.id !== word.id) {
          throw new ApiError('已存在同名词条', 409, 'term_exists');
        }
        if (word.term !== term) {
          word.term = term;
          changed = true;
        }
      }
      if (input.note !== undefined) {
        if (typeof input.note !== 'string') throw new ApiError('笔记格式不正确', 400, 'invalid_note');
        if (word.note !== input.note) {
          word.note = input.note;
          changed = true;
        }
      }
      if (input.context !== undefined) {
        if (typeof input.context !== 'string') {
          throw new ApiError('语境格式不正确', 400, 'invalid_context');
        }
        if (word.context !== input.context) {
          word.context = input.context;
          changed = true;
        }
      }
      if (input.groupIds !== undefined) {
        const groupIds = sanitizeGroupIds(input.groupIds, state);
        if (
          groupIds.length !== word.groupIds.length ||
          groupIds.some((groupId, index) => word.groupIds[index] !== groupId)
        ) {
          word.groupIds = groupIds;
          changed = true;
        }
      }
      if (input.status !== undefined) {
        if (!WORD_STATUSES.includes(input.status)) {
          throw new ApiError('status 只能是 learning 或 mastered', 400, 'invalid_status');
        }
        if (word.status !== input.status) {
          word.status = input.status;
          word.masteredAt = input.status === 'mastered' ? nowIso() : null;
          changed = true;
        }
      }
      if (changed) word.updatedAt = nowIso();
      return toDetail(word);
    });
  }

  async deleteWord(id: string): Promise<{ ok: boolean }> {
    return this.mutate((state) => {
      const index = state.words.findIndex((word) => word.id === id);
      if (index === -1) throw new ApiError('词条不存在', 404, 'not_found');
      state.words.splice(index, 1);
      return { ok: true };
    });
  }

  async clearChat(id: string): Promise<WordDetail> {
    return this.mutate((state) => {
      const word = requireWord(state, id);
      if (word.chat.length > 0) {
        word.chat = [];
        word.updatedAt = nowIso();
      }
      return toDetail(word);
    });
  }

  async enrichWord(id: string): Promise<{ word: WordDetail }> {
    const state = await this.ensureState();
    const target = requireWord(state, id);
    const term = target.term;

    await this.mutate((current) => {
      const word = requireWord(current, id);
      word.dictionaryStatus = 'loading';
      word.dictionaryError = '';
    });

    try {
      const chinesePromise = lookupChineseWithFallback(term, state.settings.llm).catch(() => null);
      const dictionary = await lookupDictionary(term);
      dictionary.chinese = await chinesePromise;
      const detail = await this.mutate((current) => {
        const word = requireWord(current, id);
        word.dictionary = dictionary;
        word.dictionaryStatus = 'ready';
        word.dictionaryError = '';
        word.updatedAt = nowIso();
        return toDetail(word);
      });
      return { word: detail };
    } catch (error) {
      const message = messageOf(error, '词典查询失败，请稍后重试。');
      const code = error instanceof ApiError ? error.code : 'dictionary_error';
      const detail = await this.mutate((current) => {
        const word = findWord(current, id);
        if (!word) return null;
        word.dictionaryStatus = 'error';
        word.dictionaryError = message;
        word.updatedAt = nowIso();
        return toDetail(word);
      });
      if (!detail) throw new ApiError('词条已被删除', 404, 'not_found');
      throw new ApiError(message, 502, code, { word: detail });
    }
  }

  async exportData(): Promise<LearningBackup> {
    const state = await this.ensureState();
    return createLearningBackup(
      clone(state.groups),
      state.words.map((word) => ({
        ...toDetail(word),
        chat: clone(word.chat),
      })),
    );
  }

  async importData(backup: LearningBackup): Promise<ImportResult> {
    return this.mutate((state) => {
      const normalized = normalizeState({
        groups: backup.groups,
        words: backup.words,
        createdAt: state.createdAt,
        settings: state.settings,
      });
      state.groups = normalized.groups;
      state.words = normalized.words;
      return { ok: true, groups: state.groups.length, words: state.words.length };
    });
  }

  async updateSettings(input: SettingsInput): Promise<AppSettings> {
    return this.mutate((state) => {
      const patch = input?.llm ?? {};
      if (patch.baseUrl !== undefined) {
        if (typeof patch.baseUrl !== 'string') {
          throw new ApiError('baseUrl 必须是字符串', 400, 'invalid_base_url');
        }
        const baseUrl = patch.baseUrl.trim();
        if (!baseUrl) throw new ApiError('baseUrl 不能为空', 400, 'invalid_base_url');
        if (!/^https?:\/\//i.test(baseUrl)) {
          throw new ApiError('baseUrl 必须以 http:// 或 https:// 开头', 400, 'invalid_base_url');
        }
        try {
          new URL(baseUrl);
        } catch {
          throw new ApiError('baseUrl 不是有效的 URL', 400, 'invalid_base_url');
        }
        state.settings.llm.baseUrl = baseUrl;
      }
      if (patch.model !== undefined) {
        if (typeof patch.model !== 'string') {
          throw new ApiError('model 必须是字符串', 400, 'invalid_model');
        }
        const model = patch.model.trim();
        if (!model) throw new ApiError('模型名称不能为空', 400, 'invalid_model');
        state.settings.llm.model = model;
      }
      if (patch.clearApiKey === true) {
        state.settings.llm.apiKey = '';
      } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
        state.settings.llm.apiKey = patch.apiKey.trim();
      }
      return maskSettings(state.settings);
    });
  }

  async translate(text: string): Promise<TranslateResult> {
    const state = await this.ensureState();
    return translateText(text, state.settings.llm);
  }

  async streamChat(
    wordId: string,
    message: string,
    options: ChatStreamOptions,
  ): Promise<void> {
    const state = await this.ensureState();
    const word = requireWord(state, wordId);
    const clean = message.trim();
    if (!clean) throw new ApiError('消息不能为空', 400, 'invalid_message');
    if (Array.from(clean).length > 4000) {
      throw new ApiError('消息过长，最多 4000 个字符', 400, 'invalid_message');
    }
    if (!state.settings.llm.apiKey.trim()) {
      throw new ApiError(
        '还没有配置 DeepSeek API Key，请先在设置中填写。',
        400,
        'missing_api_key',
      );
    }
    if (options.signal?.aborted) throw new DOMException('请求已取消', 'AbortError');

    const priorMessages = word.chat.slice(-20).map((item) => clone(item));
    const userMessage: ChatMessage = {
      id: newId('msg'),
      role: 'user',
      content: clean,
      at: nowIso(),
    };
    await this.mutate((current) => {
      const target = requireWord(current, wordId);
      appendChat(target, userMessage);
      target.updatedAt = nowIso();
    });
    options.onEvent({ type: 'start', userMessage: clone(userMessage) });

    try {
      const messages = buildChatMessages({
        word: {
          term: word.term,
          note: word.note,
          context: word.context,
          dictionary: word.dictionary,
        },
        priorMessages,
        userMessage: clean,
      });
      const content = await completeChat({
        config: state.settings.llm,
        messages,
        signal: options.signal,
      });
      if (options.signal?.aborted) throw new DOMException('请求已取消', 'AbortError');

      const assistantMessage: ChatMessage = {
        id: newId('msg'),
        role: 'assistant',
        content,
        at: nowIso(),
      };
      await this.mutate((current) => {
        const target = requireWord(current, wordId);
        appendChat(target, assistantMessage);
        target.updatedAt = nowIso();
      });
      options.onEvent({ type: 'delta', content });
      options.onEvent({ type: 'done', message: clone(assistantMessage) });
    } catch (error) {
      if (isAbortError(error)) throw error;
      options.onEvent({
        type: 'error',
        error: messageOf(error, '这次对话没有成功，请稍后重试。'),
      });
    }
  }
}

export function createLocalApi(): VnoteApi {
  return new LocalApi();
}
