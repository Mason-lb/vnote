import { useEffect, useState } from 'react';
import { ArchiveRestore, Check, FileJson, Loader2 } from 'lucide-react';
import { Modal } from './Dialogs';
import type { BackupPreview } from '../backup';

interface ImportBackupDialogProps {
  open: boolean;
  preview: BackupPreview | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ImportBackupDialog({
  open,
  preview,
  onClose,
  onConfirm,
}: ImportBackupDialogProps) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setWorking(false);
    setError('');
  }, [open]);

  if (!preview) return null;

  const { summary } = preview;

  const confirm = async () => {
    setWorking(true);
    setError('');
    try {
      await onConfirm();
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
      title="导入学习记录"
      subtitle="会合并到当前数据，不会删除已有单词。"
      size="medium"
      icon={<ArchiveRestore size={19} />}
      footer={
        <>
          <span className="modal-hint">
            <ArchiveRestore size={12} />
            合并导入
          </span>
          <div className="modal-actions">
            <button type="button" className="ghost-button" onClick={onClose} disabled={working}>
              取消
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={() => void confirm()}
              disabled={working}
            >
              {working ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
              {working ? '导入中…' : '合并导入'}
            </button>
          </div>
        </>
      }
    >
      <div className="backup-preview">
        <div className="backup-file">
          <FileJson size={20} />
          <div>
            <strong>{preview.fileName}</strong>
            <span>vnote 学习记录</span>
          </div>
        </div>

        <div className="backup-stats">
          <div>
            <strong>{summary.newWords}</strong>
            <span>新增单词</span>
          </div>
          <div>
            <strong>{summary.mergedWords}</strong>
            <span>合并单词</span>
          </div>
          <div>
            <strong>{summary.newGroups}</strong>
            <span>新增词库</span>
          </div>
        </div>

        <div className="backup-total">
          导入后共 <strong>{summary.totalWords}</strong> 个单词、<strong>{summary.totalGroups}</strong>{' '}
          个词库
        </div>

        <p className="field-help">
          同名单词会合并笔记、语境、自定义词库和 AI 对话；已有学习进度会保留。
        </p>

        {error && <p className="field-help appearance-error">{error}</p>}
      </div>
    </Modal>
  );
}
