import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  ListPlus,
  MessageSquare,
  NotebookPen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { LibraryGroup, LibraryKey, WordSummary } from '../types';
import type { SortMode } from '../utils';
import { cn, libraryMeta, parseLibraryKey, relativeTime, truncate } from '../utils';

interface LibraryViewProps {
  libraryKey: LibraryKey;
  groups: LibraryGroup[];
  words: WordSummary[];
  libraryWords: WordSummary[];
  search: string;
  sort: SortMode;
  onSearchChange: (value: string) => void;
  onSortChange: (value: SortMode) => void;
  onOpenWord: (word: WordSummary) => void;
  onAddWord: () => void;
  onImportWords: () => void;
  onToggleMastered: (word: WordSummary) => void;
  onDeleteWord: (word: WordSummary) => void;
}

interface WordRowProps {
  word: WordSummary;
  index: number;
  groups: LibraryGroup[];
  onOpen: () => void;
  onToggleMastered: () => void;
  onDelete: () => void;
}

function WordRow({ word, index, groups, onOpen, onToggleMastered, onDelete }: WordRowProps) {
  const groupNames = word.groupIds
    .map((id) => groups.find((group) => group.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const visibleGroups = groupNames.slice(0, 2);
  const hiddenGroups = groupNames.length - visibleGroups.length;

  return (
    <article
      className={cn('word-row', word.status === 'mastered' && 'is-mastered')}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`打开 ${word.term}`}
    >
      <span className="word-index">{String(index + 1).padStart(2, '0')}</span>

      <button
        type="button"
        className={cn('status-toggle', word.status === 'mastered' && 'is-done')}
        title={word.status === 'mastered' ? '放回学习中' : '标记为已掌握'}
        aria-label={word.status === 'mastered' ? '放回学习中' : '标记为已掌握'}
        onClick={(event) => {
          event.stopPropagation();
          onToggleMastered();
        }}
      >
        {word.status === 'mastered' ? <CheckCircle2 size={20} /> : <Circle size={20} />}
      </button>

      <div className="word-body">
        <div className="word-title-line">
          <h3 className="word-term">{word.term}</h3>
          {word.phonetic && <span className="word-phonetic">{word.phonetic}</span>}
          {groupNames.length > 0 && (
            <span className="word-groups">
              {visibleGroups.map((name) => (
                <span className="word-group-chip" key={name}>
                  {name}
                </span>
              ))}
              {hiddenGroups > 0 && <span className="word-group-chip">+{hiddenGroups}</span>}
            </span>
          )}
        </div>

        <p className={cn('word-preview', !word.preview && 'is-muted')}>
          {word.preview || (word.hasDictionary ? '释义为空' : '还没有释义，打开后自动获取')}
        </p>

        <div className="word-meta">
          <span>{relativeTime(word.createdAt)}记录</span>
          {word.notePreview && (
            <span className="word-meta-note">
              <NotebookPen size={12} />
              {truncate(word.notePreview, 34)}
            </span>
          )}
          {word.hasChat && (
            <span className="word-meta-note">
              <MessageSquare size={12} />
              已和 AI 聊过
            </span>
          )}
        </div>
      </div>

      <div className="word-row-side">
        <button
          type="button"
          className="row-delete"
          title="删除单词"
          aria-label={`删除 ${word.term}`}
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
        >
          <Trash2 size={15} />
        </button>
        <span className="row-arrow">
          <ChevronRight size={17} />
        </span>
      </div>
    </article>
  );
}

function EmptyNotebook() {
  return (
    <svg viewBox="0 0 180 150" className="empty-illustration" aria-hidden="true">
      <rect x="37" y="24" width="104" height="106" rx="7" fill="#fbf8ee" stroke="#d8d1c0" />
      <path d="M53 24v106" stroke="#d8d1c0" strokeDasharray="2 5" />
      <path d="M68 49h55M68 65h48M68 81h58M68 97h33" stroke="#c9c0ad" strokeLinecap="round" />
      <rect x="47" y="36" width="6" height="16" rx="2" fill="#2f6f5e" opacity=".7" />
      <circle cx="128" cy="108" r="20" fill="#e3b23c" opacity=".18" />
      <path d="M121 108h14M128 101v14" stroke="#b8891e" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M143 40c9-9 20-9 26-2-8 2-13 7-15 15"
        fill="none"
        stroke="#2f6f5e"
        strokeWidth="2"
        strokeLinecap="round"
        opacity=".55"
      />
    </svg>
  );
}

export function LibraryView({
  libraryKey,
  groups,
  words,
  libraryWords,
  search,
  sort,
  onSearchChange,
  onSortChange,
  onOpenWord,
  onAddWord,
  onImportWords,
  onToggleMastered,
  onDeleteWord,
}: LibraryViewProps) {
  const meta = libraryMeta(libraryKey, groups);
  const canImportFromInbox = parseLibraryKey(libraryKey).scope === 'group-inbox';
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const addedThisWeek = libraryWords.filter((word) => Date.parse(word.createdAt) >= weekAgo).length;
  const mastered = libraryWords.filter((word) => word.status === 'mastered').length;
  const notes = libraryWords.filter((word) => Boolean(word.notePreview)).length;
  const isSearching = search.trim().length > 0;

  return (
    <section className="library-view">
      <header className="library-header">
        <div className="library-eyebrow">
          <span className={cn('eyebrow-dot', `tone-${meta.icon}`)} />
          {meta.eyebrow}
          {meta.group && <span className="eyebrow-separator">/</span>}
          {meta.group && <span className="eyebrow-group">{meta.group.name}</span>}
        </div>

        <div className="library-title-row">
          <h1 className="library-title">{meta.title}</h1>
          <span className="library-chinese">{meta.chineseTitle}</span>
          <span className="library-total">{libraryWords.length}</span>
        </div>
        <p className="library-description">{meta.description}</p>

        <div className="library-stats">
          <span className="stat">
            <strong>{libraryWords.length}</strong>
            <span>个词</span>
          </span>
          <span className="stat-divider" />
          <span className="stat">
            <strong>+{addedThisWeek}</strong>
            <span>本周新增</span>
          </span>
          <span className="stat-divider" />
          <span className="stat">
            <strong>{mastered}</strong>
            <span>已掌握</span>
          </span>
          <span className="stat-divider" />
          <span className="stat">
            <strong>{notes}</strong>
            <span>有笔记</span>
          </span>
        </div>
      </header>

      <div className="library-toolbar">
        <label className="search-field">
          <Search size={16} />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索单词、释义或笔记…"
            aria-label="搜索单词"
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => onSearchChange('')}
              aria-label="清除搜索"
            >
              清除
            </button>
          )}
        </label>

        <div className="toolbar-right">
          <label className="sort-field">
            <span>排序</span>
            <select value={sort} onChange={(event) => onSortChange(event.target.value as SortMode)}>
              <option value="created">最近记录</option>
              <option value="updated">最近更新</option>
              <option value="alpha">字母顺序</option>
            </select>
          </label>
          {canImportFromInbox && (
            <button type="button" className="secondary-button small" onClick={onImportWords}>
              <ListPlus size={13} />
              从 Inbox 导入
            </button>
          )}
          <button type="button" className="primary-button" onClick={onAddWord}>
            <Plus size={16} strokeWidth={2.4} />
            记录单词
          </button>
        </div>
      </div>

      <div className="word-list-wrap">
        {words.length > 0 ? (
          <>
            <div className="word-list-heading">
              <span>{isSearching ? `找到 ${words.length} 个匹配` : `${words.length} 个单词`}</span>
              <span className="list-hint">
                <ArrowUpRight size={13} />
                点开单词开始学习
              </span>
            </div>
            <div className="word-list">
              {words.map((word, index) => (
                <WordRow
                  key={word.id}
                  word={word}
                  index={index}
                  groups={groups}
                  onOpen={() => onOpenWord(word)}
                  onToggleMastered={() => onToggleMastered(word)}
                  onDelete={() => onDeleteWord(word)}
                />
              ))}
            </div>
          </>
        ) : isSearching ? (
          <div className="empty-state compact">
            <div className="empty-mark">
              <Search size={22} />
            </div>
            <h2>没有找到匹配的词</h2>
            <p>换一个关键词，或者清除搜索看看全部单词。</p>
            <button type="button" className="ghost-button" onClick={() => onSearchChange('')}>
              清除搜索
            </button>
          </div>
        ) : (
          <div className="empty-state">
            <EmptyNotebook />
            <h2>{meta.emptyTitle}</h2>
            <p>{meta.emptyText}</p>
            <button type="button" className="primary-button" onClick={onAddWord}>
              <Plus size={16} />
              记录第一个词
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
