import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArchiveRestore,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  GitBranch,
  ImagePlus,
  KeyRound,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, type SettingsInput } from '../api';
import {
  DEFAULT_APPEARANCE,
  contrastRatio,
  fileToBackground,
  normalizeHexColor,
  readableTextColor,
  type AppearanceSettings,
} from '../appearance';
import {
  BACKGROUND_PALETTE_GROUPS,
  TEXT_PALETTE_GROUPS,
} from './ColorPalette';
import { ColorPickerDialog } from './ColorPickerDialog';
import { isNativeApp } from '../platform';
import type { AppSettings, LibraryGroup } from '../types';
import type { UpdateInfo } from '../updates';
import { APP_VERSION, GITHUB_APK_URL } from '../version';
import { cn } from '../utils';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'small' | 'medium';
  icon?: ReactNode;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'medium',
  icon,
  className,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={cn('modal', `modal-${size}`, className)} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <div className="modal-heading">
            {icon && <span className="modal-icon">{icon}</span>}
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="form-error">
      <AlertCircle size={15} />
      <span>{message}</span>
    </div>
  );
}

interface AddWordDialogProps {
  open: boolean;
  groups: LibraryGroup[];
  presetGroupId?: string;
  onClose: () => void;
  onSubmit: (input: { term: string; groupIds: string[]; note: string; context: string }) => Promise<void>;
}

export function AddWordDialog({ open, groups, presetGroupId, onClose, onSubmit }: AddWordDialogProps) {
  const [term, setTerm] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [context, setContext] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setTerm('');
    setSelectedGroups(presetGroupId ? [presetGroupId] : []);
    setNote('');
    setContext('');
    setError('');
    setSaving(false);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open, presetGroupId]);

  const toggleGroup = (id: string) => {
    setSelectedGroups((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = term.trim();
    if (!clean) {
      setError('先写下一个单词。');
      inputRef.current?.focus();
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({ term: clean, groupIds: selectedGroups, note: note.trim(), context: context.trim() });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '记录失败，请稍后再试。');
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="记录一个单词"
      subtitle="先收进来，释义和发音会自动补齐。"
      icon={<Plus size={19} />}
      footer={
        <>
          <span className="modal-hint">按 Enter 快速收词</span>
          <div className="modal-actions">
            <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>
              取消
            </button>
            <button type="submit" form="add-word-form" className="primary-button" disabled={saving}>
              {saving ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
              {saving ? '正在收进笔记本…' : '收进笔记本'}
            </button>
          </div>
        </>
      }
    >
      <form id="add-word-form" onSubmit={handleSubmit}>
        <label className="field">
          <span className="field-label">单词</span>
          <input
            ref={inputRef}
            className="word-input"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="e.g. serendipity"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={80}
          />
        </label>

        <div className="field">
          <span className="field-label">
            <Folder size={13} />
            收进自定义词库
            <span className="field-optional">可选，可多选</span>
          </span>
          {groups.length > 0 ? (
            <div className="group-choice-list">
              {groups.map((group) => {
                const active = selectedGroups.includes(group.id);
                return (
                  <button
                    type="button"
                    key={group.id}
                    className={cn('group-choice', active && 'is-active')}
                    onClick={() => toggleGroup(group.id)}
                  >
                    <span className="group-choice-check">{active && <Check size={12} />}</span>
                    {group.name}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="field-help">还没有自定义词库，单词会直接进入 Inbox。你可以在左侧新建分类。</p>
          )}
          <p className="field-help">
            不论选不选分类，单词都会先放进 <strong>Inbox</strong>；标记掌握后会进入 Done。
          </p>
        </div>

        <div className="field-grid">
          <label className="field">
            <span className="field-label">
              笔记 <span className="field-optional">可选</span>
            </span>
            <textarea
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="记下它的意思、搭配，或任何第一印象…"
            />
          </label>
          <label className="field">
            <span className="field-label">
              遇见它的地方 <span className="field-optional">可选</span>
            </span>
            <textarea
              rows={3}
              value={context}
              onChange={(event) => setContext(event.target.value)}
              placeholder="原句、书名、播客…"
            />
          </label>
        </div>

        <ErrorNote message={error} />
      </form>
    </Modal>
  );
}

interface GroupDialogProps {
  open: boolean;
  mode: 'create' | 'rename';
  group?: LibraryGroup | null;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}

export function GroupDialog({ open, mode, group, onClose, onSubmit }: GroupDialogProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(mode === 'rename' ? group?.name ?? '' : '');
    setError('');
    setSaving(false);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, mode, group]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('给这个词库起个名字吧。');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit(clean);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败。');
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '新建自定义词库' : '重命名词库'}
      subtitle={
        mode === 'create'
          ? '会自动生成对应的 Inbox 和 Done 两个子库。'
          : 'Inbox 和 Done 的对应子库会一起改名。'
      }
      size="small"
      icon={<Folder size={19} />}
      footer={
        <div className="modal-actions push-right">
          <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button type="submit" form="group-form" className="primary-button" disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
            {mode === 'create' ? '创建词库' : '保存名称'}
          </button>
        </div>
      }
    >
      <form id="group-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">词库名称</span>
          <input
            ref={inputRef}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. 雅思 / 小说 / 工作"
            maxLength={24}
          />
        </label>
        <p className="field-help">
          自定义词库是 Inbox 的子集。单词可以同时属于多个分类；标记掌握后会自动出现在对应的 Done 子库。
        </p>
        <ErrorNote message={error} />
      </form>
    </Modal>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确认',
  danger = true,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setWorking(false);
      setError('');
    }
  }, [open]);

  const confirm = async () => {
    setWorking(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作失败。');
      setWorking(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="small"
      icon={<AlertCircle size={19} />}
      footer={
        <div className="modal-actions push-right">
          <button type="button" className="ghost-button" onClick={onClose} disabled={working}>
            取消
          </button>
          <button
            type="button"
            className={cn('primary-button', danger && 'danger-button')}
            onClick={confirm}
            disabled={working}
          >
            {working ? <Loader2 size={16} className="spin" /> : <Check size={16} />}
            {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="confirm-message">{message}</p>
      <ErrorNote message={error} />
    </Modal>
  );
}

type SettingsTab = 'appearance' | 'ai' | 'data' | 'about';

interface SettingsDialogProps {
  open: boolean;
  settings: AppSettings;
  appearance: AppearanceSettings;
  onAppearanceChange: (appearance: AppearanceSettings) => void;
  updateInfo: UpdateInfo | null;
  updateStatus: 'idle' | 'checking' | 'done' | 'error';
  updateError: string;
  onCheckUpdates: () => void;
  onOpenDownload: (url: string) => void;
  onOpenRepo: () => void;
  wordCount: number;
  groupCount: number;
  backupBusy: boolean;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onClose: () => void;
  onSave: (input: SettingsInput) => Promise<void>;
}

function formatBytes(value: number | null): string {
  if (!value) return '';
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function mirrorLabel(url: string): string {
  try {
    const host = new URL(url).hostname;
    if (host.includes('jsdelivr')) return 'jsDelivr';
    if (host.includes('ghproxy')) return 'ghproxy';
    if (host.includes('gitmirror')) return 'gitmirror';
    if (host === 'github.com') return 'GitHub';
    return host;
  } catch {
    return '下载';
  }
}



export function SettingsDialog({
  open,
  settings,
  appearance,
  onAppearanceChange,
  updateInfo,
  updateStatus,
  updateError,
  onCheckUpdates,
  onOpenDownload,
  onOpenRepo,
  wordCount,
  groupCount,
  backupBusy,
  onExportBackup,
  onImportBackup,
  onClose,
  onSave,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [picker, setPicker] = useState<'background' | 'text' | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(settings.llm.baseUrl);
  const [model, setModel] = useState(settings.llm.model);
  const [clearKey, setClearKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [appearanceError, setAppearanceError] = useState('');
  const [processingImage, setProcessingImage] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab('appearance');
    setPicker(null);
    setApiKey('');
    setBaseUrl(settings.llm.baseUrl);
    setModel(settings.llm.model);
    setClearKey(false);
    setShowKey(false);
    setSaving(false);
    setError('');
    setSaved(false);
    setAppearanceError('');
    setProcessingImage(false);
  }, [open]);

  const updateAppearance = (patch: Partial<AppearanceSettings>) => {
    const backgroundColor = normalizeHexColor(
      patch.backgroundColor ?? appearance.backgroundColor,
      '#f4f0e6',
    );
    let textColor = normalizeHexColor(patch.textColor ?? appearance.textColor);
    if (
      (patch.backgroundColor !== undefined || patch.mode === 'color') &&
      patch.textColor === undefined &&
      contrastRatio(backgroundColor, textColor) < 3.2
    ) {
      textColor = readableTextColor(backgroundColor);
    }
    onAppearanceChange({
      ...appearance,
      ...patch,
      textColor,
      backgroundColor,
    });
  };

  const chooseBackground = async (file: File | undefined) => {
    if (!file || processingImage) return;
    setProcessingImage(true);
    setAppearanceError('');
    try {
      const dataUrl = await fileToBackground(file);
      updateAppearance({ backgroundImage: dataUrl, mode: 'image' });
    } catch (caught) {
      setAppearanceError(caught instanceof Error ? caught.message : '背景图片处理失败。');
    } finally {
      setProcessingImage(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await onSave({
        llm: {
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          ...(clearKey ? { clearApiKey: true } : {}),
        },
      });
      setSaved(true);
      setApiKey('');
      setClearKey(false);
      window.setTimeout(() => setSaved(false), 1800);
    } catch (caught) {
      if (caught instanceof ApiError) setError(caught.message);
      else setError(caught instanceof Error ? caught.message : '保存失败。');
    } finally {
      setSaving(false);
    }
  };

  const keyConfigured = settings.llm.hasApiKey && !clearKey;
  const tabs: Array<{ id: SettingsTab; label: string; icon: ReactNode }> = [
    { id: 'appearance', label: '外观', icon: <Palette size={15} /> },
    { id: 'ai', label: 'AI 与模型', icon: <Sparkles size={15} /> },
    { id: 'data', label: '数据与备份', icon: <ArchiveRestore size={15} /> },
    { id: 'about', label: '关于与更新', icon: <GitBranch size={15} /> },
  ];

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="设置"
        subtitle="外观、AI、数据与更新"
        size="medium"
        className="settings-modal"
        icon={<Sparkles size={19} />}
        footer={
          <>
            <span className="modal-hint">
              <KeyRound size={12} />
              外观修改即时保存 · Key 仅保存在本机
            </span>
            <div className="modal-actions">
              <button type="button" className="primary-button" onClick={onClose}>
                <Check size={16} />
                完成
              </button>
            </div>
          </>
        }
      >
        <div className="settings-layout">
          <nav className="settings-nav" role="tablist" aria-label="设置分类">
            {tabs.map((item) => (
              <button
                type="button"
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                className={cn('settings-nav-item', tab === item.id && 'is-active')}
                onClick={() => setTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="settings-pages">
            {tab === 'appearance' && (
              <div className="settings-page">
                <div className="settings-page-head">
                  <div>
                    <h3>外观</h3>
                    <p>背景、文字和侧边栏</p>
                  </div>
                  <button
                    type="button"
                    className="inline-link"
                    onClick={() => {
                      setAppearanceError('');
                      onAppearanceChange({ ...DEFAULT_APPEARANCE });
                    }}
                  >
                    <RotateCcw size={12} />
                    恢复默认
                  </button>
                </div>

                <section className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <strong>背景模式</strong>
                      <span>纯色或图片</span>
                    </div>
                    <div className="mini-segmented" role="tablist" aria-label="背景模式">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={appearance.mode === 'color'}
                        className={cn(appearance.mode === 'color' && 'is-active')}
                        onClick={() => updateAppearance({ mode: 'color' })}
                      >
                        纯色
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={appearance.mode === 'image'}
                        className={cn(appearance.mode === 'image' && 'is-active')}
                        onClick={() => updateAppearance({ mode: 'image' })}
                      >
                        图片
                      </button>
                    </div>
                  </div>

                  {appearance.mode === 'color' ? (
                    <>
                      <button
                        type="button"
                        className="settings-row settings-row-button"
                        onClick={() => setPicker('background')}
                      >
                        <div className="settings-row-text">
                          <strong>背景颜色</strong>
                          <span>纸张系 / 浅色系 / 深色系 / 莫兰迪</span>
                        </div>
                        <span className="settings-value">
                          <i
                            className="color-dot"
                            style={{ backgroundColor: appearance.backgroundColor }}
                          />
                          <code>{appearance.backgroundColor.toUpperCase()}</code>
                          <ChevronRight size={15} />
                        </span>
                      </button>

                      <label className="settings-row settings-row-switch">
                        <div className="settings-row-text">
                          <strong>应用到侧边栏</strong>
                          <span>保留深色渐变，只叠加所选背景色</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={appearance.applyToSidebar}
                          onChange={(event) =>
                            updateAppearance({ applyToSidebar: event.target.checked })
                          }
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <div className="settings-row settings-image-row">
                        <div
                          className="settings-image-preview"
                          style={{
                            backgroundColor: appearance.backgroundColor,
                            ...(appearance.backgroundImage
                              ? { backgroundImage: `url("${appearance.backgroundImage}")` }
                              : {}),
                          }}
                        >
                          {!appearance.backgroundImage && <span>未选择图片</span>}
                        </div>
                        <div className="settings-image-actions">
                          <label className="secondary-button small appearance-upload">
                            {processingImage ? (
                              <Loader2 size={14} className="spin" />
                            ) : (
                              <ImagePlus size={14} />
                            )}
                            {processingImage
                              ? '处理中…'
                              : appearance.backgroundImage
                                ? '更换图片'
                                : '选择图片'}
                            <input
                              type="file"
                              accept="image/*"
                              hidden
                              onChange={(event) => {
                                void chooseBackground(event.target.files?.[0]);
                                event.currentTarget.value = '';
                              }}
                            />
                          </label>
                          {appearance.backgroundImage && (
                            <button
                              type="button"
                              className="ghost-button small"
                              onClick={() =>
                                updateAppearance({ backgroundImage: null, mode: 'color' })
                              }
                            >
                              <X size={13} />
                              移除
                            </button>
                          )}
                        </div>
                      </div>
                      <label className="settings-row settings-slider-row">
                        <div className="settings-row-text">
                          <strong>背景蒙层</strong>
                          <span>让图片上的文字更清晰</span>
                        </div>
                        <div className="settings-slider-control">
                          <input
                            type="range"
                            min={0}
                            max={80}
                            step={5}
                            value={Math.round(appearance.overlay * 100)}
                            onChange={(event) =>
                              updateAppearance({ overlay: Number(event.target.value) / 100 })
                            }
                          />
                          <span>{Math.round(appearance.overlay * 100)}%</span>
                        </div>
                      </label>
                    </>
                  )}
                </section>

                <section className="settings-card">
                  <button
                    type="button"
                    className="settings-row settings-row-button"
                    onClick={() => setPicker('text')}
                  >
                    <div className="settings-row-text">
                      <strong>文字颜色</strong>
                      <span>浅色文字自动切换深色面板</span>
                    </div>
                    <span className="settings-value">
                      <i
                        className="color-dot"
                        style={{ backgroundColor: appearance.textColor }}
                      />
                      <code>{appearance.textColor.toUpperCase()}</code>
                      <ChevronRight size={15} />
                    </span>
                  </button>
                </section>

                {appearanceError && (
                  <p className="field-help appearance-error">{appearanceError}</p>
                )}
                <p className="settings-footnote">外观修改会立即预览并自动保存。</p>
              </div>
            )}

            {tab === 'ai' && (
              <form id="settings-ai-form" className="settings-page" onSubmit={submit}>
                <div className="settings-page-head">
                  <div>
                    <h3>AI 与模型</h3>
                    <p>DeepSeek（兼容 OpenAI 接口）</p>
                  </div>
                  <a
                    className="inline-link"
                    href="https://platform.deepseek.com/api_keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    获取 API Key
                    <ExternalLink size={12} />
                  </a>
                </div>

                <section className="settings-card">
                  <label className="field">
                    <span className="field-label">
                      API Key
                      {settings.llm.apiKeySource === 'env' && (
                        <span className="tag">来自环境变量</span>
                      )}
                      {settings.llm.apiKeySource === 'settings' && <span className="tag">已保存</span>}
                    </span>
                    <div className="secret-input">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        placeholder={keyConfigured ? '已配置，留空保持不变' : 'sk-...'}
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="secret-toggle"
                        onClick={() => setShowKey((value) => !value)}
                        aria-label={showKey ? '隐藏 Key' : '显示 Key'}
                      >
                        {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </label>

                  {settings.llm.hasApiKey && (
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={clearKey}
                        onChange={(event) => setClearKey(event.target.checked)}
                      />
                      <span>清除本机已保存的 API Key</span>
                    </label>
                  )}

                  <div className="field-grid">
                    <label className="field">
                      <span className="field-label">Base URL</span>
                      <input
                        value={baseUrl}
                        onChange={(event) => setBaseUrl(event.target.value)}
                        placeholder="https://api.deepseek.com"
                        spellCheck={false}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">模型</span>
                      <input
                        value={model}
                        onChange={(event) => setModel(event.target.value)}
                        placeholder="deepseek-chat"
                        spellCheck={false}
                      />
                    </label>
                  </div>

                  <div className="settings-form-actions">
                    <button type="submit" className="primary-button" disabled={saving}>
                      {saving ? (
                        <Loader2 size={16} className="spin" />
                      ) : (
                        <Check size={16} />
                      )}
                      {saving ? '保存中…' : saved ? '已保存' : '保存 AI 设置'}
                    </button>
                  </div>
                </section>

                <p className="settings-footnote">
                  Key 只保存在本机，不会进入学习记录导出文件。
                </p>
                <ErrorNote message={error} />
              </form>
            )}

            {tab === 'data' && (
              <div className="settings-page">
                <div className="settings-page-head">
                  <div>
                    <h3>数据与备份</h3>
                    <p>学习记录可以导出、迁移和合并</p>
                  </div>
                </div>

                <section className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <strong>当前学习记录</strong>
                      <span>单词、笔记、词库、词典缓存和 AI 对话</span>
                    </div>
                    <span className="settings-count">
                      {wordCount} 词 · {groupCount} 词库
                    </span>
                  </div>
                  <div className="settings-data-actions">
                    <button
                      type="button"
                      className="secondary-button small"
                      onClick={onExportBackup}
                      disabled={backupBusy}
                    >
                      <Download size={13} />
                      导出学习记录
                    </button>
                    <label
                      className={cn(
                        'secondary-button small backup-upload',
                        backupBusy && 'is-busy',
                      )}
                    >
                      <Upload size={13} />
                      导入学习记录
                      <input
                        type="file"
                        accept=".json,application/json"
                        hidden
                        disabled={backupBusy}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) onImportBackup(file);
                          event.currentTarget.value = '';
                        }}
                      />
                    </label>
                  </div>
                </section>

                <div className="settings-note">
                  {isNativeApp ? (
                    <p>
                      <strong>数据只保存在这台手机上。</strong>
                      单词、笔记、AI 对话和 API Key 都存在 App 的私有存储中，卸载 App
                      会一并删除。
                    </p>
                  ) : (
                    <p>
                      <strong>数据只在这台电脑上。</strong>
                      单词、笔记和词典缓存保存在 <code>data/vnote.json</code>。API Key
                      也保存在本地文件中，请勿把 data 目录分享给别人。
                    </p>
                  )}
                  <p>学习记录不包含 API Key、书籍和文章缓存、外观背景图片。</p>
                </div>
              </div>
            )}

            {tab === 'about' && (
              <div className="settings-page">
                <div className="settings-page-head">
                  <div>
                    <h3>关于与更新</h3>
                    <p>当前版本 v{APP_VERSION}</p>
                  </div>
                </div>

                <section className="settings-card">
                  <div className="update-card">
                    {updateStatus === 'checking' ? (
                      <div className="update-line">
                        <RefreshCw size={15} className="spin" />
                        <span>正在连接 GitHub 检查更新…</span>
                      </div>
                    ) : updateStatus === 'error' ? (
                      <div className="update-line is-error">
                        <AlertCircle size={15} />
                        <span>{updateError || '检查更新失败，请稍后再试。'}</span>
                      </div>
                    ) : updateInfo?.updateAvailable ? (
                      <>
                        <div className="update-line is-available">
                          <Download size={15} />
                          <span>
                            发现新版本 <strong>v{updateInfo.latestVersion}</strong>
                          </span>
                        </div>
                        <p className="update-detail">
                          当前 v{APP_VERSION}
                          {updateInfo.size ? ` · ${formatBytes(updateInfo.size)}` : ''}
                          {updateInfo.sha256
                            ? ` · SHA-256 ${updateInfo.sha256.slice(0, 12)}…`
                            : ''}
                          {updateInfo.commitSha ? ` · 提交 ${updateInfo.commitSha}` : ''}
                        </p>
                        {updateInfo.notes && <p className="update-notes">{updateInfo.notes}</p>}
                        <div className="update-actions">
                          <button
                            type="button"
                            className="primary-button small"
                            onClick={() =>
                              onOpenDownload(updateInfo.urls[0] ?? updateInfo.downloadUrl)
                            }
                          >
                            <Download size={14} />
                            {updateInfo.urls.length > 1 ? '镜像下载 APK' : '下载 APK'}
                          </button>
                          <button
                            type="button"
                            className="secondary-button small"
                            onClick={() => onOpenDownload(GITHUB_APK_URL)}
                          >
                            GitHub 原地址
                          </button>
                        </div>
                        {updateInfo.urls.length > 1 && (
                          <div className="mirror-lines">
                            <span>线路：</span>
                            {updateInfo.urls.map((url) => (
                              <button
                                type="button"
                                key={url}
                                className="mirror-link"
                                title={url}
                                onClick={() => onOpenDownload(url)}
                              >
                                {mirrorLabel(url)}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    ) : updateInfo ? (
                      <>
                        <div className="update-line is-current">
                          <Check size={15} />
                          <span>已是最新版本</span>
                        </div>
                        <p className="update-detail">
                          当前 v{APP_VERSION} · GitHub v{updateInfo.latestVersion}
                          {updateInfo.commitSha ? ` · 最新提交 ${updateInfo.commitSha}` : ''}
                        </p>
                      </>
                    ) : (
                      <div className="update-line">
                        <GitBranch size={15} />
                        <span>从 GitHub 获取最新版本信息</span>
                      </div>
                    )}
                  </div>

                  <div className="about-actions">
                    <button
                      type="button"
                      className="secondary-button small"
                      onClick={onCheckUpdates}
                      disabled={updateStatus === 'checking'}
                    >
                      <RefreshCw size={13} className={cn(updateStatus === 'checking' && 'spin')} />
                      检查更新
                    </button>
                    <button
                      type="button"
                      className="ghost-button small"
                      onClick={onOpenRepo}
                    >
                      <GitBranch size={13} />
                      GitHub 仓库
                    </button>
                  </div>
                </section>

                <p className="settings-footnote">
                  版本信息来自公开的 GitHub 仓库；镜像只是加速下载，不会自动安装。
                </p>
              </div>
            )}
          </div>
        </div>
      </Modal>

      {picker && (
        <ColorPickerDialog
          open
          title={picker === 'background' ? '选择背景颜色' : '选择文字颜色'}
          value={picker === 'background' ? appearance.backgroundColor : appearance.textColor}
          groups={picker === 'background' ? BACKGROUND_PALETTE_GROUPS : TEXT_PALETTE_GROUPS}
          onClose={() => setPicker(null)}
          onSelect={(color) => {
            updateAppearance(
              picker === 'background' ? { backgroundColor: color } : { textColor: color },
            );
            setPicker(null);
          }}
        />
      )}
    </>
  );
}
