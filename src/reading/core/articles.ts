/**
 * RSS article cache: sources, refresh, list/detail and cleanup.
 *
 * Fetched articles are stored in IndexedDB (`articles` store). List reads strip
 * the `paragraphs` field so the UI only receives lightweight metadata. Cached
 * articles are de-duplicated by URL and trimmed to the newest 80 records.
 */

import {
  ARTICLES_STORE,
  SOURCES_STORE,
  clearStore,
  deleteRecord,
  putRecord,
  readAll,
  readMeta,
  readOne,
  withStores,
  writeMeta,
} from './db';
import { parseFeed, type ParsedFeedItem } from './feed';
import {
  extractArticleFromHtml,
  extractParagraphsFromHtml,
  normalizeUrlForCompare,
} from './html';
import { fetchRemoteText } from './remote';
import type {
  ArticleDetail,
  ArticleMeta,
  ArticleSource,
  RefreshProgress,
  RefreshResult,
} from './types';
import { errorMessage, newId, nowIso, truncate } from './util';

export const DEFAULT_ARTICLE_SOURCES: ArticleSource[] = [
  {
    id: 'npr',
    name: 'NPR World/Top',
    url: 'https://feeds.npr.org/1001/rss.xml',
    builtin: true,
  },
  {
    id: 'sciencedaily',
    name: 'ScienceDaily',
    url: 'https://www.sciencedaily.com/rss/top/science.xml',
    builtin: true,
  },
  {
    id: 'phys-org',
    name: 'Phys.org',
    url: 'https://phys.org/rss-feed/',
    builtin: true,
  },
  {
    id: 'ars-technica',
    name: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    builtin: true,
  },
];

const MAX_ARTICLES = 80;
/** `content:encoded` longer than this is used as-is instead of fetching the page. */
const MIN_RSS_CONTENT_LENGTH = 400;
/** A fetched page must yield at least this much text to replace short RSS content. */
const MIN_PAGE_CONTENT_LENGTH = 200;
const SOURCES_SEEDED_KEY = 'articleSourcesSeeded';
const ARTICLE_ID_PREFIX = 'article:';
const EXCERPT_LENGTH = 200;

export async function listSources(): Promise<ArticleSource[]> {
  await ensureDefaultSources();
  const sources = await readAll<ArticleSource>(SOURCES_STORE);
  return sources.sort(
    (a, b) => sourceRank(a) - sourceRank(b) || a.name.localeCompare(b.name, 'zh-CN'),
  );
}

export async function addSource(name: string, url: string): Promise<ArticleSource> {
  const trimmedName = name.trim();
  if (!trimmedName) throw new Error('请输入订阅源名称。');
  const normalizedUrl = normalizeSourceUrl(url);
  await ensureDefaultSources();
  const existing = await readAll<ArticleSource>(SOURCES_STORE);
  const urlKey = normalizeUrlForCompare(normalizedUrl);
  if (existing.some((source) => normalizeUrlForCompare(source.url) === urlKey)) {
    throw new Error('这个 RSS 源已经添加过了。');
  }
  const source: ArticleSource = {
    id: newId('source-'),
    name: trimmedName,
    url: normalizedUrl,
    builtin: false,
  };
  await putRecord(SOURCES_STORE, source);
  return source;
}

export async function removeSource(id: string): Promise<void> {
  await deleteRecord(SOURCES_STORE, id);
}

export async function listArticles(): Promise<ArticleMeta[]> {
  const stored = await readAll<ArticleDetail>(ARTICLES_STORE);
  return sortArticles(stored).map(toArticleMeta);
}

export async function getArticle(id: string): Promise<ArticleDetail | null> {
  const article = await readOne<ArticleDetail>(ARTICLES_STORE, id);
  return article ?? null;
}

export async function deleteArticle(id: string): Promise<void> {
  await deleteRecord(ARTICLES_STORE, id);
}

export async function clearArticles(): Promise<void> {
  await clearStore(ARTICLES_STORE);
}

/**
 * Refresh every configured source, at most five newest items each.
 * Source-level failures are collected in `errors` instead of rejecting the
 * whole refresh; a body-fetch failure falls back to the RSS description.
 */
export async function refreshArticles(
  onProgress?: (progress: RefreshProgress) => void,
  signal?: AbortSignal,
): Promise<RefreshResult> {
  const sources = await listSources();
  const total = sources.length;
  const result: RefreshResult = { added: 0, failed: 0, errors: [] };
  const fetchedAt = nowIso();
  const existing = await listArticles();
  const knownUrls = new Set(
    existing.map((article) => normalizeUrlForCompare(article.url)),
  );
  const pending: ArticleDetail[] = [];
  let done = 0;

  onProgress?.({
    done: 0,
    total,
    label: total > 0 ? '正在连接订阅源…' : '没有可用的订阅源',
  });

  for (const source of sources) {
    if (signal?.aborted) break;
    onProgress?.({ done, total, label: `正在获取 ${source.name}` });
    try {
      const feedText = await fetchRemoteText(source.url, signal);
      const items = parseFeed(feedText, source.url, fetchedAt);
      for (const item of items) {
        if (signal?.aborted) break;
        const urlKey = normalizeUrlForCompare(item.url);
        if (knownUrls.has(urlKey)) continue;
        knownUrls.add(urlKey);
        const detail = await buildArticleDetail(item, source, fetchedAt, signal, (message) => {
          onProgress?.({ done, total, label: `${source.name} · ${message}` });
        });
        if (!detail) continue;
        pending.push(detail);
        result.added += 1;
      }
    } catch (error) {
      if (signal?.aborted) break;
      result.failed += 1;
      result.errors.push(`${source.name}：${errorMessage(error)}`);
    } finally {
      done += 1;
      if (!signal?.aborted) {
        onProgress?.({ done, total, label: `已完成 ${done}/${total}` });
      }
    }
  }

  if (pending.length > 0) await persistArticles(pending);
  return result;
}

async function ensureDefaultSources(): Promise<void> {
  const seeded = await readMeta<boolean>(SOURCES_SEEDED_KEY);
  if (seeded === true) return;
  const existing = await readAll<ArticleSource>(SOURCES_STORE);
  const existingIds = new Set(existing.map((source) => source.id));
  await withStores(SOURCES_STORE, 'readwrite', (store) => {
    const objectStore = store(SOURCES_STORE);
    for (const source of DEFAULT_ARTICLE_SOURCES) {
      if (!existingIds.has(source.id)) objectStore.put(source);
    }
  });
  await writeMeta(SOURCES_SEEDED_KEY, true);
}

function sourceRank(source: ArticleSource): number {
  const index = DEFAULT_ARTICLE_SOURCES.findIndex((builtin) => builtin.id === source.id);
  if (source.builtin && index >= 0) return index;
  return DEFAULT_ARTICLE_SOURCES.length + 1;
}

function normalizeSourceUrl(raw: string): string {
  const text = raw.trim();
  if (!text) throw new Error('请输入 RSS 地址。');
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('RSS 地址格式不正确。');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('RSS 地址必须以 http 或 https 开头。');
  }
  return parsed.href;
}

async function buildArticleDetail(
  item: ParsedFeedItem,
  source: ArticleSource,
  fetchedAt: string,
  signal: AbortSignal | undefined,
  report: (message: string) => void,
): Promise<ArticleDetail | null> {
  let paragraphs = extractParagraphsFromHtml(item.contentHtml, 2);

  if (totalTextLength(paragraphs) <= MIN_RSS_CONTENT_LENGTH) {
    report('正在抓取正文');
    try {
      const pageHtml = await fetchRemoteText(item.url, signal);
      const extracted = extractArticleFromHtml(pageHtml);
      if (
        extracted.paragraphs.length > 0 &&
        totalTextLength(extracted.paragraphs) >= MIN_PAGE_CONTENT_LENGTH
      ) {
        paragraphs = extracted.paragraphs;
      }
    } catch {
      if (signal?.aborted) return null;
      // Page extraction failed: fall back to the RSS description below.
    }
  }

  if (paragraphs.length === 0) {
    paragraphs = extractParagraphsFromHtml(item.summaryHtml, 10);
  }
  const excerpt = item.excerpt || truncate(paragraphs[0] ?? '', EXCERPT_LENGTH);
  if (paragraphs.length === 0 && excerpt) paragraphs = [excerpt];
  if (paragraphs.length === 0) return null;

  return {
    id: articleId(item.url),
    title: item.title || excerpt.slice(0, 40) || '未命名文章',
    url: item.url,
    sourceId: source.id,
    sourceName: source.name,
    publishedAt: item.publishedAt,
    excerpt,
    fetchedAt,
    paragraphs,
  };
}

async function persistArticles(articles: ArticleDetail[]): Promise<void> {
  await withStores(ARTICLES_STORE, 'readwrite', (store) => {
    const objectStore = store(ARTICLES_STORE);
    for (const article of articles) objectStore.put(article);
  });
  const all = await readAll<ArticleDetail>(ARTICLES_STORE);
  const sorted = sortArticles(all);
  if (sorted.length <= MAX_ARTICLES) return;
  const overflow = sorted.slice(MAX_ARTICLES);
  await withStores(ARTICLES_STORE, 'readwrite', (store) => {
    const objectStore = store(ARTICLES_STORE);
    for (const article of overflow) objectStore.delete(article.id);
  });
}

function sortArticles(articles: ArticleDetail[]): ArticleDetail[] {
  return articles.slice().sort((a, b) => {
    const byFetch = (b.fetchedAt || '').localeCompare(a.fetchedAt || '');
    if (byFetch !== 0) return byFetch;
    const byPublish = (b.publishedAt || '').localeCompare(a.publishedAt || '');
    if (byPublish !== 0) return byPublish;
    return a.id.localeCompare(b.id);
  });
}

function articleId(url: string): string {
  return `${ARTICLE_ID_PREFIX}${normalizeUrlForCompare(url)}`;
}

function toArticleMeta(article: ArticleDetail): ArticleMeta {
  return {
    id: article.id,
    title: article.title,
    url: article.url,
    sourceId: article.sourceId,
    sourceName: article.sourceName,
    publishedAt: article.publishedAt,
    excerpt: article.excerpt,
    fetchedAt: article.fetchedAt,
  };
}

function totalTextLength(paragraphs: string[]): number {
  return paragraphs.reduce((total, paragraph) => total + paragraph.length, 0);
}
