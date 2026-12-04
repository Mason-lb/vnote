/**
 * Book library API (EPUB + TXT), backed by IndexedDB (`vnote-reading`).
 *
 * Chapter text is stored in the `bookChapters` store; `books` only holds
 * lightweight metadata (including reading progress), so `listBooks()` stays
 * cheap even for large books.
 */

import {
  BOOKS_STORE,
  BOOK_CHAPTERS_STORE,
  putRecord,
  readAll,
  readIndexedKeys,
  readIndexedRecords,
  readOne,
  withStores,
  type StoredBookChapter,
} from './db';
import { parseEpub } from './epub';
import { decodeTextFile, fileNameToTitle, splitTxtIntoChapters } from './text';
import type { BookChapter, BookFormat, BookMeta, ImportedBook, ReadingProgress } from './types';
import { clamp, finiteNumber, newId, nowIso } from './util';

const EPUB_EXTENSIONS = new Set(['epub']);
const TXT_EXTENSIONS = new Set(['txt', 'text']);

/** Import an EPUB or TXT file into local storage. */
export async function importBook(file: File): Promise<ImportedBook> {
  const buffer = await readFileBuffer(file);
  const format = detectBookFormat(file.name, new Uint8Array(buffer.slice(0, 4)));
  if (!format) throw new Error('仅支持导入 EPUB 或 TXT 格式的书籍。');

  const fallbackTitle = fileNameToTitle(file.name);
  let title = fallbackTitle;
  let author = '';
  let chapters: BookChapter[];

  if (format === 'epub') {
    const parsed = await parseEpub(buffer, fallbackTitle);
    title = parsed.title || fallbackTitle;
    author = parsed.author;
    chapters = parsed.chapters;
  } else {
    chapters = splitTxtIntoChapters(decodeTextFile(buffer));
  }

  const readable = chapters.filter(
    (chapter) =>
      chapter.paragraphs.length > 0 &&
      chapter.paragraphs.some((paragraph) => paragraph.trim().length > 0),
  );
  if (readable.length === 0) throw new Error('没有从文件中解析到可阅读的内容。');

  const now = nowIso();
  const book: BookMeta = {
    id: newId('book-'),
    title: title.trim() || fallbackTitle,
    author: author.trim(),
    format,
    chapterCount: readable.length,
    createdAt: now,
    updatedAt: now,
    progress: { chapter: 0, scroll: 0 },
  };
  await persistBook(book, readable);
  return { book, chapters: readable };
}

export async function listBooks(): Promise<BookMeta[]> {
  const books = await readAll<BookMeta>(BOOKS_STORE);
  return books.sort(
    (a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '') ||
      (b.createdAt || '').localeCompare(a.createdAt || ''),
  );
}

export async function getBook(
  bookId: string,
): Promise<{ meta: BookMeta; chapters: BookChapter[] } | null> {
  const meta = await readOne<BookMeta>(BOOKS_STORE, bookId);
  if (!meta) return null;
  const stored = await readIndexedRecords<StoredBookChapter>(
    BOOK_CHAPTERS_STORE,
    'bookId',
    IDBKeyRange.only(bookId),
  );
  const chapters = stored
    .sort((a, b) => a.index - b.index)
    .map((chapter) => ({ title: chapter.title, paragraphs: chapter.paragraphs }));
  return { meta, chapters };
}

export async function deleteBook(bookId: string): Promise<void> {
  const chapterKeys = await readIndexedKeys(
    BOOK_CHAPTERS_STORE,
    'bookId',
    IDBKeyRange.only(bookId),
  );
  await withStores([BOOKS_STORE, BOOK_CHAPTERS_STORE], 'readwrite', (store) => {
    store(BOOKS_STORE).delete(bookId);
    const chapterStore = store(BOOK_CHAPTERS_STORE);
    for (const key of chapterKeys) chapterStore.delete(key);
  });
}

export async function updateBookProgress(
  bookId: string,
  progress: ReadingProgress,
): Promise<void> {
  const meta = await readOne<BookMeta>(BOOKS_STORE, bookId);
  if (!meta) return; // The book was deleted while the reader was open.
  const maxChapter = Math.max(0, meta.chapterCount - 1);
  const chapter = Math.round(clamp(finiteNumber(progress.chapter, 0), 0, maxChapter));
  const scroll = Math.max(0, finiteNumber(progress.scroll, 0));
  const next: BookMeta = {
    ...meta,
    progress: { chapter, scroll },
    updatedAt: nowIso(),
  };
  await putRecord(BOOKS_STORE, next);
}

async function persistBook(book: BookMeta, chapters: BookChapter[]): Promise<void> {
  await withStores([BOOKS_STORE, BOOK_CHAPTERS_STORE], 'readwrite', (store) => {
    store(BOOKS_STORE).put(book);
    const chapterStore = store(BOOK_CHAPTERS_STORE);
    chapters.forEach((chapter, index) => {
      const record: StoredBookChapter = {
        key: `${book.id}:${index}`,
        bookId: book.id,
        index,
        title: chapter.title,
        paragraphs: chapter.paragraphs,
      };
      chapterStore.put(record);
    });
  });
}

function detectBookFormat(fileName: string, header: Uint8Array): BookFormat | null {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (EPUB_EXTENSIONS.has(extension)) return 'epub';
  if (TXT_EXTENSIONS.has(extension)) return 'txt';
  // Fall back to the ZIP magic number: `PK\x03\x04` / empty / spanned archive.
  if (header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b) return 'epub';
  return null;
}

async function readFileBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error('无法读取书籍文件。'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('无法读取书籍文件。'));
    reader.readAsArrayBuffer(file);
  });
}
