const DB_NAME = 'vnote-native';
const DB_VERSION = 1;
const STORE_NAME = 'vnote';
const STATE_KEY = 'state';
const FALLBACK_KEY = 'vnote.native.state';

const openDatabase = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });

let databasePromise: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = openDatabase().catch((error) => {
      databasePromise = null;
      throw error;
    });
  }
  return databasePromise;
}

function runRequest<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return database().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, mode);
        const request = action(transaction.objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
      }),
  );
}

export async function loadStoredState(): Promise<unknown | null> {
  try {
    const value = await runRequest<unknown>('readonly', (store) => store.get(STATE_KEY));
    if (value !== undefined && value !== null) return value;
  } catch {
    // Fall through to localStorage (e.g. a rare WebView where IndexedDB is disabled).
  }
  try {
    const raw = window.localStorage.getItem(FALLBACK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function persistStoredState(state: unknown): Promise<void> {
  try {
    await runRequest<IDBValidKey>('readwrite', (store) => store.put(state, STATE_KEY));
    return;
  } catch {
    // Fallback: localStorage has a smaller quota, but it is better than losing data.
  }
  window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // Persistence is a best-effort hint on Android WebView.
  }
}
