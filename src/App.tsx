import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { AlertCircle, Loader2, RotateCcw } from 'lucide-react';
import { ApiError, api, type SettingsInput, type UpdateWordInput, summaryFromWord } from './api';
import { isLocalMode, isNativeApp } from './platform';
import {
  hexToRgba,
  isLightColor,
  loadAppearance,
  saveAppearance,
  type AppearanceSettings,
} from './appearance';
import type {
  AppSettings,
  LibraryGroup,
  LibraryKey,
  PersistedUiState,
  WordDetail,
  WordSummary,
  WordTab,
} from './types';
import {
  cn,
  groupLibraryKey,
  parseLibraryKey,
  prepareWords,
  type SortMode,
} from './utils';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { LibraryView } from './components/LibraryView';
import { WordDetail as WordDetailView } from './components/WordDetail';
import {
  AddWordDialog,
  ConfirmDialog,
  GroupDialog,
  SettingsDialog,
} from './components/Dialogs';
import { ToastStack, type ToastItem, type ToastKind } from './components/Toast';
import { LogoMark } from './components/LogoMark';
import { ReadingView } from './reading/ReadingView';
import { CaptureDialog } from './components/CaptureDialog';
import { ImportWordsDialog } from './components/ImportWordsDialog';
import { ImportBackupDialog } from './components/ImportBackupDialog';
import type { BackupPreview } from './backup';
import { mergeLearningBackups, readLearningBackupFile, saveLearningBackup } from './backup';
import { addCaptureListener, getPendingCapture } from './capture/nativeCapture';
import { openExternal } from './external';
import { checkGitHubUpdate, type UpdateInfo } from './updates';
import { APP_VERSION, GITHUB_REPO_URL } from './version';

const UI_STORAGE_KEY = 'vnote.ui.v1';

type DialogState =
  | { type: 'add-word'; presetGroupId?: string }
  | { type: 'new-group' }
  | { type: 'rename-group'; group: LibraryGroup }
  | { type: 'import-words'; group: LibraryGroup }
  | { type: 'settings' }
  | { type: 'delete-word'; word: WordSummary }
  | { type: 'delete-group'; group: LibraryGroup }
  | { type: 'clear-chat'; word: WordDetail }
  | null;

type UpdateStatus = 'idle' | 'checking' | 'done' | 'error';

function isLibraryKey(value: unknown): value is LibraryKey {
  return (
    value === 'all' ||
    value === 'inbox' ||
    value === 'done' ||
    (typeof value === 'string' && /^group:[^:]+:(inbox|done)$/.test(value))
  );
}

function readPersistedUi(): Partial<PersistedUiState> {
  try {
    const raw = localStorage.getItem(UI_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedUiState>;
    const tabs = Array.isArray(parsed.tabs)
      ? parsed.tabs.filter(
          (tab): tab is WordTab =>
            Boolean(tab) &&
            typeof tab.id === 'string' &&
            typeof tab.term === 'string' &&
            tab.term.length > 0,
        )
      : [];
    return {
      tabs,
      activeTab: typeof parsed.activeTab === 'string' ? parsed.activeTab : 'library',
      activeLibrary: isLibraryKey(parsed.activeLibrary) ? parsed.activeLibrary : 'inbox',
    };
  } catch {
    return {};
  }
}

function messageOf(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}

function BootScreen() {
  return (
    <div className="boot-screen">
      <div className="boot-mark">
        <LogoMark size={58} />
      </div>
      <div className="boot-word">
        vnote<span>.</span>
      </div>
      <div className="boot-loading">
        <Loader2 size={15} className="spin" />
        正在翻开笔记本…
      </div>
      <p className="boot-tagline">用中积累，不专门背单词。</p>
    </div>
  );
}

function BootErrorScreen({
  message,
  onRetry,
  local,
}: {
  message: string;
  onRetry: () => void;
  local: boolean;
}) {
  return (
    <div className="boot-screen boot-error">
      <div className="boot-mark error">
        <AlertCircle size={40} />
      </div>
      <div className="boot-word">
        vnote<span>.</span>
      </div>
      <h1>笔记本没有打开</h1>
      <p>{message}</p>
      <div className="boot-error-help">
        {local ? (
          <span>请重新打开 App；如果仍然失败，可以在系统设置中清除 App 数据后重试。</span>
        ) : (
          <>
            <span>请确认服务正在运行：</span>
            <code>npm start</code>
          </>
        )}
      </div>
      <button type="button" className="primary-button" onClick={onRetry}>
        <RotateCcw size={15} />
        再试一次
      </button>
    </div>
  );
}

export default function App() {
  const [initialUi] = useState(readPersistedUi);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [groups, setGroups] = useState<LibraryGroup[]>([]);
  const [words, setWords] = useState<WordSummary[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [tabs, setTabs] = useState<WordTab[]>([]);
  const [activeTab, setActiveTab] = useState<string>('library');
  const [activeLibrary, setActiveLibrary] = useState<LibraryKey>('inbox');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [details, setDetails] = useState<Record<string, WordDetail>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortMode>('created');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [capture, setCapture] = useState<{ text: string; source?: string } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => loadAppearance());
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>('idle');
  const [updateError, setUpdateError] = useState('');
  const autoUpdateCheckedRef = useRef(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);

  const bootStartedRef = useRef(false);
  const detailsRef = useRef(details);
  const loadingRef = useRef<Set<string>>(new Set());
  const enrichingRef = useRef<Set<string>>(new Set());
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  detailsRef.current = details;

  const pushToast = useCallback((message: string, kind: ToastKind = 'success') => {
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((current) => [...current.slice(-3), { id, kind, message }]);
    const timer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      toastTimersRef.current.delete(id);
    }, 3800);
    toastTimersRef.current.set(id, timer);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const updateAppearance = useCallback(
    (next: AppearanceSettings) => {
      setAppearance(next);
      try {
        saveAppearance(next);
      } catch {
        pushToast('外观设置太大，浏览器未能保存；本次修改仍会生效。', 'error');
      }
    },
    [pushToast],
  );

  const openUrl = useCallback(
    async (url: string) => {
      try {
        await openExternal(url);
      } catch {
        pushToast('无法打开浏览器，请手动访问 GitHub 仓库。', 'error');
      }
    },
    [pushToast],
  );

  const refreshUpdate = useCallback(
    async (silent = false) => {
      setUpdateStatus('checking');
      setUpdateError('');
      try {
        const result = await checkGitHubUpdate(APP_VERSION, !silent);
        setUpdateInfo(result);
        setUpdateStatus('done');
        if (result.updateAvailable) {
          pushToast(
            `发现新版本 v${result.latestVersion}，可在「设置 → 关于与更新」查看。`,
            'info',
          );
        }
      } catch (caught) {
        setUpdateStatus('error');
        const message = caught instanceof Error ? caught.message : '检查更新失败。';
        setUpdateError(message);
        if (!silent) pushToast(message, 'error');
      }
    },
    [pushToast],
  );

  useEffect(() => {
    if (!settings || autoUpdateCheckedRef.current) return;
    autoUpdateCheckedRef.current = true;
    void refreshUpdate(true);
  }, [refreshUpdate, settings]);

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer);
      toastTimersRef.current.clear();
    };
  }, []);

  const boot = useCallback(async () => {
    setBooting(true);
    setBootError('');
    try {
      const data = await api.state();
      setGroups(data.groups);
      setWords(data.words);
      setSettings(data.settings);

      const wordIds = new Set(data.words.map((word) => word.id));
      const validTabs = (initialUi.tabs ?? []).filter((tab) => wordIds.has(tab.id));
      setTabs(validTabs);

      const groupIds = new Set(data.groups.map((group) => group.id));
      const savedLibrary = initialUi.activeLibrary;
      const savedLibraryValid =
        savedLibrary &&
        (() => {
          const parsed = parseLibraryKey(savedLibrary);
          return !parsed.groupId || groupIds.has(parsed.groupId);
        })();
      setActiveLibrary(savedLibraryValid ? savedLibrary : 'inbox');

      const savedActive = initialUi.activeTab;
      setActiveTab(
        savedActive &&
          (savedActive === 'library' ||
            savedActive === 'reading' ||
            validTabs.some((tab) => tab.id === savedActive))
          ? savedActive
          : 'library',
      );
      setExpandedGroups(new Set(data.groups.map((group) => group.id)));
      setBooting(false);
    } catch (caught) {
      setBootError(messageOf(caught, '无法连接到 vnote 服务。'));
      setBooting(false);
    }
  }, [initialUi]);

  useEffect(() => {
    if (bootStartedRef.current) return;
    bootStartedRef.current = true;
    void boot();
  }, [boot]);

  const applyWord = useCallback((word: WordDetail) => {
    setDetails((current) => ({ ...current, [word.id]: word }));
    const summary = summaryFromWord(word);
    setWords((current) => {
      const index = current.findIndex((item) => item.id === word.id);
      if (index === -1) return [summary, ...current];
      const next = [...current];
      next[index] = summary;
      return next;
    });
    setTabs((current) =>
      current.map((tab) => (tab.id === word.id ? { ...tab, term: word.term } : tab)),
    );
    setDetailErrors((current) => {
      if (!(word.id in current)) return current;
      const next = { ...current };
      delete next[word.id];
      return next;
    });
  }, []);

  const loadDetail = useCallback(
    async (id: string, force = false) => {
      if (loadingRef.current.has(id)) return;
      if (!force && detailsRef.current[id]) return;
      loadingRef.current.add(id);
      setDetailLoading((current) => ({ ...current, [id]: true }));
      setDetailErrors((current) => {
        if (!(id in current)) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
      try {
        const detail = await api.getWord(id);
        applyWord(detail);
      } catch (caught) {
        const message = messageOf(caught, '无法加载这个单词。');
        setDetailErrors((current) => ({ ...current, [id]: message }));
        pushToast(message, 'error');
      } finally {
        loadingRef.current.delete(id);
        setDetailLoading((current) => ({ ...current, [id]: false }));
      }
    },
    [applyWord, pushToast],
  );

  useEffect(() => {
    if (booting || !settings) return;
    if (activeTab === 'library' || activeTab === 'reading') return;
    if (!tabs.some((tab) => tab.id === activeTab)) {
      setActiveTab('library');
      return;
    }
    if (
      !details[activeTab] &&
      !detailLoading[activeTab] &&
      !detailErrors[activeTab]
    ) {
      void loadDetail(activeTab);
    }
  }, [booting, settings, activeTab, tabs, details, detailLoading, detailErrors, loadDetail]);

  useEffect(() => {
    if (booting || !settings) return;
    try {
      localStorage.setItem(
        UI_STORAGE_KEY,
        JSON.stringify({
          tabs,
          activeTab,
          activeLibrary,
        } satisfies PersistedUiState),
      );
    } catch {
      // Private browsing or a full quota should not break the notebook.
    }
  }, [tabs, activeTab, activeLibrary, booting, settings]);

  useEffect(() => {
    if (booting || !settings) return;
    const params = new URLSearchParams(window.location.search);
    const text = params.get('capture');
    if (!text || !text.trim()) return;
    setCapture({
      text: text.slice(0, 5000),
      source: params.get('source') || '浏览器选中内容',
    });
    params.delete('capture');
    params.delete('source');
    const query = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  }, [booting, settings]);

  useEffect(() => {
    if (!isNativeApp) return;
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      const text = detail?.text?.trim();
      if (text) setCapture({ text, source: '阅读器选中内容' });
    };
    window.addEventListener('vnote-native-selection', handler);
    return () => window.removeEventListener('vnote-native-selection', handler);
  }, []);

  useEffect(() => {
    if (!isNativeApp) return;
    let disposed = false;
    let removeListener: (() => void) | null = null;

    void getPendingCapture().then((text) => {
      if (!disposed && text) {
        setCapture({ text, source: 'Android 其他应用' });
      }
    });
    void addCaptureListener((text) => {
      if (!disposed) setCapture({ text, source: 'Android 其他应用' });
    }).then((remove) => {
      if (disposed) remove();
      else removeListener = remove;
    });

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);

  const openAddDialog = useCallback(() => {
    const parsed = parseLibraryKey(activeLibrary);
    setDialog({ type: 'add-word', presetGroupId: parsed.groupId });
  }, [activeLibrary]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"]'),
      );

      if (dialog) {
        if (event.key === 'Escape') setSidebarOpen(false);
        return;
      }

      if (
        (event.key === 'n' || event.key === 'N') &&
        !typing &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        openAddDialog();
        return;
      }

      if (event.key === '/' && !typing) {
        const input = document.querySelector<HTMLInputElement>('.search-field input');
        if (input) {
          event.preventDefault();
          input.focus();
        }
        return;
      }

      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dialog, openAddDialog]);

  const selectLibrary = useCallback((key: LibraryKey) => {
    setActiveLibrary(key);
    setActiveTab('library');
    setSearch('');
    setSidebarOpen(false);
  }, []);

  const openWord = useCallback(
    (word: WordSummary) => {
      setTabs((current) =>
        current.some((tab) => tab.id === word.id)
          ? current
          : [...current, { id: word.id, term: word.term }],
      );
      setActiveTab(word.id);
      setSidebarOpen(false);
      if (!detailsRef.current[word.id]) void loadDetail(word.id);
    },
    [loadDetail],
  );

  const closeTab = useCallback(
    (id: string) => {
      const index = tabs.findIndex((tab) => tab.id === id);
      const next = tabs.filter((tab) => tab.id !== id);
      setTabs(next);
      if (activeTab === id) {
        const fallbackIndex = Math.min(Math.max(index, 0), Math.max(next.length - 1, 0));
        setActiveTab(next[fallbackIndex]?.id ?? 'library');
      }
    },
    [tabs, activeTab],
  );

  useEffect(() => {
    if (!isNativeApp) return;
    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    void CapacitorApp.addListener('backButton', () => {
      if (capture) {
        setCapture(null);
        return;
      }
      if (dialog) {
        setDialog(null);
        return;
      }
      if (sidebarOpen) {
        setSidebarOpen(false);
        return;
      }
      if (activeTab !== 'library') {
        setActiveTab('library');
        return;
      }
      void CapacitorApp.exitApp();
    }).then((registered) => {
      if (disposed) void registered.remove();
      else handle = registered;
    });

    return () => {
      disposed = true;
      void handle?.remove();
    };
  }, [capture, dialog, sidebarOpen, activeTab]);

  const toggleMastered = useCallback(
    async (word: WordSummary) => {
      const nextStatus = word.status === 'learning' ? 'mastered' : 'learning';
      try {
        const updated = await api.updateWord(word.id, { status: nextStatus });
        applyWord(updated);
        if (updated.status === 'mastered') {
          pushToast(
            updated.groupIds.length > 0
              ? `「${updated.term}」已移到 Done，并同步到对应的自定义 Done 子库。`
              : `「${updated.term}」已移到 Done。`,
            'success',
          );
        } else {
          pushToast(`「${updated.term}」已放回 Inbox。`, 'info');
        }
      } catch (caught) {
        pushToast(messageOf(caught, '标记失败，请重试。'), 'error');
      }
    },
    [applyWord, pushToast],
  );

  const patchWord = useCallback(
    async (id: string, patch: UpdateWordInput) => {
      const updated = await api.updateWord(id, patch);
      applyWord(updated);
      return updated;
    },
    [applyWord],
  );

  const enrichWord = useCallback(
    async (id: string) => {
      if (enrichingRef.current.has(id)) return;
      enrichingRef.current.add(id);
      setDetails((current) => {
        const word = current[id];
        if (!word) return current;
        return {
          ...current,
          [id]: { ...word, dictionaryStatus: 'loading', dictionaryError: '' },
        };
      });
      try {
        const result = await api.enrichWord(id);
        applyWord(result.word);
      } catch (caught) {
        const message = messageOf(caught, '获取释义失败，请稍后重试。');
        const payload =
          caught instanceof ApiError
            ? (caught.payload as { word?: WordDetail } | undefined)
            : undefined;
        if (payload?.word) {
          applyWord(payload.word);
        } else {
          setDetails((current) => {
            const word = current[id];
            if (!word) return current;
            return {
              ...current,
              [id]: {
                ...word,
                dictionaryStatus: 'error',
                dictionaryError: message,
              },
            };
          });
        }
        pushToast(message, 'error');
      } finally {
        enrichingRef.current.delete(id);
      }
    },
    [applyWord, pushToast],
  );

  const createWord = useCallback(
    async (input: { term: string; groupIds: string[]; note: string; context: string }) => {
      const result = await api.createWord(input);
      applyWord(result.word);
      setTabs((current) =>
        current.some((tab) => tab.id === result.word.id)
          ? current
          : [...current, { id: result.word.id, term: result.word.term }],
      );
      setActiveTab(result.word.id);
      setSidebarOpen(false);
      if (result.created) {
        pushToast(`「${result.word.term}」已收进笔记本，正在获取释义…`, 'success');
      } else {
        pushToast(`「${result.word.term}」已经在笔记本里，已为你打开。`, 'info');
      }
      if (!result.word.dictionary) void enrichWord(result.word.id);
    },
    [applyWord, enrichWord, pushToast],
  );

  const quickCaptureWord = useCallback(
    async (term: string, context: string) => {
      const result = await api.createWord({ term, groupIds: [], note: '', context });
      applyWord(result.word);
      setTabs((current) =>
        current.some((tab) => tab.id === result.word.id)
          ? current
          : [...current, { id: result.word.id, term: result.word.term }],
      );
      setActiveTab(result.word.id);
      setSidebarOpen(false);
      setCapture(null);
      pushToast(
        result.created
          ? `「${result.word.term}」已加入 Inbox，正在获取释义…`
          : `「${result.word.term}」已经在笔记本里，已为你打开。`,
        'success',
      );
      if (!result.word.dictionary) void enrichWord(result.word.id);
    },
    [applyWord, enrichWord, pushToast],
  );

  const translateText = useCallback(async (text: string) => {
    const result = await api.translate(text);
    return result.translation;
  }, []);

  const openReading = useCallback(() => {
    setActiveTab('reading');
    setSidebarOpen(false);
  }, []);

  const createGroup = useCallback(
    async (name: string) => {
      const group = await api.createGroup(name);
      setGroups((current) => [...current, group]);
      setExpandedGroups((current) => new Set(current).add(group.id));
      setActiveLibrary(groupLibraryKey(group.id, 'inbox'));
      setActiveTab('library');
      pushToast(`自定义词库「${group.name}」已创建。`, 'success');
    },
    [pushToast],
  );

  const renameGroup = useCallback(
    async (group: LibraryGroup, name: string) => {
      const updated = await api.renameGroup(group.id, name);
      setGroups((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      pushToast(`词库已重命名为「${updated.name}」。`, 'success');
    },
    [pushToast],
  );

  const deleteGroup = useCallback(
    async (group: LibraryGroup) => {
      await api.deleteGroup(group.id);
      setGroups((current) => current.filter((item) => item.id !== group.id));
      const strip = <T extends { groupIds: string[] },>(item: T): T => ({
        ...item,
        groupIds: item.groupIds.filter((id) => id !== group.id),
      });
      setWords((current) => current.map(strip));
      setDetails((current) => {
        const next: Record<string, WordDetail> = {};
        for (const [id, word] of Object.entries(current)) next[id] = strip(word);
        return next;
      });
      const parsed = parseLibraryKey(activeLibrary);
      if (parsed.groupId === group.id) {
        setActiveLibrary('inbox');
        setActiveTab('library');
      }
      pushToast(`词库「${group.name}」已删除，单词都还在。`, 'info');
    },
    [activeLibrary, pushToast],
  );

  const openImportWords = useCallback(() => {
    const parsed = parseLibraryKey(activeLibrary);
    if (parsed.scope !== 'group-inbox' || !parsed.groupId) return;
    const group = groups.find((item) => item.id === parsed.groupId);
    if (group) setDialog({ type: 'import-words', group });
  }, [activeLibrary, groups]);

  const importWords = useCallback(
    async (wordIds: string[]) => {
      if (dialog?.type !== 'import-words') return;
      const group = dialog.group;
      const selected = words.filter((word) => wordIds.includes(word.id));
      if (selected.length === 0) return;
      await Promise.all(
        selected.map(async (word) => {
          const updated = await api.updateWord(word.id, {
            groupIds: word.groupIds.includes(group.id)
              ? word.groupIds
              : [...word.groupIds, group.id],
          });
          applyWord(updated);
        }),
      );
      pushToast(`已将 ${selected.length} 个词导入「${group.name}」。`, 'success');
    },
    [applyWord, dialog, pushToast, words],
  );

  const exportBackup = useCallback(async () => {
    setBackupBusy(true);
    try {
      const backup = await api.exportData();
      await saveLearningBackup(backup);
      pushToast('学习记录已导出。', 'success');
    } catch (caught) {
      pushToast(caught instanceof Error ? caught.message : '导出学习记录失败。', 'error');
    } finally {
      setBackupBusy(false);
    }
  }, [pushToast]);

  const chooseBackup = useCallback(
    async (file: File) => {
      setBackupBusy(true);
      try {
        const incoming = await readLearningBackupFile(file);
        const current = await api.exportData();
        const { merged, summary } = mergeLearningBackups(current, incoming);
        setDialog(null);
        setBackupPreview({ fileName: file.name, merged, summary });
      } catch (caught) {
        pushToast(caught instanceof Error ? caught.message : '读取学习记录失败。', 'error');
      } finally {
        setBackupBusy(false);
      }
    },
    [pushToast],
  );

  const confirmImportBackup = useCallback(async () => {
    if (!backupPreview) return;
    const summary = backupPreview.summary;
    setBackupBusy(true);
    try {
      await api.importData(backupPreview.merged);
      const data = await api.state();
      setGroups(data.groups);
      setWords(data.words);
      setSettings(data.settings);
      setDetails({});
      setDetailErrors({});
      setBackupPreview(null);
      pushToast(
        `学习记录已导入：新增 ${summary.newWords} 个词，合并 ${summary.mergedWords} 个词。`,
        'success',
      );
    } finally {
      setBackupBusy(false);
    }
  }, [backupPreview, pushToast]);

  const deleteWord = useCallback(    async (word: WordSummary) => {
      await api.deleteWord(word.id);
      setWords((current) => current.filter((item) => item.id !== word.id));
      setDetails((current) => {
        const next = { ...current };
        delete next[word.id];
        return next;
      });
      const nextTabs = tabs.filter((tab) => tab.id !== word.id);
      setTabs(nextTabs);
      if (activeTab === word.id) {
        const index = tabs.findIndex((tab) => tab.id === word.id);
        const fallbackIndex = Math.min(Math.max(index, 0), Math.max(nextTabs.length - 1, 0));
        setActiveTab(nextTabs[fallbackIndex]?.id ?? 'library');
      }
      pushToast(`「${word.term}」已从笔记本中删除。`, 'info');
    },
    [activeTab, pushToast, tabs],
  );

  const clearChat = useCallback(
    async (word: WordDetail) => {
      const updated = await api.clearChat(word.id);
      applyWord(updated);
      pushToast(`「${word.term}」的 AI 对话已清空。`, 'info');
    },
    [applyWord, pushToast],
  );

  const saveSettings = useCallback(
    async (input: SettingsInput) => {
      const updated = await api.updateSettings(input);
      setSettings(updated);
      pushToast('设置已保存。', 'success');
    },
    [pushToast],
  );

  const refreshWord = useCallback(
    async (id: string) => {
      const word = await api.getWord(id);
      applyWord(word);
    },
    [applyWord],
  );

  const libraryWords = useMemo(
    () => prepareWords(words, activeLibrary, '', 'created'),
    [words, activeLibrary],
  );
  const visibleWords = useMemo(
    () => prepareWords(words, activeLibrary, search, sort),
    [words, activeLibrary, search, sort],
  );

  const lightText = isLightColor(appearance.textColor);
  const hasImageBackground =
    appearance.mode === 'image' && Boolean(appearance.backgroundImage);
  const backgroundIsLight = isLightColor(appearance.backgroundColor);
  const sidebarTint = appearance.applyToSidebar
    ? hexToRgba(appearance.backgroundColor, 0.22)
    : null;

  const workspaceStyle = useMemo<CSSProperties>(() => {
    const text = appearance.textColor;
    const vars: Record<string, string> = {
      '--ink': text,
      '--ink-soft': hexToRgba(text, 0.8),
      '--muted': hexToRgba(text, 0.6),
      '--muted-soft': hexToRgba(text, 0.44),
      '--reader-ink': lightText ? text : 'var(--ink-soft)',
    };
    if (lightText) {
      Object.assign(vars, {
        '--paper': 'rgba(18, 28, 24, 0.5)',
        '--paper-warm': 'rgba(18, 28, 24, 0.74)',
        '--paper-deep': 'rgba(255, 255, 255, 0.08)',
        '--paper-tab': 'rgba(18, 28, 24, 0.7)',
        '--line': 'rgba(255, 255, 255, 0.16)',
        '--line-strong': 'rgba(255, 255, 255, 0.28)',
        '--surface-panel': 'rgba(18, 28, 24, 0.64)',
        '--surface-chat': 'rgba(18, 28, 24, 0.72)',
        '--surface-input': 'rgba(18, 28, 24, 0.55)',
        '--surface-hover': 'rgba(255, 255, 255, 0.07)',
        '--surface-header': 'rgba(18, 28, 24, 0.58)',
        '--reader-bg': 'rgba(18, 28, 24, 0.4)',
        '--green-soft': 'rgba(47, 111, 94, 0.26)',
        '--gold-soft': 'rgba(227, 178, 60, 0.18)',
        '--terracotta-soft': 'rgba(185, 85, 58, 0.24)',
      });
    } else {
      Object.assign(vars, {
        '--surface-panel': 'rgba(250, 247, 239, 0.82)',
        '--surface-chat': '#f7f3e9',
        '--surface-input': 'rgba(250, 247, 239, 0.75)',
        '--surface-hover': 'rgba(250, 247, 239, 0.62)',
        '--surface-header': 'rgba(250, 247, 239, 0.55)',
        '--reader-bg': 'var(--paper)',
      });
    }
    const workspaceBackground = hasImageBackground
      ? 'transparent'
      : lightText && backgroundIsLight
        ? 'var(--forest)'
        : appearance.backgroundColor;
    return { ...vars, backgroundColor: workspaceBackground } as CSSProperties;
  }, [
    appearance.backgroundColor,
    appearance.textColor,
    backgroundIsLight,
    hasImageBackground,
    lightText,
  ]);

  const shellStyle = useMemo<CSSProperties>(() => {
    const base: CSSProperties = { backgroundColor: appearance.backgroundColor };
    if (!hasImageBackground) {
      return { ...base, backgroundImage: 'none' };
    }
    const veil = lightText
      ? `rgba(10, 16, 13, ${appearance.overlay})`
      : `rgba(244, 240, 230, ${appearance.overlay})`;
    return {
      ...base,
      backgroundImage: `linear-gradient(${veil}, ${veil}), url("${appearance.backgroundImage}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    };
  }, [
    appearance.backgroundColor,
    appearance.backgroundImage,
    appearance.overlay,
    hasImageBackground,
    lightText,
  ]);

  if (booting) return <BootScreen />;
  if (!settings) {
    return (
      <BootErrorScreen
        message={bootError || 'vnote 服务没有响应。'}
        onRetry={() => void boot()}
        local={isNativeApp || isLocalMode}
      />
    );
  }

  const isWordTab = activeTab !== 'library' && activeTab !== 'reading';
  const activeWord = isWordTab ? details[activeTab] ?? null : null;
  const activeWordError = isWordTab ? detailErrors[activeTab] ?? '' : '';
  const activeWordLoading = isWordTab && !activeWord && !activeWordError;

  return (
    <div className={cn('app-shell', hasImageBackground && 'has-custom-bg')} style={shellStyle}>
      <Sidebar
        groups={groups}
        sidebarTint={sidebarTint}
        words={words}
        activeLibrary={activeLibrary}
        readingActive={activeTab === 'reading'}
        expandedGroups={expandedGroups}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelectLibrary={selectLibrary}
        onOpenReading={openReading}
        onToggleGroup={(groupId) =>
          setExpandedGroups((current) => {
            const next = new Set(current);
            if (next.has(groupId)) next.delete(groupId);
            else next.add(groupId);
            return next;
          })
        }
        onNewGroup={() => setDialog({ type: 'new-group' })}
        onAddWord={openAddDialog}
        onOpenSettings={() => setDialog({ type: 'settings' })}
        onRenameGroup={(group) => setDialog({ type: 'rename-group', group })}
        onDeleteGroup={(group) => setDialog({ type: 'delete-group', group })}
      />

      <button
        type="button"
        className={cn('sidebar-backdrop', sidebarOpen && 'is-open')}
        onClick={() => setSidebarOpen(false)}
        aria-label="关闭菜单"
        tabIndex={sidebarOpen ? 0 : -1}
      />

      <main
        className="workspace"
        data-text-tone={lightText ? 'light' : 'dark'}
        style={workspaceStyle}
      >
        <TabBar
          tabs={tabs}
          activeTab={activeTab}
          onActivate={(id) => {
            setActiveTab(id);
            if (!detailsRef.current[id]) void loadDetail(id);
          }}
          onClose={closeTab}
          onOpenLibrary={() => setActiveTab('library')}
          onOpenReading={openReading}
          onAddWord={openAddDialog}
          onOpenSidebar={() => setSidebarOpen(true)}
        />

        {isWordTab ? (
          <WordDetailView
            key={activeTab}
            word={activeWord}
            loading={activeWordLoading}
            loadError={activeWordError}
            groups={groups}
            settings={settings}
            onRetryLoad={() => void loadDetail(activeTab, true)}
            onEnrich={() => void enrichWord(activeTab)}
            onPatch={async (patch) => {
              await patchWord(activeTab, patch);
            }}
            onToggleMastered={() => {
              if (activeWord) void toggleMastered(activeWord);
            }}
            onDelete={() => {
              if (activeWord) setDialog({ type: 'delete-word', word: activeWord });
            }}
            onOpenSettings={() => setDialog({ type: 'settings' })}
            onRefresh={() => refreshWord(activeTab)}
            onClearChat={() => {
              if (activeWord) setDialog({ type: 'clear-chat', word: activeWord });
            }}
            onBack={() => setActiveTab('library')}
          />
        ) : activeTab === 'reading' ? (
          <ReadingView
            onAddWord={quickCaptureWord}
            onTranslate={translateText}
            onToast={pushToast}
          />
        ) : (
          <LibraryView
            libraryKey={activeLibrary}
            groups={groups}
            words={visibleWords}
            libraryWords={libraryWords}
            search={search}
            sort={sort}
            onSearchChange={setSearch}
            onSortChange={setSort}
            onOpenWord={openWord}
            onAddWord={openAddDialog}
            onImportWords={openImportWords}
            onToggleMastered={(word) => void toggleMastered(word)}
            onDeleteWord={(word) => setDialog({ type: 'delete-word', word })}
          />
        )}
      </main>

      <AddWordDialog
        open={dialog?.type === 'add-word'}
        groups={groups}
        presetGroupId={dialog?.type === 'add-word' ? dialog.presetGroupId : undefined}
        onClose={() => setDialog(null)}
        onSubmit={createWord}
      />

      <GroupDialog
        open={dialog?.type === 'new-group' || dialog?.type === 'rename-group'}
        mode={dialog?.type === 'rename-group' ? 'rename' : 'create'}
        group={dialog?.type === 'rename-group' ? dialog.group : null}
        onClose={() => setDialog(null)}
        onSubmit={(name) => {
          if (dialog?.type === 'rename-group') return renameGroup(dialog.group, name);
          return createGroup(name);
        }}
      />

      <ImportWordsDialog
        open={dialog?.type === 'import-words'}
        group={dialog?.type === 'import-words' ? dialog.group : null}
        words={words}
        onClose={() => setDialog(null)}
        onImport={importWords}
      />

      <SettingsDialog
        open={dialog?.type === 'settings'}
        settings={settings}
        appearance={appearance}
        onAppearanceChange={updateAppearance}
        updateInfo={updateInfo}
        updateStatus={updateStatus}
        updateError={updateError}
        onCheckUpdates={() => void refreshUpdate(false)}
        onOpenDownload={(url) => void openUrl(url)}
        onOpenRepo={() => void openUrl(GITHUB_REPO_URL)}
        wordCount={words.length}
        groupCount={groups.length}
        backupBusy={backupBusy}
        onExportBackup={() => void exportBackup()}
        onImportBackup={(file) => void chooseBackup(file)}
        onClose={() => setDialog(null)}
        onSave={saveSettings}
      />

      <ImportBackupDialog
        open={backupPreview !== null}
        preview={backupPreview}
        onClose={() => setBackupPreview(null)}
        onConfirm={confirmImportBackup}
      />

      <ConfirmDialog
        open={dialog?.type === 'delete-word'}
        title="删除这个单词？"
        message={
          dialog?.type === 'delete-word'
            ? `「${dialog.word.term}」的词典、笔记和 AI 对话会一起删除，且无法恢复。`
            : ''
        }
        confirmLabel="删除单词"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (dialog?.type === 'delete-word') await deleteWord(dialog.word);
        }}
      />

      <ConfirmDialog
        open={dialog?.type === 'delete-group'}
        title="删除这个词库？"
        message={
          dialog?.type === 'delete-group'
            ? `「${dialog.group.name}」的 Inbox / Done 分组会被删除，里面的单词会保留在总词库中。`
            : ''
        }
        confirmLabel="删除词库"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (dialog?.type === 'delete-group') await deleteGroup(dialog.group);
        }}
      />

      <ConfirmDialog
        open={dialog?.type === 'clear-chat'}
        title="清空 AI 对话？"
        message={
          dialog?.type === 'clear-chat'
            ? `和 AI 关于「${dialog.word.term}」的对话记录会全部删除，词典和笔记不受影响。`
            : ''
        }
        confirmLabel="清空对话"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (dialog?.type === 'clear-chat') await clearChat(dialog.word);
        }}
      />

      <CaptureDialog
        open={Boolean(capture)}
        initialText={capture?.text ?? ''}
        source={capture?.source}
        onClose={() => setCapture(null)}
        onTranslate={translateText}
        onAddWord={quickCaptureWord}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
