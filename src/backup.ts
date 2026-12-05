import { isNativeApp } from './platform';
import type {
  ChatMessage,
  DictionaryInfo,
  LearningBackup,
  LearningBackupCounts,
  LearningWord,
  LibraryGroup,
  WordStatus,
} from './types';
import { APP_VERSION } from './version';

const FORMAT = 'vnote.learning';
const FORMAT_VERSION = 1;
const MAX_WORDS = 10_000;
const MAX_GROUPS = 1_000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

export interface MergeSummary {
  newWords: number;
  mergedWords: number;
  newGroups: number;
  totalWords: number;
  totalGroups: number;
}

export interface BackupPreview {
  fileName: string;
  merged: LearningBackup;
  summary: MergeSummary;
}

function newId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${raw.slice(0, 20)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim()))];
}

function safeIso(value: unknown, fallback = nowIso()): string {
  const text = asText(value);
  return text && !Number.isNaN(Date.parse(text)) ? text : fallback;
}

function normalizeChat(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .map((message) => {
      const role: ChatMessage['role'] | null =
        message.role === 'user' || message.role === 'assistant' ? message.role : null;
      const content = asText(message.content);
      if (!role || !content.trim()) return null;
      return {
        id: asText(message.id) || newId('msg'),
        role,
        content,
        at: safeIso(message.at),
      };
    })
    .filter((message): message is ChatMessage => Boolean(message))
    .slice(-200);
}

function normalizeImportedWord(raw: unknown, knownGroupIds: Set<string>): LearningWord | null {
  if (!isObject(raw)) return null;
  const term = asText(raw.term).trim();
  if (!term) return null;
  const status: WordStatus = raw.status === 'mastered' ? 'mastered' : 'learning';
  const dictionary = isObject(raw.dictionary) ? (raw.dictionary as unknown as DictionaryInfo) : null;
  const dictionaryStatus = dictionary
    ? 'ready'
    : raw.dictionaryStatus === 'error'
      ? 'error'
      : 'idle';
  return {
    id: asText(raw.id) || newId('wrd'),
    term,
    status,
    groupIds: uniqueStrings(
      Array.isArray(raw.groupIds)
        ? raw.groupIds.filter((id): id is string => typeof id === 'string' && knownGroupIds.has(id))
        : [],
    ),
    note: asText(raw.note),
    context: asText(raw.context),
    dictionaryStatus,
    dictionaryError: asText(raw.dictionaryError),
    dictionary,
    chat: normalizeChat(raw.chat),
    createdAt: safeIso(raw.createdAt),
    updatedAt: safeIso(raw.updatedAt ?? raw.createdAt),
    masteredAt: status === 'mastered' ? safeIso(raw.masteredAt ?? raw.createdAt) : null,
  };
}

export function buildCounts(groups: LibraryGroup[], words: LearningWord[]): LearningBackupCounts {
  return {
    groups: groups.length,
    words: words.length,
    mastered: words.filter((word) => word.status === 'mastered').length,
    notes: words.filter((word) => Boolean(word.note.trim())).length,
    chats: words.filter((word) => word.chat.length > 0).length,
  };
}

export function createLearningBackup(
  groups: LibraryGroup[],
  words: LearningWord[],
): LearningBackup {
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowIso(),
    createdAt: nowIso(),
    counts: buildCounts(groups, words),
    groups: groups.map((group) => ({ ...group })),
    words: words.map((word) => ({
      ...word,
      groupIds: [...word.groupIds],
      chat: word.chat.map((message) => ({ ...message })),
    })),
  };
}

export function parseLearningBackup(raw: unknown): LearningBackup {
  if (!isObject(raw)) throw new Error('文件内容不是有效的 JSON 对象。');
  if (raw.format !== undefined && raw.format !== FORMAT) {
    throw new Error('这不是 vnote 学习记录文件。');
  }
  const rawVersion = raw.formatVersion ?? raw.version ?? FORMAT_VERSION;
  const formatVersion = Number(rawVersion);
  if (!Number.isFinite(formatVersion) || formatVersion < 1) {
    throw new Error('学习记录格式版本无效。');
  }
  if (formatVersion > FORMAT_VERSION) {
    throw new Error('这个文件来自更新版本的 vnote，请先更新 App。');
  }
  if (!Array.isArray(raw.groups) || !Array.isArray(raw.words)) {
    throw new Error('文件缺少 groups 或 words 数据。');
  }
  if (raw.words.length > MAX_WORDS) throw new Error(`一次最多导入 ${MAX_WORDS} 个单词。`);
  if (raw.groups.length > MAX_GROUPS) throw new Error(`一次最多导入 ${MAX_GROUPS} 个词库。`);

  const groups: LibraryGroup[] = [];
  const seenGroupNames = new Set<string>();
  for (const item of raw.groups) {
    if (!isObject(item)) continue;
    const name = asText(item.name).trim().slice(0, 24);
    if (!name || seenGroupNames.has(name.toLowerCase())) continue;
    seenGroupNames.add(name.toLowerCase());
    groups.push({
      id: asText(item.id) || newId('grp'),
      name,
      createdAt: safeIso(item.createdAt),
    });
  }

  const knownGroupIds = new Set(groups.map((group) => group.id));
  const words: LearningWord[] = [];
  const seenWordIds = new Set<string>();
  for (const item of raw.words) {
    const word = normalizeImportedWord(item, knownGroupIds);
    if (!word) continue;
    if (seenWordIds.has(word.id)) word.id = newId('wrd');
    seenWordIds.add(word.id);
    words.push(word);
  }

  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: asText(raw.appVersion) || 'unknown',
    exportedAt: safeIso(raw.exportedAt),
    createdAt: safeIso(raw.createdAt),
    counts: buildCounts(groups, words),
    groups,
    words,
  };
}

export async function readLearningBackupFile(file: File): Promise<LearningBackup> {
  if (file.size > MAX_FILE_BYTES) throw new Error('文件太大，请选择 20MB 以内的学习记录。');
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    throw new Error('无法读取文件，请确认它是 vnote 导出的 JSON 学习记录。');
  }
  return parseLearningBackup(parsed);
}

function mergeText(current: string, incoming: string): string {
  const left = current.trim();
  const right = incoming.trim();
  if (!left) return right;
  if (!right) return left;
  if (left.includes(right)) return current;
  if (right.includes(left)) return incoming;
  return `${current.trimEnd()}\n\n${incoming.trim()}`;
}

function mergeChat(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const merged = [...current];
  const seen = new Set(merged.map((message) => `${message.role}|${message.content.trim()}|${message.at}`));
  for (const message of incoming) {
    const key = `${message.role}|${message.content.trim()}|${message.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...message });
  }
  return merged.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-200);
}

function mergeDictionary(
  current: DictionaryInfo | null,
  incoming: DictionaryInfo | null,
): DictionaryInfo | null {
  if (!current) return incoming;
  if (!incoming) return current;
  if (!current.chinese && incoming.chinese) {
    return { ...current, chinese: incoming.chinese };
  }
  return current;
}

/** Merge an imported backup into the current one, keeping terms unique by spelling. */
export function mergeLearningBackups(
  current: LearningBackup,
  incoming: LearningBackup,
): { merged: LearningBackup; summary: MergeSummary } {
  const groups: LibraryGroup[] = current.groups.map((group) => ({ ...group }));
  const groupsByName = new Map(groups.map((group) => [group.name.toLowerCase(), group]));
  const groupIdMap = new Map<string, string>();
  let newGroups = 0;

  for (const incomingGroup of incoming.groups) {
    const key = incomingGroup.name.trim().toLowerCase();
    let target = groupsByName.get(key);
    if (!target) {
      target = {
        id: newId('grp'),
        name: incomingGroup.name.trim().slice(0, 24),
        createdAt: incomingGroup.createdAt,
      };
      groups.push(target);
      groupsByName.set(key, target);
      newGroups += 1;
    }
    if (incomingGroup.id) groupIdMap.set(incomingGroup.id, target.id);
  }

  const words: LearningWord[] = current.words.map((word) => ({
    ...word,
    groupIds: [...word.groupIds],
    chat: word.chat.map((message) => ({ ...message })),
  }));
  const wordsByTerm = new Map(words.map((word) => [word.term.toLowerCase(), word]));
  let newWords = 0;
  let mergedWords = 0;

  for (const incomingWord of incoming.words) {
    const termKey = incomingWord.term.trim().toLowerCase();
    const incomingGroups = uniqueStrings(
      incomingWord.groupIds
        .map((id) => groupIdMap.get(id))
        .filter((id): id is string => Boolean(id)),
    );
    const existing = wordsByTerm.get(termKey);

    if (!existing) {
      const word: LearningWord = {
        ...incomingWord,
        id: newId('wrd'),
        term: incomingWord.term.trim(),
        groupIds: incomingGroups,
        chat: incomingWord.chat.map((message) => ({ ...message })),
      };
      words.push(word);
      wordsByTerm.set(termKey, word);
      newWords += 1;
      continue;
    }

    let changed = false;
    const nextGroups = uniqueStrings([...existing.groupIds, ...incomingGroups]);
    if (nextGroups.length !== existing.groupIds.length) {
      existing.groupIds = nextGroups;
      changed = true;
    }

    const nextNote = mergeText(existing.note, incomingWord.note);
    if (nextNote !== existing.note) {
      existing.note = nextNote;
      changed = true;
    }
    const nextContext = mergeText(existing.context, incomingWord.context);
    if (nextContext !== existing.context) {
      existing.context = nextContext;
      changed = true;
    }

    if (existing.status !== 'mastered' && incomingWord.status === 'mastered') {
      existing.status = 'mastered';
      existing.masteredAt = incomingWord.masteredAt ?? nowIso();
      changed = true;
    } else if (existing.status === 'mastered' && incomingWord.masteredAt) {
      if (!existing.masteredAt || Date.parse(incomingWord.masteredAt) < Date.parse(existing.masteredAt)) {
        existing.masteredAt = incomingWord.masteredAt;
        changed = true;
      }
    }

    const nextDictionary = mergeDictionary(existing.dictionary, incomingWord.dictionary);
    if (nextDictionary !== existing.dictionary) {
      existing.dictionary = nextDictionary;
      existing.dictionaryStatus = 'ready';
      changed = true;
    }

    const nextChat = mergeChat(existing.chat, incomingWord.chat);
    if (nextChat.length !== existing.chat.length) {
      existing.chat = nextChat;
      changed = true;
    }

    if (Date.parse(incomingWord.createdAt) < Date.parse(existing.createdAt)) {
      existing.createdAt = incomingWord.createdAt;
      changed = true;
    }
    if (Date.parse(incomingWord.updatedAt) > Date.parse(existing.updatedAt)) {
      existing.updatedAt = incomingWord.updatedAt;
      changed = true;
    }
    if (changed) {
      existing.updatedAt = nowIso();
      mergedWords += 1;
    }
  }

  const merged: LearningBackup = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: nowIso(),
    createdAt: current.createdAt ?? nowIso(),
    counts: buildCounts(groups, words),
    groups,
    words,
  };
  return {
    merged,
    summary: {
      newWords,
      mergedWords,
      newGroups,
      totalWords: words.length,
      totalGroups: groups.length,
    },
  };
}

export function backupFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `vnote-learning-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
}

export async function saveLearningBackup(backup: LearningBackup): Promise<void> {
  const filename = backupFileName();
  // Rebuild explicitly so server-only fields (such as legacy settings) never
  // leak into the portable format.
  const portable: LearningBackup = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    appVersion: backup.appVersion || APP_VERSION,
    exportedAt: backup.exportedAt || nowIso(),
    createdAt: backup.createdAt,
    counts: buildCounts(backup.groups, backup.words),
    groups: backup.groups,
    words: backup.words,
  };
  const json = `${JSON.stringify(portable, null, 2)}\n`;

  if (isNativeApp) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const result = await Filesystem.writeFile({
      path: `vnote/${filename}`,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    try {
      await Share.share({
        title: 'vnote 学习记录',
        text: 'vnote 学习记录备份',
        url: result.uri,
        dialogTitle: '导出学习记录',
      });
    } catch {
      // Cancelling the system share sheet is not an error worth surfacing.
    }
    return;
  }

  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
