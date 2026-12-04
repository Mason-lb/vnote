import type {
  LibraryGroup,
  LibraryKey,
  ParsedLibraryKey,
  WordStatus,
  WordSummary,
} from './types';

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function parseLibraryKey(key: LibraryKey): ParsedLibraryKey {
  if (key === 'all') return { scope: 'all' };
  if (key === 'inbox') return { scope: 'inbox' };
  if (key === 'done') return { scope: 'done' };
  const [, groupId, side] = key.split(':');
  return { scope: side === 'done' ? 'group-done' : 'group-inbox', groupId };
}

export function groupLibraryKey(groupId: string, side: 'inbox' | 'done'): LibraryKey {
  return `group:${groupId}:${side}` as LibraryKey;
}

export interface LibraryMeta {
  key: LibraryKey;
  scope: ParsedLibraryKey['scope'];
  group: LibraryGroup | null;
  eyebrow: string;
  title: string;
  chineseTitle: string;
  description: string;
  icon: 'all' | 'inbox' | 'done';
  emptyTitle: string;
  emptyText: string;
}

export function libraryMeta(key: LibraryKey, groups: LibraryGroup[]): LibraryMeta {
  const parsed = parseLibraryKey(key);
  const group = parsed.groupId ? groups.find((item) => item.id === parsed.groupId) ?? null : null;

  if (parsed.scope === 'group-inbox' && group) {
    return {
      key,
      scope: parsed.scope,
      group,
      eyebrow: 'CUSTOM LIBRARY',
      title: group.name,
      chineseTitle: '收件中',
      description: `「${group.name}」里还在学习的词。标记掌握后会进入对应的 Done 子库。`,
      icon: 'inbox',
      emptyTitle: '这个子库还是空的',
      emptyText: '把遇见的词收进「' + group.name + '」，它们会同时出现在 Inbox 里。',
    };
  }

  if (parsed.scope === 'group-done' && group) {
    return {
      key,
      scope: parsed.scope,
      group,
      eyebrow: 'CUSTOM LIBRARY',
      title: group.name,
      chineseTitle: '已掌握',
      description: `「${group.name}」里已经掌握的单词，和 Done 同步。`,
      icon: 'done',
      emptyTitle: '还没有掌握的词',
      emptyText: '在「' + group.name + '」的收件库中标记掌握后，单词会出现在这里。',
    };
  }

  switch (parsed.scope) {
    case 'all':
      return {
        key,
        scope: 'all',
        group: null,
        eyebrow: 'ALL WORDS',
        title: '全部单词',
        chineseTitle: '笔记本',
        description: '所有在阅读和生活中遇见的词，都收在这本笔记里。',
        icon: 'all',
        emptyTitle: '从第一个词开始',
        emptyText: '遇到不认识的词时，随手记下来。剩下的交给词典、笔记和 AI。',
      };
    case 'done':
      return {
        key,
        scope: 'done',
        group: null,
        eyebrow: 'DONE',
        title: '已掌握',
        chineseTitle: 'Done',
        description: '已经真正弄懂、可以放心划掉的词。',
        icon: 'done',
        emptyTitle: '还没有拿到 Done',
        emptyText: '等你觉得一个词已经掌握，就把它标记为已掌握。',
      };
    case 'inbox':
    default:
      return {
        key,
        scope: 'inbox',
        group: null,
        eyebrow: 'INBOX',
        title: '收件箱',
        chineseTitle: '学习中',
        description: '还在学习中的词。常回来翻翻，比专门背更有效。',
        icon: 'inbox',
        emptyTitle: '收件箱空着',
        emptyText: '下次阅读时，把遇见的生词丢进来。',
      };
  }
}

export function countForLibrary(words: WordSummary[], key: LibraryKey): number {
  const parsed = parseLibraryKey(key);
  switch (parsed.scope) {
    case 'all':
      return words.length;
    case 'inbox':
      return words.filter((word) => word.status === 'learning').length;
    case 'done':
      return words.filter((word) => word.status === 'mastered').length;
    case 'group-inbox':
      return words.filter(
        (word) => word.status === 'learning' && word.groupIds.includes(parsed.groupId!),
      ).length;
    case 'group-done':
      return words.filter(
        (word) => word.status === 'mastered' && word.groupIds.includes(parsed.groupId!),
      ).length;
  }
}

export type SortMode = 'created' | 'updated' | 'alpha';

export function prepareWords(
  words: WordSummary[],
  key: LibraryKey,
  search: string,
  sort: SortMode,
): WordSummary[] {
  const parsed = parseLibraryKey(key);
  const query = search.trim().toLowerCase();

  const filtered = words.filter((word) => {
    if (parsed.scope === 'inbox' && word.status !== 'learning') return false;
    if (parsed.scope === 'done' && word.status !== 'mastered') return false;
    if (
      parsed.scope === 'group-inbox' &&
      (word.status !== 'learning' || !word.groupIds.includes(parsed.groupId!))
    ) {
      return false;
    }
    if (
      parsed.scope === 'group-done' &&
      (word.status !== 'mastered' || !word.groupIds.includes(parsed.groupId!))
    ) {
      return false;
    }
    if (!query) return true;
    const haystack = `${word.term} ${word.preview} ${word.notePreview}`.toLowerCase();
    return haystack.includes(query);
  });

  return filtered.sort((a, b) => {
    if (sort === 'alpha') return a.term.localeCompare(b.term, 'en', { sensitivity: 'base' });
    if (sort === 'updated') return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export function statusLabel(status: WordStatus): string {
  return status === 'mastered' ? '已掌握' : '学习中';
}

export function relativeTime(iso: string): string {
  if (!iso) return '';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  const diff = Date.now() - time;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < 45_000) return '刚刚';
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))} 分钟前`;
  if (diff < day) return `${Math.round(diff / hour)} 小时前`;
  if (diff < day * 2) {
    return `昨天 ${new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(time)}`;
  }
  if (diff < day * 7) return `${Math.round(diff / day)} 天前`;
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    year: new Date(time).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  }).format(time);
}

export function fullTime(iso: string): string {
  if (!iso) return '';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(time);
}

export function formatCount(count: number): string {
  return new Intl.NumberFormat('zh-CN').format(count);
}

export function truncate(text: string, length: number): string {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length).trimEnd()}…` : clean;
}
