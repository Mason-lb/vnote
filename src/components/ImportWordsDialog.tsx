import { useEffect, useMemo, useState } from 'react';
import { Check, Inbox, ListPlus, Loader2, Search } from 'lucide-react';
import { Modal } from './Dialogs';
import type { LibraryGroup, WordSummary } from '../types';
import { cn, relativeTime, truncate } from '../utils';

interface ImportWordsDialogProps {
  open: boolean;
  group: LibraryGroup | null;
  words: WordSummary[];
  onClose: () => void;
  onImport: (wordIds: string[]) => Promise<void>;
}

export function ImportWordsDialog({
  open,
  group,
  words,
  onClose,
  onImport,
}: ImportWordsDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setSearch('');
    setWorking(false);
    setError('');
  }, [open, group?.id]);

  const candidates = useMemo(() => {
    if (!group) return [];
    const query = search.trim().toLowerCase();
    return words
      .filter(
        (word) =>
          word.status === 'learning' &&
          !word.groupIds.includes(group.id) &&
          (!query ||
            `${word.term} ${word.preview} ${word.notePreview}`.toLowerCase().includes(query)),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [group, search, words]);

  const allSelected = candidates.length > 0 && candidates.every((word) => selected.has(word.id));

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((current) => {
      if (allSelected) {
        const next = new Set(current);
        for (const word of candidates) next.delete(word.id);
        return next;
      }
      return new Set([...current, ...candidates.map((word) => word.id)]);
    });
  };

  const confirm = async () => {
    if (!group || selected.size === 0) return;
    setWorking(true);
    setError('');
    try {
      await onImport([...selected]);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '导入失败，请重试。');
      setWorking(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!working) onClose();
      }}
      title="从 Inbox 导入"
      subtitle={group ? `选择要放进「${group.name}」的词，可多选。` : undefined}
      size="medium"
      icon={<ListPlus size={19} />}
      footer={
        <>
          <span className="modal-hint">
            <Inbox size={12} />
            已选 {selected.size} 个
          </span>
          <div className="modal-actions">
            <button type="button" className="ghost-button" onClick={onClose} disabled={working}>
              取消
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => void confirm()}
              disabled={working || selected.size === 0}
            >
              {working ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
              {working
                ? '导入中…'
                : selected.size > 0
                  ? `导入 ${selected.size} 个词`
                  : '导入'}
            </button>
          </div>
        </>
      }
    >
      <div className="import-dialog">
        <div className="import-toolbar">
          <label className="search-field">
            <Search size={15} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索 Inbox 单词…"
              aria-label="搜索要导入的单词"
            />
          </label>
          <button type="button" className="ghost-button small" onClick={toggleAll}>
            {allSelected ? '取消全选' : '全选'}
          </button>
        </div>

        {candidates.length === 0 ? (
          <div className="import-empty">
            <Inbox size={24} />
            <h3>{search.trim() ? '没有匹配的单词' : '没有可导入的词'}</h3>
            <p>
              {search.trim()
                ? '换一个关键词试试。'
                : 'Inbox 里的词都已经在这个词库里，或者还没有新词。'}
            </p>
          </div>
        ) : (
          <>
            <div className="import-summary">
              <span>Inbox 中可加入此词库</span>
              <span>{candidates.length} 个</span>
            </div>
            <div className="import-list" role="list">
              {candidates.map((word) => {
                const checked = selected.has(word.id);
                return (
                  <button
                    type="button"
                    key={word.id}
                    className={cn('import-row', checked && 'is-selected')}
                    onClick={() => toggle(word.id)}
                    role="listitem"
                    aria-pressed={checked}
                  >
                    <span className={cn('import-check', checked && 'is-checked')}>
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="import-word">
                      <span className="import-term-line">
                        <strong>{word.term}</strong>
                        {word.phonetic && <span>{word.phonetic}</span>}
                      </span>
                      <span className="import-preview">
                        {truncate(word.preview || '还没有释义', 88)}
                      </span>
                    </span>
                    <span className="import-time">{relativeTime(word.createdAt)}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {error && <p className="field-help appearance-error">{error}</p>}
      </div>
    </Modal>
  );
}
