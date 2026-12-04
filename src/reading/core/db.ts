/**
 * IndexedDB layer for the reading feature.
 *
 * One database (`vnote-reading`, version 1) with five object stores:
 * `books` (BookMeta), `bookChapters` (StoredBookChapter), `articles`
 * (ArticleDetail), `sources` (ArticleSource) and `meta` (small key/value
 * records). Chapter text only lives in `bookChapters`, so the book list records
 * stay small and fast to read.
 */

export const READING_DB_NAME = 'vnote-reading';
export const READING_DB_VERSION = 1;

export const BOOKS_STORE = 'books';
export const BOOK_CHAPTERS_STORE = 'bookChapters';
export const ARTICLES_STORE = 'articles';
export const SOURCES_STORE = 'sources';
export const META_STORE = 'meta';

/** One chapter record; keyed by `${bookId}:${index}` so a whole book is one range. */
export interface StoredBookChapter {
  key: string;
  bookId: string;
  index: number;
  title: string;
  paragraphs: string[];
}

interface MetaRecord {
  key: string;
  value: unknown;
}

export type StoreGetter = (name: string) => IDBObjectStore;

let databasePromise: Promise<IDBDatabase> | null = null;

function createDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB，无法保存阅读数据。'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(READING_DB_NAME, READING_DB_VERSION);
    } catch (error) {
      reject(error instanceof Error ? error : new Error('无法打开本地阅读数据库。'));
      return;
    }
    request.onupgradeneeded = () => upgradeDatabase(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地阅读数据库。'));
    request.onblocked = () =>
      reject(new Error('本地阅读数据库被其他页面占用，请关闭其他标签页后重试。'));
  });
}

function upgradeDatabase(database: IDBDatabase): void {
  if (!database.objectStoreNames.contains(BOOKS_STORE)) {
    database.createObjectStore(BOOKS_STORE, { keyPath: 'id' });
  }
  if (!database.objectStoreNames.contains(BOOK_CHAPTERS_STORE)) {
    const chapters = database.createObjectStore(BOOK_CHAPTERS_STORE, { keyPath: 'key' });
    chapters.createIndex('bookId', 'bookId', { unique: false });
  }
  if (!database.objectStoreNames.contains(ARTICLES_STORE)) {
    const articles = database.createObjectStore(ARTICLES_STORE, { keyPath: 'id' });
    articles.createIndex('url', 'url', { unique: false });
    articles.createIndex('fetchedAt', 'fetchedAt', { unique: false });
  }
  if (!database.objectStoreNames.contains(SOURCES_STORE)) {
    database.createObjectStore(SOURCES_STORE, { keyPath: 'id' });
  }
  if (!database.objectStoreNames.contains(META_STORE)) {
    database.createObjectStore(META_STORE, { keyPath: 'key' });
  }
}

/** Open (and cache) the reading database. */
export function openReadingDatabase(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = createDatabase().catch((error: unknown) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('本地数据库操作失败。'));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('本地数据库事务失败。'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('本地数据库事务被取消。'));
  });
}

/**
 * Run `action` inside a single transaction and resolve after it commits.
 * Awaiting IndexedDB request promises inside `action` keeps the transaction
 * alive, so this is safe for read-then-write sequences in one transaction.
 */
export async function withStores<T>(
  storeNames: string | string[],
  mode: IDBTransactionMode,
  action: (store: StoreGetter) => T | Promise<T>,
): Promise<T> {
  const database = await openReadingDatabase();
  const transaction = database.transaction(storeNames, mode);
  const completed = transactionComplete(transaction);
  let result: T;
  try {
    result = await action((name) => transaction.objectStore(name));
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // The transaction may already be finished or aborted.
    }
    completed.catch(() => undefined);
    throw error;
  }
  await completed;
  return result;
}

export function readAll<T>(
  storeName: string,
  query: IDBValidKey | IDBKeyRange | null = null,
  count?: number,
): Promise<T[]> {
  return withStores(storeName, 'readonly', (store) =>
    requestResult<T[]>(store(storeName).getAll(query, count)),
  );
}

export async function readOne<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  return withStores(storeName, 'readonly', (store) =>
    requestResult<T | undefined>(store(storeName).get(key)),
  );
}

export async function putRecord(
  storeName: string,
  value: unknown,
  key?: IDBValidKey,
): Promise<void> {
  await withStores(storeName, 'readwrite', (store) => {
    const objectStore = store(storeName);
    if (key === undefined) objectStore.put(value);
    else objectStore.put(value, key);
  });
}

export async function deleteRecord(storeName: string, key: IDBValidKey): Promise<void> {
  await withStores(storeName, 'readwrite', (store) => {
    store(storeName).delete(key);
  });
}

export async function clearStore(storeName: string): Promise<void> {
  await withStores(storeName, 'readwrite', (store) => {
    store(storeName).clear();
  });
}

export function readIndexedRecords<T>(
  storeName: string,
  indexName: string,
  query: IDBValidKey | IDBKeyRange,
): Promise<T[]> {
  return withStores(storeName, 'readonly', (store) =>
    requestResult<T[]>(store(storeName).index(indexName).getAll(query)),
  );
}

export function readIndexedKeys(
  storeName: string,
  indexName: string,
  query: IDBValidKey | IDBKeyRange,
): Promise<IDBValidKey[]> {
  return withStores(storeName, 'readonly', (store) =>
    requestResult<IDBValidKey[]>(store(storeName).index(indexName).getAllKeys(query)),
  );
}

export async function readMeta<T>(key: string): Promise<T | undefined> {
  const record = await readOne<MetaRecord>(META_STORE, key);
  return record ? (record.value as T) : undefined;
}

export async function writeMeta(key: string, value: unknown): Promise<void> {
  await putRecord(META_STORE, { key, value } satisfies MetaRecord);
}
