import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Folder,
  RotateCcw,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { AppSettings, LibraryGroup, WordDetail as WordDetailType } from '../types';
import { cn, fullTime, relativeTime } from '../utils';
import { dictionaryAudioFor, pronounce, stopPronunciation, type Accent } from '../pronounce';
import { DictionaryPanel } from './DictionaryPanel';
import { NotesPanel } from './NotesPanel';
import { ChatPanel } from './ChatPanel';

interface PronounceButtonProps {
  term: string;
  accent: Accent;
  audio?: string;
}

function PronounceButton({ term, accent, audio }: PronounceButtonProps) {
  const [flash, setFlash] = useState(false);

  const play = () => {
    stopPronunciation();
    setFlash(true);
    window.setTimeout(() => setFlash(false), 750);
    void pronounce(term, accent, audio).catch(() => {
      setFlash(false);
    });
  };

  return (
    <button
      type="button"
      className={cn('pronounce-button', flash && 'is-playing')}
      onClick={play}
      title={accent === 'us' ? '美式发音' : '英式发音'}
      aria-label={accent === 'us' ? '播放美式发音' : '播放英式发音'}
    >
      <Volume2 size={14} />
      <span>{accent === 'us' ? 'US' : 'UK'}</span>
    </button>
  );
}

function WordSkeleton() {
  return (
    <div className="word-detail">
      <div className="word-header skeleton-header">
        <div className="skeleton-line w-20" />
        <div className="skeleton-line w-40 huge" />
        <div className="skeleton-line w-30" />
      </div>
      <div className="word-detail-body">
        <div className="word-main-column">
          <div className="panel skeleton-panel">
            <div className="skeleton-line w-25" />
            <div className="skeleton-line w-90" />
            <div className="skeleton-line w-80" />
            <div className="skeleton-line w-70" />
          </div>
          <div className="panel skeleton-panel">
            <div className="skeleton-line w-25" />
            <div className="skeleton-line w-95" />
            <div className="skeleton-line w-60" />
          </div>
        </div>
        <div className="chat-panel skeleton-chat">
          <div className="skeleton-line w-40" />
          <div className="skeleton-line w-80" />
          <div className="skeleton-line w-70" />
        </div>
      </div>
    </div>
  );
}

interface WordDetailProps {
  word: WordDetailType | null;
  loading: boolean;
  loadError: string;
  groups: LibraryGroup[];
  settings: AppSettings;
  onRetryLoad: () => void;
  onEnrich: () => void;
  onPatch: (patch: { note: string; context: string }) => Promise<void>;
  onToggleMastered: () => void;
  onDelete: () => void;
  onOpenSettings: () => void;
  onRefresh: () => Promise<void>;
  onClearChat: () => void;
  onBack: () => void;
}

export function WordDetail({
  word,
  loading,
  loadError,
  groups,
  settings,
  onRetryLoad,
  onEnrich,
  onPatch,
  onToggleMastered,
  onDelete,
  onOpenSettings,
  onRefresh,
  onClearChat,
  onBack,
}: WordDetailProps) {
  if (loading && !word) return <WordSkeleton />;

  if (loadError && !word) {
    return (
      <div className="page-state">
        <AlertCircle size={26} />
        <h2>打不开这个单词</h2>
        <p>{loadError}</p>
        <div className="page-state-actions">
          <button type="button" className="secondary-button" onClick={onBack}>
            <ArrowLeft size={15} />
            回到词库
          </button>
          <button type="button" className="primary-button" onClick={onRetryLoad}>
            <RotateCcw size={15} />
            重试
          </button>
        </div>
      </div>
    );
  }

  if (!word) return null;

  const groupNames = word.groupIds
    .map((id) => groups.find((group) => group.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  const usAudio = dictionaryAudioFor(word.dictionary?.phonetics ?? [], 'us');
  const ukAudio = dictionaryAudioFor(word.dictionary?.phonetics ?? [], 'uk');

  return (
    <div className="word-detail">
      <header className="word-header">
        <div className="word-head-top">
          <div className="word-badges">
            <span className={cn('status-pill', word.status === 'mastered' && 'is-done')}>
              {word.status === 'mastered' ? <CheckCircle2 size={13} /> : <span className="pill-dot" />}
              {word.status === 'mastered' ? '已掌握' : '学习中'}
            </span>
            {groupNames.map((name) => (
              <span className="word-badge-group" key={name}>
                <Folder size={11} />
                {name}
              </span>
            ))}
            <span className="word-created">{relativeTime(word.createdAt)}记录</span>
          </div>

          <div className="word-actions">
            <button
              type="button"
              className={cn('master-button', word.status === 'mastered' && 'is-done')}
              onClick={onToggleMastered}
            >
              {word.status === 'mastered' ? (
                <>
                  <RotateCcw size={15} />
                  放回 Inbox
                </>
              ) : (
                <>
                  <Check size={15} />
                  标记已掌握
                </>
              )}
            </button>
            <button
              type="button"
              className="icon-button danger-hover"
              onClick={onDelete}
              title="删除单词"
              aria-label="删除单词"
            >
              <Trash2 size={17} />
            </button>
          </div>
        </div>

        <div className="word-title-block">
          <h1 className="word-title">{word.term}</h1>
          <div className="word-subline">
            {word.phonetic && <span className="word-phonetic-large">{word.phonetic}</span>}
            <span className="pronounce-group">
              <PronounceButton term={word.term} accent="us" audio={usAudio} />
              <PronounceButton term={word.term} accent="uk" audio={ukAudio} />
            </span>
            <span className="word-updated">更新于 {relativeTime(word.updatedAt)}</span>
          </div>
        </div>
      </header>

      <div className="word-detail-body">
        <div className="word-main-column">
          <DictionaryPanel word={word} onEnrich={onEnrich} />
          <NotesPanel word={word} onPatch={onPatch} />
          <div className="word-provenance">
            <span>记录于 {fullTime(word.createdAt)}</span>
            {word.masteredAt && <span>掌握于 {fullTime(word.masteredAt)}</span>}
          </div>
        </div>

        <ChatPanel
          word={word}
          settings={settings}
          onRefresh={onRefresh}
          onOpenSettings={onOpenSettings}
          onClearChat={onClearChat}
        />
      </div>
    </div>
  );
}
