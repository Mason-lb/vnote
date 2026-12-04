import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  List,
  Minus,
  Plus,
  Type,
} from 'lucide-react';
import { cn } from '../utils';
import { SelectionToolbar, useTextSelection } from './SelectionToolbar';

export interface ReaderChapter {
  title: string;
  paragraphs: string[];
}

interface ReaderPaneProps {
  title: string;
  subtitle?: string;
  meta?: ReactNode;
  chapters: ReaderChapter[];
  initialChapter?: number;
  initialScroll?: number;
  onBack: () => void;
  onAddWord: (term: string, context: string) => Promise<void>;
  onTranslate: (text: string) => Promise<string>;
  onProgress?: (chapter: number, scroll: number) => void;
}

const FONT_KEY = 'vnote.reader.fontSize';

export function ReaderPane({
  title,
  subtitle,
  meta,
  chapters,
  initialChapter = 0,
  initialScroll = 0,
  onBack,
  onAddWord,
  onTranslate,
  onProgress,
}: ReaderPaneProps) {
  const safeInitial = Math.min(Math.max(initialChapter, 0), Math.max(chapters.length - 1, 0));
  const [chapterIndex, setChapterIndex] = useState(safeInitial);
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(localStorage.getItem(FONT_KEY));
    return saved >= 15 && saved <= 24 ? saved : 18;
  });
  const scrollRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLElement>(null);
  const progressTimer = useRef<number | null>(null);
  const { selection, clear } = useTextSelection(paperRef);

  const chapter = chapters[chapterIndex] ?? { title: '', paragraphs: [] };
  const hasChapters = chapters.length > 1;

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const target = chapterIndex === safeInitial ? initialScroll : 0;
    requestAnimationFrame(() => {
      node.scrollTop = target;
    });
    clear();
    window.getSelection()?.removeAllRanges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterIndex]);

  useEffect(() => {
    localStorage.setItem(FONT_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    return () => {
      if (progressTimer.current) window.clearTimeout(progressTimer.current);
    };
  }, []);

  const reportProgress = (scroll: number) => {
    if (!onProgress) return;
    if (progressTimer.current) window.clearTimeout(progressTimer.current);
    progressTimer.current = window.setTimeout(() => {
      onProgress(chapterIndex, scroll);
    }, 450);
  };

  const changeChapter = (next: number) => {
    if (next < 0 || next >= chapters.length || next === chapterIndex) return;
    setChapterIndex(next);
  };

  return (
    <div className="reader-pane">
      <header className="reader-header">
        <button type="button" className="reader-back" onClick={onBack}>
          <ChevronLeft size={16} />
          返回
        </button>

        <div className="reader-heading">
          <h1>{title}</h1>
          {(subtitle || meta) && (
            <div className="reader-meta">
              {subtitle && <span>{subtitle}</span>}
              {meta}
            </div>
          )}
        </div>

        <div className="reader-controls">
          <span className="reader-font-controls" title="阅读字号">
            <Type size={14} />
            <button
              type="button"
              onClick={() => setFontSize((value) => Math.max(15, value - 1))}
              aria-label="减小字号"
            >
              <Minus size={12} />
            </button>
            <button
              type="button"
              onClick={() => setFontSize((value) => Math.min(24, value + 1))}
              aria-label="增大字号"
            >
              <Plus size={12} />
            </button>
          </span>
          {hasChapters && (
            <span className="reader-progress">
              {chapterIndex + 1} / {chapters.length}
            </span>
          )}
        </div>
      </header>

      {hasChapters && (
        <div className="chapter-bar">
          <button
            type="button"
            className="chapter-step"
            onClick={() => changeChapter(chapterIndex - 1)}
            disabled={chapterIndex === 0}
          >
            <ChevronLeft size={14} />
            上一章
          </button>
          <label className="chapter-select">
            <List size={13} />
            <select
              value={chapterIndex}
              onChange={(event) => changeChapter(Number(event.target.value))}
              aria-label="选择章节"
            >
              {chapters.map((item, index) => (
                <option value={index} key={`${item.title}-${index}`}>
                  {item.title || `第 ${index + 1} 章`}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="chapter-step"
            onClick={() => changeChapter(chapterIndex + 1)}
            disabled={chapterIndex >= chapters.length - 1}
          >
            下一章
            <ChevronRight size={14} />
          </button>
        </div>
      )}

      <div
        className="reader-scroll"
        ref={scrollRef}
        onScroll={(event) => reportProgress(event.currentTarget.scrollTop)}
      >
        <article
          className={cn('reader-paper', !hasChapters && 'single-chapter')}
          ref={paperRef}
          style={{ fontSize: `${fontSize}px` }}
        >
          {hasChapters && <div className="reader-chapter-title">{chapter.title}</div>}
          {chapter.paragraphs.map((paragraph, index) => (
            <p key={`${chapterIndex}-${index}`}>{paragraph}</p>
          ))}
          {chapter.paragraphs.length === 0 && (
            <p className="reader-empty">这一章没有可显示的文字。</p>
          )}
        </article>

        {hasChapters && (
          <div className="reader-bottom-nav">
            <button
              type="button"
              onClick={() => changeChapter(chapterIndex - 1)}
              disabled={chapterIndex === 0}
            >
              <ChevronLeft size={15} />
              上一章
            </button>
            <button
              type="button"
              onClick={() => changeChapter(chapterIndex + 1)}
              disabled={chapterIndex >= chapters.length - 1}
            >
              下一章
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>

      {selection && (
        <SelectionToolbar
          selection={selection}
          onClose={clear}
          onAddWord={onAddWord}
          onTranslate={onTranslate}
        />
      )}
    </div>
  );
}
