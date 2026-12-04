/**
 * DOM helpers shared by the EPUB parser and the RSS/article fetchers.
 *
 * Everything here uses the browser's own `DOMParser`: no sanitising library and
 * no HTML string concatenation is involved, we only harvest text out of a
 * parsed document.
 */

import { dedupeAdjacent } from './util';

/** Collapse whitespace / zero-width characters and trim. */
export function cleanText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseHtmlDocument(htmlText: string): Document {
  return new DOMParser().parseFromString(htmlText, 'text/html');
}

export function hasParserError(document: Document): boolean {
  const rootName = (document.documentElement?.nodeName ?? '').toLowerCase();
  if (rootName === 'parsererror') return true;
  return document.getElementsByTagName('parsererror').length > 0;
}

/** Parse strict XML; throws a readable error when the document is malformed. */
export function parseXmlDocument(xmlText: string): Document {
  const document = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (hasParserError(document)) {
    const detail = cleanText(document.documentElement?.textContent).slice(0, 160);
    throw new Error(detail ? `XML 解析失败：${detail}` : 'XML 解析失败。');
  }
  return document;
}

/** First descendant whose local name (or full tag name) matches `name`. */
export function firstElementByLocalName(root: ParentNode, name: string): Element | null {
  const target = name.toLowerCase();
  for (const element of Array.from(root.querySelectorAll('*'))) {
    const local = (element.localName || element.nodeName).toLowerCase();
    if (local === target || element.nodeName.toLowerCase() === target) return element;
  }
  return null;
}

export function firstTextByLocalName(root: ParentNode, name: string): string {
  return elementText(firstElementByLocalName(root, name));
}

export function elementText(element: Element | null | undefined): string {
  return element ? cleanText(element.textContent) : '';
}

/**
 * Serialise the inner content of an RSS/Atom element as HTML.
 *
 * - Plain text nodes (RSS description, Atom type="html") are already markup
 *   that the parser entity-decoded, so their text content is returned.
 * - Atom type="xhtml" wraps real elements; those are serialised back to markup.
 */
export function elementHtml(element: Element | null | undefined): string {
  if (!element) return '';
  if (element.childElementCount === 0) return element.textContent ?? '';
  const serializer = new XMLSerializer();
  let html = '';
  element.childNodes.forEach((node) => {
    if (node.nodeType === 1) html += serializer.serializeToString(node as Element);
    else html += node.textContent ?? '';
  });
  return html;
}

/** Resolve a possibly relative URL, returning null unless it is http(s). */
export function resolveHttpUrl(href: string | null | undefined, base: string): string | null {
  const raw = (href ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Stable comparison key for dedupe (ignores fragment and a trailing slash). */
export function normalizeUrlForCompare(url: string): string {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

const UNWANTED_SELECTOR = [
  'script',
  'style',
  'noscript',
  'nav',
  'footer',
  'aside',
  'header',
  'form',
  'iframe',
  'svg',
  'canvas',
  'template',
  'button',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="complementary"]',
  '[aria-hidden="true"]',
].join(',');

/** Strip chrome-ish elements before harvesting readable text. */
export function removeUnwantedElements(root: ParentNode): void {
  root.querySelectorAll(UNWANTED_SELECTOR).forEach((element) => element.remove());
}

/** Plain text of an HTML fragment (markup stripped, boilerplate removed). */
export function htmlToPlainText(htmlText: string): string {
  if (!htmlText) return '';
  const document = parseHtmlDocument(htmlText);
  removeUnwantedElements(document);
  return cleanText(document.body?.textContent ?? document.documentElement?.textContent ?? '');
}

export interface ParagraphExtractionOptions {
  /** Minimum paragraph length (in characters) to keep. */
  minLength?: number;
  /** Keep heading elements (h1–h6) as paragraphs (default true). */
  keepHeadings?: boolean;
}

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
const BLOCK_SELECTOR = `p, li, blockquote, pre, figcaption, ${HEADING_SELECTOR}`;

/**
 * Harvest clean paragraphs from a parsed subtree (EPUB chapter body, article
 * body, RSS content). Leaf `<div>`s are treated as paragraphs too, which is
 * common in older EPUB/XHTML files.
 */
export function extractParagraphsFromRoot(
  root: Element,
  options: ParagraphExtractionOptions = {},
): string[] {
  const minLength = options.minLength ?? 2;
  const keepHeadings = options.keepHeadings ?? true;
  const selector = keepHeadings ? BLOCK_SELECTOR : `p, li, blockquote, pre, figcaption`;
  const candidates = Array.from(root.querySelectorAll(`${selector}, div`));
  const paragraphs: string[] = [];
  for (const element of candidates) {
    const tagName = element.tagName.toLowerCase();
    if (tagName === 'div' && element.querySelector(selector)) continue;
    if (element.parentElement?.closest(selector)) continue;
    const text = cleanText(element.textContent);
    if (text.length < minLength) continue;
    paragraphs.push(text);
  }
  if (paragraphs.length === 0) return splitPlainText(root.textContent ?? '', minLength);
  return dedupeAdjacent(paragraphs);
}

function splitPlainText(text: string, minLength: number): string[] {
  const normalised = text.replace(/\r\n?/g, '\n');
  const lines = normalised
    .split(/\n+/)
    .map((line) => cleanText(line))
    .filter((line) => line.length >= minLength);
  if (lines.length > 1) return dedupeAdjacent(lines);
  const single = cleanText(normalised);
  return single.length >= minLength ? [single] : [];
}

/** Parse an HTML fragment and return its clean paragraphs. */
export function extractParagraphsFromHtml(htmlText: string, minLength = 10): string[] {
  if (!htmlText.trim()) return [];
  const document = parseHtmlDocument(htmlText);
  removeUnwantedElements(document);
  const root = document.body ?? document.documentElement;
  if (!root) return [];
  return extractParagraphsFromRoot(root, { minLength });
}

const ARTICLE_ROOT_SELECTORS = [
  'article',
  '[role="main"]',
  'main',
  '.article-body',
  '.article-content',
  '.article__body',
  '.post-content',
  '.entry-content',
  '.story-body',
  '.content-body',
  '#article-body',
  '#article-content',
];

function paragraphTextLength(element: Element): number {
  let length = 0;
  element.querySelectorAll('p, li, blockquote').forEach((paragraph) => {
    length += cleanText(paragraph.textContent).length;
  });
  return length;
}

function selectArticleRoot(document: Document): Element | null {
  let best: Element | null = null;
  let bestScore = 0;
  for (const selector of ARTICLE_ROOT_SELECTORS) {
    for (const element of Array.from(document.querySelectorAll(selector))) {
      const score = paragraphTextLength(element);
      if (score > bestScore) {
        best = element;
        bestScore = score;
      }
    }
  }
  if (best && bestScore >= 200) return best;
  return document.body ?? null;
}

function readArticleTitle(document: Document): string {
  const candidates = [
    document.querySelector('meta[property="og:title"]')?.getAttribute('content'),
    document.querySelector('meta[name="twitter:title"]')?.getAttribute('content'),
    document.querySelector('h1')?.textContent,
    document.querySelector('title')?.textContent,
  ];
  for (const candidate of candidates) {
    const text = cleanText(candidate);
    if (text) return text;
  }
  return '';
}

export interface ExtractedArticle {
  title: string;
  paragraphs: string[];
}

/** Extract the readable body of a fetched article page. */
export function extractArticleFromHtml(htmlText: string): ExtractedArticle {
  const document = parseHtmlDocument(htmlText);
  const title = readArticleTitle(document);
  removeUnwantedElements(document);
  const root = selectArticleRoot(document);
  if (root) {
    // The page title would otherwise be duplicated by the reader heading.
    root.querySelectorAll('h1').forEach((heading) => heading.remove());
    const paragraphs = extractParagraphsFromRoot(root, { minLength: 20 });
    if (paragraphs.length > 0) return { title, paragraphs };
  }
  const body = document.body ?? document.documentElement;
  if (!body) return { title, paragraphs: [] };
  return { title, paragraphs: extractParagraphsFromRoot(body, { minLength: 20 }) };
}
