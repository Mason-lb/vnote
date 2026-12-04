import { useEffect, useRef, useState, type RefObject } from 'react';
import { Check, Inbox, Languages, Loader2, X } from 'lucide-react';
import { cn } from '../utils';

export interface TextSelection {
  text: string;
  context: string;
  left: number;
  top: number;
  placement: 'above' | 'below';
}

export function useTextSelection(containerRef: RefObject<HTMLElement | null>) {
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const timerRef = useRef<number | null>(null);

  const updateSelection = () => {
    const active = window.getSelection();
    if (!active || active.isCollapsed || active.rangeCount === 0) {
      setSelection(null);
      return;
    }
    const text = active.toString().replace(/\s+/g, ' ').trim();
    if (!text || text.length > 180) {
      setSelection(null);
      return;
    }
    const range = active.getRangeAt(0);
    const container = containerRef.current;
    if (!container || !container.contains(range.commonAncestorContainer)) {
      setSelection(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    const paragraph = (range.startContainer.parentElement as HTMLElement | null)?.closest(
      'p, li, blockquote, h1, h2, h3',
    );
    const context = (paragraph?.textContent ?? text).replace(/\s+/g, ' ').trim().slice(0, 500);
    const placement: TextSelection['placement'] = rect.top > 100 ? 'above' : 'below';
    const left = Math.min(Math.max(rect.left + rect.width / 2, 170), window.innerWidth - 170);
    const top = placement === 'above' ? rect.top - 10 : rect.bottom + 10;
    setSelection({ text, context, left, top, placement });
  };

  useEffect(() => {
    const schedule = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(updateSelection, 120);
    };
    const clear = () => {
      const active = window.getSelection();
      if (!active || active.isCollapsed) setSelection(null);
    };
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('mouseup', schedule);
    document.addEventListener('touchend', schedule);
    document.addEventListener('mousedown', clear);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('mouseup', schedule);
      document.removeEventListener('touchend', schedule);
      document.removeEventListener('mousedown', clear);
    };
    // The hook is intentionally re-bound only when the container changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerRef]);

  return {
    selection,
    clear: () => setSelection(null),
  };
}

interface SelectionToolbarProps {
  selection: TextSelection;
  onClose: () => void;
  onAddWord: (term: string, context: string) => Promise<void>;
  onTranslate: (text: string) => Promise<string>;
}

function cleanTerm(raw: string): string {
  return raw
    .replace(/^[^A-Za-z]+/, '')
    .replace(/[^A-Za-z'’-]+$/, '')
    .trim()
    .slice(0, 80);
}

export function SelectionToolbar({
  selection,
  onClose,
  onAddWord,
  onTranslate,
}: SelectionToolbarProps) {
  const [translation, setTranslation] = useState('');
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [addError, setAddError] = useState('');

  const term = cleanTerm(selection.text);
  const canAdd = term.length > 0 && term.length <= 80;

  const translate = async () => {
    if (translating) return;
    setTranslating(true);
    setTranslationError('');
    setTranslation('');
    try {
      setTranslation(await onTranslate(selection.text));
    } catch (error) {
      setTranslationError(error instanceof Error ? error.message : '翻译失败，请稍后重试。');
    } finally {
      setTranslating(false);
    }
  };

  const add = async () => {
    if (!canAdd || adding) return;
    setAdding(true);
    setAddError('');
    try {
      await onAddWord(term, selection.context);
      setAdded(true);
    } catch (error) {
      setAddError(error instanceof Error ? error.message : '添加失败，请稍后重试。');
      setAdding(false);
    }
  };

  return (
    <div
      className={cn('selection-toolbar', `placement-${selection.placement}`)}
      style={{ left: selection.left, top: selection.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="selection-toolbar-row">
        <span className="selection-term" title={selection.text}>
          {selection.text.length > 34 ? `${selection.text.slice(0, 34)}…` : selection.text}
        </span>
        <button type="button" className="selection-action" onClick={() => void translate()}>
          {translating ? <Loader2 size={13} className="spin" /> : <Languages size={13} />}
          翻译
        </button>
        <button
          type="button"
          className="selection-action primary"
          onClick={() => void add()}
          disabled={!canAdd || adding || added}
          title={canAdd ? '把选中的词加入 Inbox' : '选中的内容过长，无法作为单词添加'}
        >
          {adding ? <Loader2 size={13} className="spin" /> : added ? <Check size={13} /> : <Inbox size={13} />}
          {added ? '已加入' : 'Inbox'}
        </button>
        <button type="button" className="selection-close" onClick={onClose} aria-label="关闭">
          <X size={12} />
        </button>
      </div>

      {(translation || translating || translationError) && (
        <div className="selection-translation">
          {translating ? (
            <span className="selection-muted">
              <Loader2 size={12} className="spin" />
              翻译中…
            </span>
          ) : translationError ? (
            <span className="selection-error">{translationError}</span>
          ) : (
            <span>{translation}</span>
          )}
        </div>
      )}
      {addError && <div className="selection-error selection-add-error">{addError}</div>}
    </div>
  );
}
