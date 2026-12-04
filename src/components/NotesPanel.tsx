import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, NotebookPen } from 'lucide-react';
import type { WordDetail } from '../types';
import { cn } from '../utils';

interface NotesPanelProps {
  word: WordDetail;
  onPatch: (patch: { note: string; context: string }) => Promise<void>;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function NotesPanel({ word, onPatch }: NotesPanelProps) {
  const [note, setNote] = useState(word.note);
  const [context, setContext] = useState(word.context);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const dirtyRef = useRef(false);
  const mountedRef = useRef(true);
  const saveTimerRef = useRef<number | null>(null);
  const valuesRef = useRef({ note, context });
  const onPatchRef = useRef(onPatch);
  const wordIdRef = useRef(word.id);
  valuesRef.current = { note, context };
  onPatchRef.current = onPatch;

  useEffect(() => {
    if (wordIdRef.current !== word.id) {
      wordIdRef.current = word.id;
      setNote(word.note);
      setContext(word.context);
      setSaveState('idle');
      dirtyRef.current = false;
      return;
    }
    // An external update (for example merging a duplicate add) should refresh
    // the draft only when the user has no unsaved text in it.
    if (!dirtyRef.current) {
      setNote(word.note);
      setContext(word.context);
    }
  }, [word.id, word.note, word.context]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (dirtyRef.current) {
        void onPatchRef.current(valuesRef.current);
      }
    };
  }, []);

  const save = useCallback(async () => {
    if (!dirtyRef.current) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyRef.current = false;
    if (mountedRef.current) setSaveState('saving');
    try {
      await onPatchRef.current(valuesRef.current);
      if (mountedRef.current) setSaveState('saved');
    } catch {
      dirtyRef.current = true;
      if (mountedRef.current) setSaveState('error');
    }
  }, []);

  useEffect(() => {
    if (!dirtyRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void save();
    }, 800);
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [note, context, save]);

  const handleChange = (setter: (value: string) => void) => (value: string) => {
    dirtyRef.current = true;
    setSaveState('idle');
    setter(value);
  };

  const statusText =
    saveState === 'saving'
      ? '保存中…'
      : saveState === 'saved'
        ? '已保存'
        : saveState === 'error'
          ? '保存失败，继续编辑会重试'
          : '自动保存';

  return (
    <section className="panel notes-panel">
      <div className="panel-head">
        <div className="panel-title">
          <NotebookPen size={16} />
          <h2>笔记</h2>
          <span className="panel-en">Notes</span>
        </div>
        <span
          className={cn(
            'save-state',
            saveState === 'saving' && 'saving',
            saveState === 'saved' && 'saved',
            saveState === 'error' && 'error',
          )}
        >
          {saveState === 'saving' && <Loader2 size={12} className="spin" />}
          {saveState === 'saved' && <Check size={12} />}
          {saveState === 'error' && <AlertCircle size={12} />}
          {statusText}
        </span>
      </div>

      <div className="notes-body">
        <label className="context-field">
          <span>遇见它的地方</span>
          <input
            value={context}
            onChange={(event) => handleChange(setContext)(event.target.value)}
            onBlur={() => void save()}
            placeholder="原句、书名、播客、当时的情境…"
          />
        </label>

        <label className="note-field">
          <span className="sr-only">单词笔记</span>
          <textarea
            className="lined-note"
            value={note}
            onChange={(event) => handleChange(setNote)(event.target.value)}
            onBlur={() => void save()}
            placeholder={
              '用你自己的话记下这个词。\n\n比如：\n· 它让我想到什么？\n· 常见搭配 / 语感\n· 下次想怎么用'
            }
          />
        </label>

        <div className="notes-foot">
          <span>{note.trim().length} 字</span>
          <span>笔记会自动保存</span>
        </div>
      </div>
    </section>
  );
}
