/**
 * Shared data contracts for the client-side reading feature.
 *
 * Mirrors "阅读数据（客户端 IndexedDB）" in docs/READING_FEATURES.md. Books and
 * cached articles live in IndexedDB (`vnote-reading`); nothing here touches the
 * server or `data/vnote.json`.
 */

export type BookFormat = 'epub' | 'txt';

export interface ReadingProgress {
  /** Zero-based index into the imported chapter list. */
  chapter: number;
  /** Scroll offset inside the chapter (the reader pane stores pixel values). */
  scroll: number;
}

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  chapterCount: number;
  createdAt: string;
  updatedAt: string;
  progress: ReadingProgress;
}

export interface BookChapter {
  title: string;
  paragraphs: string[];
}

export interface ImportedBook {
  book: BookMeta;
  chapters: BookChapter[];
}

export interface ArticleSource {
  id: string;
  name: string;
  url: string;
  builtin: boolean;
}

export interface ArticleMeta {
  id: string;
  title: string;
  url: string;
  sourceId: string;
  sourceName: string;
  publishedAt: string;
  excerpt: string;
  fetchedAt: string;
}

export interface ArticleDetail extends ArticleMeta {
  paragraphs: string[];
}

export interface RefreshProgress {
  done: number;
  total: number;
  label: string;
}

export interface RefreshResult {
  added: number;
  failed: number;
  errors: string[];
}
