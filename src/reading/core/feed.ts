/**
 * RSS 2.0 / Atom feed parsing.
 *
 * Parsed items are intentionally source-agnostic; articles.ts wraps them into
 * `ArticleMeta` / `ArticleDetail` records. No network access happens here.
 */

import {
  elementHtml,
  elementText,
  htmlToPlainText,
  normalizeUrlForCompare,
  parseHtmlDocument,
  parseXmlDocument,
  resolveHttpUrl,
} from './html';
import { truncate } from './util';

export interface ParsedFeedItem {
  title: string;
  url: string;
  publishedAt: string;
  /** `content:encoded` (RSS) or Atom `<content>`, as HTML. */
  contentHtml: string;
  /** `description` (RSS) or Atom `<summary>`, as HTML. */
  summaryHtml: string;
  excerpt: string;
}

const MAX_ITEMS_PER_SOURCE = 5;
const EXCERPT_LENGTH = 200;

/** Parse a feed document into at most five newest, de-duplicated items. */
export function parseFeed(xmlText: string, feedUrl: string, fetchedAt: string): ParsedFeedItem[] {
  if (!xmlText.trim()) return [];
  let document: Document;
  try {
    document = parseXmlDocument(xmlText);
  } catch {
    // Some feeds are served as text/html; the HTML parser is more forgiving.
    document = parseHtmlDocument(xmlText);
  }
  const items = isAtomDocument(document)
    ? parseAtomEntries(document, feedUrl, fetchedAt)
    : parseRssItems(document, feedUrl, fetchedAt);
  return takeNewest(items);
}

function isAtomDocument(document: Document): boolean {
  const rootName = (document.documentElement?.nodeName ?? '').toLowerCase();
  if (rootName === 'feed') return true;
  if (rootName === 'rss' || rootName === 'rdf' || rootName === 'rdf:rdf') return false;
  const entries = elementsNamed(document, ['entry']).length;
  const items = elementsNamed(document, ['item']).length;
  return entries > 0 && items === 0;
}

function parseRssItems(
  document: Document,
  feedUrl: string,
  fetchedAt: string,
): ParsedFeedItem[] {
  const result: ParsedFeedItem[] = [];
  for (const item of elementsNamed(document, ['item'])) {
    const url = readRssLink(item, feedUrl);
    if (!url) continue;
    result.push(
      buildParsedItem({
        title: readKindTitle(item),
        url,
        publishedAt: resolvePublishedAt(
          firstTextNamed(item, ['pubDate', 'dc:date', 'date', 'published', 'updated']),
          fetchedAt,
        ),
        contentHtml: elementHtml(firstElementNamed(item, ['content:encoded', 'encoded', 'content'])),
        summaryHtml: elementHtml(firstElementNamed(item, ['description', 'summary'])),
      }),
    );
  }
  return result;
}

function parseAtomEntries(
  document: Document,
  feedUrl: string,
  fetchedAt: string,
): ParsedFeedItem[] {
  const result: ParsedFeedItem[] = [];
  for (const entry of elementsNamed(document, ['entry'])) {
    const url = readAtomLink(entry, feedUrl);
    if (!url) continue;
    result.push(
      buildParsedItem({
        title: readKindTitle(entry),
        url,
        publishedAt: resolvePublishedAt(
          firstTextNamed(entry, ['published', 'updated', 'issued', 'pubDate']),
          fetchedAt,
        ),
        contentHtml: elementHtml(firstElementNamed(entry, ['content'])),
        summaryHtml: elementHtml(firstElementNamed(entry, ['summary', 'description'])),
      }),
    );
  }
  return result;
}

function readRssLink(item: Element, feedUrl: string): string | null {
  const linkElement = firstElementNamed(item, ['link']);
  if (linkElement) {
    const href = linkElement.getAttribute('href');
    const url = resolveHttpUrl(href || elementText(linkElement), feedUrl);
    if (url) return url;
  }
  for (const name of ['guid', 'id']) {
    const element = firstElementNamed(item, [name]);
    if (!element) continue;
    const url = resolveHttpUrl(elementText(element), feedUrl);
    if (url) return url;
  }
  return null;
}

function readAtomLink(entry: Element, feedUrl: string): string | null {
  const links = elementsNamed(entry, ['link']);
  const preferred =
    links.find((link) => {
      const rel = (link.getAttribute('rel') ?? '').trim().toLowerCase();
      return rel === '' || rel === 'alternate';
    }) ?? links[0];
  if (preferred) {
    const url = resolveHttpUrl(preferred.getAttribute('href'), feedUrl);
    if (url) return url;
  }
  const idElement = firstElementNamed(entry, ['id']);
  return idElement ? resolveHttpUrl(elementText(idElement), feedUrl) : null;
}

function readKindTitle(item: Element): string {
  const titleElement = firstElementNamed(item, ['title']);
  if (!titleElement) return '';
  const raw = elementText(titleElement);
  return raw.includes('<') ? htmlToPlainText(raw) : raw;
}

function buildParsedItem(input: {
  title: string;
  url: string;
  publishedAt: string;
  contentHtml: string;
  summaryHtml: string;
}): ParsedFeedItem {
  const excerpt = truncate(htmlToPlainText(input.summaryHtml || input.contentHtml), EXCERPT_LENGTH);
  return { ...input, excerpt };
}

function resolvePublishedAt(value: string, fallback: string): string {
  if (!value) return fallback;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : fallback;
}

function takeNewest(items: ParsedFeedItem[]): ParsedFeedItem[] {
  const seen = new Set<string>();
  const unique: { item: ParsedFeedItem; index: number; time: number }[] = [];
  items.forEach((item, index) => {
    const key = normalizeUrlForCompare(item.url);
    if (seen.has(key)) return;
    seen.add(key);
    unique.push({ item, index, time: Date.parse(item.publishedAt) });
  });
  unique.sort((a, b) => {
    const byDate = b.time - a.time;
    if (byDate !== 0) return byDate;
    return a.index - b.index;
  });
  return unique.slice(0, MAX_ITEMS_PER_SOURCE).map(({ item }) => item);
}

/** Elements by local name or full qualified name (handles `dc:date`, `content:encoded`). */
function elementsNamed(root: ParentNode, names: string[]): Element[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  return Array.from(root.querySelectorAll('*')).filter((element) => {
    const local = (element.localName || '').toLowerCase();
    const full = element.nodeName.toLowerCase();
    return wanted.has(local) || wanted.has(full);
  });
}

function firstElementNamed(root: ParentNode, names: string[]): Element | null {
  return elementsNamed(root, names)[0] ?? null;
}

function firstTextNamed(root: ParentNode, names: string[]): string {
  return elementText(firstElementNamed(root, names));
}
