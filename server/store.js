import { promises as fs } from 'node:fs';
import path from 'node:path';
import { emptyState, normalizeState } from './model.js';
import { isPlainObject } from './util.js';

const CORRUPT_BACKUP_PREFIX = 'vnote.corrupt-';
const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);

async function renameWithRetry(from, to) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      lastError = error;
      if (!RENAME_RETRY_CODES.has(error.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * (attempt + 1)));
    }
  }
  throw lastError;
}

/**
 * JSON-file backed store with atomic, serialized writes.
 * `dataDir` is explicit so the app never accidentally writes to the repo in tests.
 */
export function createStore({ dataDir, fileName = 'vnote.json', logger = console } = {}) {
  if (!dataDir) throw new Error('createStore 需要 dataDir');
  const resolvedDir = path.resolve(dataDir);
  const filePath = path.join(resolvedDir, fileName);
  const cacheDir = path.join(resolvedDir, 'cache', 'dictionary');

  let state = null;
  let writeQueue = Promise.resolve();
  let tmpCounter = 0;

  function ensureState() {
    if (!state) throw new Error('store 尚未初始化，请先调用 init()');
    return state;
  }

  async function writeStateAtomic() {
    const contents = `${JSON.stringify(ensureState(), null, 2)}\n`;
    await fs.mkdir(resolvedDir, { recursive: true });
    const tmpPath = path.join(resolvedDir, `.${fileName}.${process.pid}.${tmpCounter}.tmp`);
    tmpCounter += 1;
    try {
      await fs.writeFile(tmpPath, contents, 'utf8');
      await renameWithRetry(tmpPath, filePath);
    } catch (error) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  /** Queue a write; concurrent callers never trample each other's tmp files. */
  function save() {
    const run = () => writeStateAtomic();
    writeQueue = writeQueue.then(run, run);
    return writeQueue;
  }

  async function backupCorruptFile(reason) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(resolvedDir, `${CORRUPT_BACKUP_PREFIX}${stamp}.json`);
    try {
      await fs.rename(filePath, backupPath);
    } catch (error) {
      throw new Error(
        `数据文件损坏，且自动备份失败（${backupPath}）：${error.message}`,
      );
    }
    logger.error?.(
      `[vnote] 数据文件无法解析，已备份到 ${backupPath}，并创建新的空数据文件。原因：${reason}`,
    );
    return backupPath;
  }

  async function init() {
    await fs.mkdir(resolvedDir, { recursive: true });
    let raw;
    try {
      raw = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      state = emptyState();
      await save();
      return state;
    }

    let parsed = null;
    let parseError = null;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      parseError = error;
    }
    if (!isPlainObject(parsed) || !Array.isArray(parsed.groups) || !Array.isArray(parsed.words)) {
      await backupCorruptFile(parseError?.message ?? '数据结构不是 v1 格式');
      state = emptyState();
      await save();
      return state;
    }

    state = normalizeState(parsed);
    if (parsed.version !== 1) {
      logger.warn?.(`[vnote] 数据文件版本为 ${parsed.version}，已按 v1 结构读取。`);
    }
    // Rewrite once after normalization so dangling ids / defaults are persisted.
    await save();
    return state;
  }

  return {
    init,
    save,
    getState: ensureState,
    getDataDir: () => resolvedDir,
    getFilePath: () => filePath,
    getCacheDir: () => cacheDir,
  };
}
