import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderPlus,
  Loader2,
  Newspaper,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ArticleDetail,
  ArticleMeta,
  ArticleSource,
  BookMeta,
  BookChapter,
  RefreshProgress,
} from './core/types';
import {
  deleteBook,
  getBook,
  importBook,
  listBooks,
  updateBookProgress,
} from './core/books';
import {
  addSource,
  deleteArticle,
  getArticle,
  listArticles,
  listSources,
  refreshArticles,
  removeSource,
} from './core/articles';
import { Modal } from '../components/Dialogs';
import { ReaderPane } from './ReaderPane';
import { cn, relativeTime } from '../utils';
import './reading.css';

type ReadingMode = 'articles' | 'books';
type ToastKind = 'success' | 'error' | 'info';

interface ReadingViewProps {
  onAddWord: (term: string, context: string) => Promise<void>;
  onTranslate: (text: string) => Promise<string>;
  onToast: (message: string, kind?: ToastKind) => void;
}

interface OpenBook {
  meta: BookMeta;
  chapters: BookChapter[];
}

interface ReadingSession {
  mode: ReadingMode;
  bookId?: string;
  articleId?: string;
}

const SESSION_KEY = 'vnote.reading.session.v1';

function readSession(): ReadingSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReadingSession;
    if (parsed.mode !== 'articles' && parsed.mode !== 'books') return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveSession(session: ReadingSession | null): void {
  try {
    if (!session) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // sessionStorage is a convenience; reading still works without it.
  }
}

function articleDate(iso: string): string {
  if (!iso) return '未知日期';
  return relativeTime(iso);
}

export function ReadingView({ onAddWord, onTranslate, onToast }: ReadingViewProps) {
  const [mode, setMode] = useState<ReadingMode>('articles');
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [articles, setArticles] = useState<ArticleMeta[]>([]);
  const [sources, setSources] = useState<ArticleSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [modeLoading, setModeLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshProgress, setRefreshProgress] = useState<RefreshProgress | null>(null);
  const [importing, setImporting] = useState(false);
  const [activeSource, setActiveSource] = useState('all');
  const [openBook, setOpenBook] = useState<OpenBook | null>(null);
  const [openArticle, setOpenArticle] = useState<ArticleDetail | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [sourceError, setSourceError] = useState('');
  const [sourceSaving, setSourceSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const restoredRef = useRef(false);

  const loadBooks = async () => {
    setBooks(await listBooks());
  };

  const loadArticles = async () => {
    setArticles(await listArticles());
  };

  const loadSources = async () => {
    setSources(await listSources());
  };

  const openBookById = async (id: string) => {
    setModeLoading(true);
    try {
      const result = await getBook(id);
      if (!result) {
        onToast('这本书已经被删除了。', 'error');
        saveSession(null);
        return;
      }
      setMode('books');
      setOpenArticle(null);
      setOpenBook(result);
      saveSession({ mode: 'books', bookId: id });
    } catch (error) {
      onToast(error instanceof Error ? error.message : '打开书籍失败。', 'error');
    } finally {
      setModeLoading(false);
    }
  };

  const openArticleById = async (id: string) => {
    setModeLoading(true);
    try {
      const result = await getArticle(id);
      if (!result) {
        onToast('这篇文章已经被删除了。', 'error');
        saveSession(null);
        return;
      }
      setMode('articles');
      setOpenBook(null);
      setOpenArticle(result);
      saveSession({ mode: 'articles', articleId: id });
    } catch (error) {
      onToast(error instanceof Error ? error.message : '打开文章失败。', 'error');
    } finally {
      setModeLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [bookList, articleList, sourceList] = await Promise.all([
          listBooks(),
          listArticles(),
          listSources(),
        ]);
        if (cancelled) return;
        setBooks(bookList);
        setArticles(articleList);
        setSources(sourceList);
        const session = readSession();
        if (session?.mode) setMode(session.mode);
        if (session?.bookId) {
          await openBookById(session.bookId);
        } else if (session?.articleId) {
          await openArticleById(session.articleId);
        }
      } catch (error) {
        if (!cancelled) {
          onToast(error instanceof Error ? error.message : '读取本地阅读数据失败。', 'error');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          restoredRef.current = true;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!restoredRef.current) return;
    if (openBook) saveSession({ mode: 'books', bookId: openBook.meta.id });
    else if (openArticle) saveSession({ mode: 'articles', articleId: openArticle.id });
    else saveSession({ mode });
  }, [mode, openBook?.meta.id, openArticle?.id]);

  const closeReader = () => {
    if (openBook) void loadBooks();
    setOpenBook(null);
    setOpenArticle(null);
    saveSession({ mode });
  };

  const handleImport = async (file: File | undefined) => {
    if (!file || importing) return;
    setImporting(true);
    try {
      const imported = await importBook(file);
      await loadBooks();
      setMode('books');
      setOpenArticle(null);
      setOpenBook({ meta: imported.book, chapters: imported.chapters });
      saveSession({ mode: 'books', bookId: imported.book.id });
      onToast(`《${imported.book.title}》已导入，共 ${imported.book.chapterCount} 章。`, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '导入失败，请检查文件格式。', 'error');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshProgress({ done: 0, total: 0, label: '准备拉取…' });
    try {
      const result = await refreshArticles((progress) => setRefreshProgress(progress));
      await loadArticles();
      if (result.added > 0) {
        onToast(`新增 ${result.added} 篇文章，已缓存到本机。`, 'success');
      } else {
        onToast('已经是最新文章了。', 'info');
      }
      if (result.errors.length > 0) {
        onToast(result.errors[0], 'error');
      }
    } catch (error) {
      onToast(error instanceof Error ? error.message : '刷新文章失败。', 'error');
    } finally {
      setRefreshing(false);
      setRefreshProgress(null);
    }
  };

  const removeArticle = async (article: ArticleMeta) => {
    if (!window.confirm(`删除已缓存的《${article.title}》？`)) return;
    await deleteArticle(article.id);
    await loadArticles();
    onToast('文章已从缓存中删除。', 'info');
  };

  const removeBook = async (book: BookMeta) => {
    if (!window.confirm(`删除《${book.title}》？阅读进度也会一起删除。`)) return;
    await deleteBook(book.id);
    await loadBooks();
    onToast('书籍已删除。', 'info');
  };

  const handleAddSource = async () => {
    setSourceSaving(true);
    setSourceError('');
    try {
      const source = await addSource(newSourceName, newSourceUrl);
      await loadSources();
      setNewSourceName('');
      setNewSourceUrl('');
      onToast(`RSS 源「${source.name}」已添加。`, 'success');
    } catch (error) {
      setSourceError(error instanceof Error ? error.message : '添加 RSS 源失败。');
    } finally {
      setSourceSaving(false);
    }
  };

  const handleRemoveSource = async (source: ArticleSource) => {
    if (source.builtin) return;
    try {
      await removeSource(source.id);
      await loadSources();
      onToast('RSS 源已删除。', 'info');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '删除 RSS 源失败。', 'error');
    }
  };

  const visibleArticles =
    activeSource === 'all' ? articles : articles.filter((item) => item.sourceId === activeSource);

  if (loading || modeLoading) {
    return (
      <section className="reading-view">
        <div className="reading-loading">
          <Loader2 size={18} className="spin" />
          正在打开阅读空间…
        </div>
      </section>
    );
  }

  if (openBook) {
    return (
      <ReaderPane
        title={openBook.meta.title}
        subtitle={
          [openBook.meta.author, `${openBook.meta.chapterCount} 章`].filter(Boolean).join(' · ')
        }
        meta={<span className="reader-source">导入的 {openBook.meta.format.toUpperCase()}</span>}
        chapters={openBook.chapters}
        initialChapter={openBook.meta.progress.chapter}
        initialScroll={openBook.meta.progress.scroll}
        onBack={closeReader}
        onAddWord={onAddWord}
        onTranslate={onTranslate}
        onProgress={(chapter, scroll) => {
          setOpenBook((current) =>
            current
              ? { ...current, meta: { ...current.meta, progress: { chapter, scroll } } }
              : current,
          );
          void updateBookProgress(openBook.meta.id, { chapter, scroll });
        }}
      />
    );
  }

  if (openArticle) {
    return (
      <ReaderPane
        title={openArticle.title}
        subtitle={openArticle.sourceName}
        meta={
          <>
            <span>{articleDate(openArticle.publishedAt)}</span>
            {openArticle.url && (
              <a href={openArticle.url} target="_blank" rel="noreferrer" className="reader-link">
                原文
                <ExternalLink size={11} />
              </a>
            )}
          </>
        }
        chapters={[{ title: openArticle.title, paragraphs: openArticle.paragraphs }]}
        onBack={closeReader}
        onAddWord={onAddWord}
        onTranslate={onTranslate}
      />
    );
  }

  return (
    <section className="reading-view">
      <div className="reading-scroll">
        <header className="reading-header">
          <div className="library-eyebrow">
            <span className="eyebrow-dot tone-all" />
            READING SPACE
          </div>
          <div className="reading-title-row">
            <h1>阅读</h1>
            <span className="library-chinese">边读边攒词</span>
          </div>
          <p className="reading-description">
            导入自己的书，或从 RSS 拉取最新英文文章；选中单词即可翻译，或直接收进 Inbox。
          </p>

          <div className="reading-toolbar">
            <div className="reading-tabs">
              <button
                type="button"
                className={cn('reading-tab', mode === 'articles' && 'is-active')}
                onClick={() => setMode('articles')}
              >
                <Newspaper size={15} />
                文章
                <span>{articles.length}</span>
              </button>
              <button
                type="button"
                className={cn('reading-tab', mode === 'books' && 'is-active')}
                onClick={() => setMode('books')}
              >
                <BookOpen size={15} />
                书库
                <span>{books.length}</span>
              </button>
            </div>

            <div className="reading-actions">
              {mode === 'articles' ? (
                <>
                  <button type="button" className="ghost-button" onClick={() => setSourcesOpen(true)}>
                    <FolderPlus size={14} />
                    管理源
                  </button>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => void handleRefresh()}
                    disabled={refreshing}
                  >
                    <RefreshCw size={14} className={cn(refreshing && 'spin')} />
                    {refreshing ? '获取中…' : '刷新文章'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => fileRef.current?.click()}
                  disabled={importing}
                >
                  {importing ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                  {importing ? '解析中…' : '导入书籍'}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".epub,.txt,application/epub+zip,text/plain"
                hidden
                onChange={(event) => void handleImport(event.target.files?.[0])}
              />
            </div>
          </div>

          {refreshing && refreshProgress && (
            <div className="reading-progress">
              <div className="reading-progress-text">
                <Loader2 size={12} className="spin" />
                {refreshProgress.label}
              </div>
              <div className="reading-progress-track">
                <span
                  style={{
                    width: `${
                      refreshProgress.total > 0
                        ? Math.round((refreshProgress.done / refreshProgress.total) * 100)
                        : 8
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </header>

        <div className="reading-content">
          {mode === 'articles' ? (
            <>
              <div className="source-filter">
                <button
                  type="button"
                  className={cn('source-chip', activeSource === 'all' && 'is-active')}
                  onClick={() => setActiveSource('all')}
                >
                  全部
                </button>
                {sources.map((source) => (
                  <button
                    type="button"
                    key={source.id}
                    className={cn('source-chip', activeSource === source.id && 'is-active')}
                    onClick={() => setActiveSource(source.id)}
                  >
                    {source.name}
                  </button>
                ))}
              </div>

              {visibleArticles.length === 0 ? (
                <div className="empty-state reading-empty">
                  <div className="empty-mark">
                    <Newspaper size={24} />
                  </div>
                  <h2>还没有缓存文章</h2>
                  <p>点击「刷新文章」从 NPR、ScienceDaily、Phys.org、Ars Technica 拉取最新英文文章。</p>
                  <button type="button" className="primary-button" onClick={() => void handleRefresh()}>
                    <RefreshCw size={15} />
                    拉取最新文章
                  </button>
                </div>
              ) : (
                <div className="article-list">
                  {visibleArticles.map((article) => (
                    <article
                      className="article-card"
                      key={article.id}
                      onClick={() => void openArticleById(article.id)}
                    >
                      <div className="article-meta">
                        <span className="article-source">{article.sourceName}</span>
                        <span>{articleDate(article.publishedAt)}</span>
                        <span className="article-cached">已缓存</span>
                      </div>
                      <h3>{article.title}</h3>
                      {article.excerpt && <p>{article.excerpt}</p>}
                      <div className="article-card-foot">
                        <span className="article-read">
                          阅读
                          <ChevronRight size={14} />
                        </span>
                        <button
                          type="button"
                          className="article-delete"
                          onClick={(event) => {
                            event.stopPropagation();
                            void removeArticle(article);
                          }}
                          aria-label="删除缓存文章"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          ) : books.length === 0 ? (
            <div className="empty-state reading-empty">
              <div className="empty-mark">
                <BookOpen size={24} />
              </div>
              <h2>书库还是空的</h2>
              <p>导入 EPUB 或 TXT 电子书。阅读时选中单词，同样可以翻译或加入 Inbox。</p>
              <button
                type="button"
                className="primary-button"
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={15} />
                导入第一本书
              </button>
            </div>
          ) : (
            <div className="book-grid">
              {books.map((book) => {
                const progress =
                  book.chapterCount > 0
                    ? Math.min(
                        100,
                        Math.round(((book.progress.chapter + 1) / book.chapterCount) * 100),
                      )
                    : 0;
                return (
                  <article
                    className="book-card"
                    key={book.id}
                    onClick={() => void openBookById(book.id)}
                  >
                    <div className={cn('book-cover', `format-${book.format}`)}>
                      <span>{book.title.slice(0, 1).toUpperCase()}</span>
                      <small>{book.format.toUpperCase()}</small>
                    </div>
                    <div className="book-info">
                      <h3>{book.title}</h3>
                      <p>{book.author || '未知作者'}</p>
                      <div className="book-bottom">
                        <span>
                          {book.chapterCount} 章 · {progress}%
                        </span>
                        <button
                          type="button"
                          className="article-delete"
                          onClick={(event) => {
                            event.stopPropagation();
                            void removeBook(book);
                          }}
                          aria-label="删除书籍"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <div className="book-progress">
                        <span style={{ width: `${progress}%` }} />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <p className="reading-disclaimer">
          <FileText size={12} />
          RSS 文章来自公开订阅源，仅用于个人阅读学习。书籍与文章保存在本机浏览器存储中。
        </p>
      </div>

      <Modal
        open={sourcesOpen}
        onClose={() => setSourcesOpen(false)}
        title="文章源"
        subtitle="内置 4 个可访问的英文 RSS 源，也可以添加自己的 RSS。"
        icon={<FolderPlus size={18} />}
      >
        <div className="source-manager">
          {sources.map((source) => (
            <div className="source-row" key={source.id}>
              <div>
                <strong>{source.name}</strong>
                <span>{source.url}</span>
              </div>
              <span className="source-tag">{source.builtin ? '内置' : '自定义'}</span>
              {!source.builtin && (
                <button
                  type="button"
                  className="icon-button danger-hover"
                  onClick={() => void handleRemoveSource(source)}
                  aria-label="删除 RSS 源"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}

          <div className="source-add">
            <h3>
              <Plus size={14} />
              添加 RSS 源
            </h3>
            <label className="field">
              <span className="field-label">名称</span>
              <input
                value={newSourceName}
                onChange={(event) => setNewSourceName(event.target.value)}
                placeholder="例如：The Conversation"
              />
            </label>
            <label className="field">
              <span className="field-label">RSS 地址</span>
              <input
                value={newSourceUrl}
                onChange={(event) => setNewSourceUrl(event.target.value)}
                placeholder="https://example.com/feed.xml"
                spellCheck={false}
              />
            </label>
            {sourceError && <p className="field-help source-error">{sourceError}</p>}
            <button
              type="button"
              className="secondary-button"
              onClick={() => void handleAddSource()}
              disabled={sourceSaving || !newSourceName.trim() || !newSourceUrl.trim()}
            >
              {sourceSaving ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
              添加
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
