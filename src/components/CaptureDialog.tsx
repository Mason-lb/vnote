import { useEffect, useState } from 'react';
import { Check, Copy, Inbox, Languages, Loader2, X } from 'lucide-react';
import { Modal } from './Dialogs';

interface CaptureDialogProps {
  open: boolean;
  initialText: string;
  source?: string;
  onClose: () => void;
  onTranslate: (text: string) => Promise<string>;
  onAddWord: (term: string, context: string) => Promise<void>;
}

function normalizeTerm(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^A-Za-z]+/, '')
    .replace(/[^A-Za-z'’-]+$/, '')
    .slice(0, 80);
}

export function CaptureDialog({
  open,
  initialText,
  source,
  onClose,
  onTranslate,
  onAddWord,
}: CaptureDialogProps) {
  const [text, setText] = useState(initialText);
  const [translation, setTranslation] = useState('');
  const [translating, setTranslating] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [addError, setAddError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setText(initialText);
    setTranslation('');
    setTranslating(false);
    setTranslationError('');
    setAdding(false);
    setAdded(false);
    setAddError('');
    setCopied(false);
  }, [open, initialText]);

  const term = normalizeTerm(text);
  const translate = async () => {
    const value = text.trim();
    if (!value || translating) return;
    setTranslating(true);
    setTranslation('');
    setTranslationError('');
    try {
      setTranslation(await onTranslate(value));
    } catch (error) {
      setTranslationError(error instanceof Error ? error.message : '翻译失败，请稍后重试。');
    } finally {
      setTranslating(false);
    }
  };

  const add = async () => {
    if (!term || adding) return;
    setAdding(true);
    setAddError('');
    try {
      await onAddWord(term, source ? `来自：${source}` : '');
      setAdded(true);
      window.setTimeout(onClose, 500);
    } catch (error) {
      setAddError(error instanceof Error ? error.message : '加入 Inbox 失败，请稍后重试。');
      setAdding(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable; no fatal action.
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="从选中文字取词"
      subtitle="来自 vnote 之外的内容，先在这里确认再处理。"
      icon={<Languages size={19} />}
      footer={
        <>
          <span className="modal-hint">选中内容可以修改后再加入</span>
          <div className="modal-actions">
            <button type="button" className="ghost-button" onClick={translate} disabled={translating}>
              {translating ? <Loader2 size={14} className="spin" /> : <Languages size={14} />}
              翻译
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => void add()}
              disabled={!term || adding || added}
            >
              {adding ? <Loader2 size={15} className="spin" /> : added ? <Check size={15} /> : <Inbox size={15} />}
              {added ? '已加入 Inbox' : '加入 Inbox'}
            </button>
          </div>
        </>
      }
    >
      <div className="capture-dialog">
        <label className="field">
          <span className="field-label">
            选中内容
            <button type="button" className="capture-copy" onClick={() => void copy()}>
              {copied ? <Check size={11} /> : <Copy size={11} />}
              {copied ? '已复制' : '复制'}
            </button>
          </span>
          <textarea
            rows={4}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={5000}
            autoFocus
          />
        </label>

        {source && (
          <p className="capture-source" title={source}>
            <span>来源</span>
            {source}
          </p>
        )}

        {(translation || translationError) && (
          <div className="capture-translation">
            <div className="capture-translation-head">
              <Languages size={13} />
              中文翻译
            </div>
            {translationError ? (
              <p className="capture-error">{translationError}</p>
            ) : (
              <p>{translation}</p>
            )}
          </div>
        )}

        {addError && <p className="capture-error">{addError}</p>}
        {term && term !== text.trim() && (
          <p className="field-help">加入 Inbox 时会使用清理后的单词：<strong>{term}</strong></p>
        )}

        <button type="button" className="capture-close" onClick={onClose} aria-label="关闭">
          <X size={12} />
          关闭
        </button>
      </div>
    </Modal>
  );
}
