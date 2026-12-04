/**
 * EPUB parsing: JSZip unpack → META-INF/container.xml → OPF → spine → chapters.
 *
 * Only text is extracted; styles, images and fonts are ignored. Scripts/nav and
 * other chrome are removed before paragraphs are harvested.
 */

import JSZip from 'jszip';
import type { BookChapter } from './types';
import {
  cleanText,
  extractParagraphsFromRoot,
  firstTextByLocalName,
  hasParserError,
  parseHtmlDocument,
  parseXmlDocument,
  removeUnwantedElements,
} from './html';

type ZipArchive = Awaited<ReturnType<typeof JSZip.loadAsync>>;
type ZipEntry = JSZip.JSZipObject;

interface ManifestItem {
  href: string;
  mediaType: string;
}

export interface ParsedEpubBook {
  title: string;
  author: string;
  chapters: BookChapter[];
}

const MIN_CHAPTER_TEXT_LENGTH = 20;

export async function parseEpub(
  buffer: ArrayBuffer,
  fallbackTitle: string,
): Promise<ParsedEpubBook> {
  const zip = await loadArchive(buffer);
  const opfPath = await locateOpfPath(zip);
  const opfDocument = await loadOpfDocument(zip, opfPath);
  const opfDirectory = dirname(opfPath);
  const title = firstTextByLocalName(opfDocument, 'title') || fallbackTitle;
  const author = firstTextByLocalName(opfDocument, 'creator');
  const manifest = readManifest(opfDocument, opfDirectory);
  const spinePaths = readSpinePaths(opfDocument, manifest);
  const chapterPaths = spinePaths.length > 0 ? spinePaths : fallbackChapterPaths(manifest);

  const chapters: BookChapter[] = [];
  for (const chapterPath of chapterPaths) {
    const entry = findZipEntry(zip, chapterPath);
    if (!entry) continue;
    let raw: string;
    try {
      raw = await entry.async('string');
    } catch {
      continue;
    }
    const chapter = parseChapterDocument(raw, chapters.length + 1, title);
    if (chapter) chapters.push(chapter);
  }

  const meaningful = chapters.filter(
    (chapter) => chapterTextLength(chapter) >= MIN_CHAPTER_TEXT_LENGTH,
  );
  if (meaningful.length > 0) return { title, author, chapters: meaningful };
  if (chapters.length > 0) return { title, author, chapters };
  throw new Error('EPUB 中没有可阅读的章节内容。');
}

async function loadArchive(buffer: ArrayBuffer): Promise<ZipArchive> {
  try {
    return await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('无法解压 EPUB 文件，文件可能已损坏。');
  }
}

async function locateOpfPath(zip: ZipArchive): Promise<string> {
  const containerEntry = findZipEntry(zip, 'META-INF/container.xml');
  if (containerEntry) {
    try {
      const containerDocument = parseXmlDocument(await containerEntry.async('string'));
      const rootfile = containerDocument.getElementsByTagName('rootfile')[0];
      const fullPath = rootfile?.getAttribute('full-path');
      if (fullPath) return fullPath;
    } catch {
      // Fall through to a directory scan below.
    }
  }
  const guess = Object.keys(zip.files).find((name) => name.toLowerCase().endsWith('.opf'));
  if (guess) return guess;
  throw new Error('EPUB 缺少 OPF 文件，无法解析。');
}

async function loadOpfDocument(zip: ZipArchive, opfPath: string): Promise<Document> {
  const entry = findZipEntry(zip, opfPath);
  if (!entry) throw new Error('EPUB 中找不到 OPF 文件。');
  let raw: string;
  try {
    raw = await entry.async('string');
  } catch {
    throw new Error('无法读取 EPUB 的 OPF 文件。');
  }
  try {
    return parseXmlDocument(raw);
  } catch {
    throw new Error('EPUB 的 OPF 文件格式不正确。');
  }
}

function readManifest(opfDocument: Document, opfDirectory: string): Map<string, ManifestItem> {
  const manifest = new Map<string, ManifestItem>();
  for (const item of Array.from(opfDocument.getElementsByTagName('item'))) {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (!id || !href) continue;
    manifest.set(id, {
      href: normalizeZipPath(opfDirectory, href),
      mediaType: (item.getAttribute('media-type') ?? '').toLowerCase(),
    });
  }
  return manifest;
}

function readSpinePaths(opfDocument: Document, manifest: Map<string, ManifestItem>): string[] {
  const paths: string[] = [];
  for (const itemref of Array.from(opfDocument.getElementsByTagName('itemref'))) {
    const idref = itemref.getAttribute('idref');
    if (!idref) continue;
    const item = manifest.get(idref);
    if (item) paths.push(item.href);
  }
  return paths;
}

function fallbackChapterPaths(manifest: Map<string, ManifestItem>): string[] {
  return Array.from(manifest.values())
    .filter(
      (item) =>
        item.mediaType.includes('xhtml') ||
        item.mediaType === 'text/html' ||
        /\.x?html?$/i.test(item.href),
    )
    .map((item) => item.href)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function parseChapterDocument(
  raw: string,
  fallbackIndex: number,
  bookTitle: string,
): BookChapter | null {
  let document: Document;
  try {
    document = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
    if (hasParserError(document)) document = parseHtmlDocument(raw);
  } catch {
    document = parseHtmlDocument(raw);
  }

  const titleText = cleanText(document.querySelector('title')?.textContent);
  const headingText = cleanText(document.querySelector('h1, h2, h3')?.textContent);
  let chapterTitle = titleText;
  if (!chapterTitle || chapterTitle.toLowerCase() === bookTitle.trim().toLowerCase()) {
    chapterTitle = headingText;
  }
  if (!chapterTitle) chapterTitle = `第 ${fallbackIndex} 章`;

  removeUnwantedElements(document);
  const body = document.body ?? document.documentElement;
  if (!body) return null;
  let paragraphs = extractParagraphsFromRoot(body, { minLength: 2 });
  if (paragraphs[0] === chapterTitle) paragraphs = paragraphs.slice(1);
  if (paragraphs.length === 0) return null;
  return { title: chapterTitle, paragraphs };
}

function chapterTextLength(chapter: BookChapter): number {
  return chapter.paragraphs.reduce((total, paragraph) => total + paragraph.length, 0);
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

function decodeUriSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Resolve an OPF-relative href into a zip entry path (handles `../` and `%20`). */
function normalizeZipPath(baseDirectory: string, href: string): string {
  const withoutFragment = href.split('#')[0].split('?')[0];
  const decoded = decodeUriSafe(withoutFragment);
  const segments = (baseDirectory ? baseDirectory.split('/') : []).concat(decoded.split('/'));
  const output: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      output.pop();
      continue;
    }
    output.push(segment);
  }
  return output.join('/');
}

function normalizeLookupPath(path: string): string {
  return decodeUriSafe(path).replace(/^\.?\//, '').replace(/^\/+/, '');
}

/** Find a zip entry, tolerating case differences, `./` prefixes and URL encoding. */
function findZipEntry(zip: ZipArchive, path: string): ZipEntry | null {
  const cleaned = normalizeLookupPath(path);
  const direct = zip.file(cleaned) ?? zip.file(path);
  if (direct) return direct;
  const target = cleaned.toLowerCase();
  for (const name of Object.keys(zip.files)) {
    if (normalizeLookupPath(name).toLowerCase() !== target) continue;
    const entry = zip.file(name);
    if (entry) return entry;
  }
  return null;
}
