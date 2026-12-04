import http from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { createStore } from '../server/store.js';

export const silentLogger = {
  log() {},
  info() {},
  warn() {},
  error() {},
  debug() {},
};

export function createRecordingLogger() {
  const entries = [];
  const record = (level) => (...args) => {
    const message = args
      .map((arg) => (arg instanceof Error ? arg.message : typeof arg === 'string' ? arg : JSON.stringify(arg)))
      .join(' ');
    entries.push({ level, message });
  };
  return {
    entries,
    log: record('log'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    debug: record('debug'),
  };
}

export async function makeTempDir(prefix = 'vnote-test-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

export async function removeTempDir(dir) {
  if (!dir) return;
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function makeDictionary(term = 'serendipity', overrides = {}) {
  return {
    word: term,
    phonetic: '/ˌserənˈdɪpəti/',
    phonetics: [{ text: '/ˌserənˈdɪpəti/', audio: '', sourceUrl: '' }],
    meanings: [
      {
        partOfSpeech: 'noun',
        definitions: [
          {
            definition: 'The occurrence of events by chance in a happy or beneficial way.',
            example: 'a fortunate stroke of serendipity',
            synonyms: ['chance'],
            antonyms: [],
          },
        ],
        synonyms: ['chance'],
        antonyms: [],
      },
    ],
    origin: '',
    sourceUrls: ['https://en.wiktionary.org/wiki/serendipity'],
    synonyms: ['chance', 'luck'],
    antonyms: [],
    related: ['serendipitous'],
    chinese: null,
    fetchedAt: new Date().toISOString(),
    source: 'dictionaryapi.dev+datamuse',
    ...overrides,
  };
}

export function createFakeDictionaryService({ dictionary = null, failWith = null, resolver = null } = {}) {
  const service = { calls: [], lookups: 0 };
  service.lookup = async (term) => {
    service.calls.push(term);
    service.lookups += 1;
    if (failWith) throw failWith;
    if (resolver) return resolver(term, service.lookups);
    return dictionary ?? makeDictionary(term);
  };
  return service;
}

export function createFakeLlmService({
  chunks = ['Hello', ', ', 'world'],
  failAfter = null,
  failWith = null,
  delayMs = 0,
  completeReply = 'done',
  failCompleteWith = null,
} = {}) {
  const service = { calls: [], completeCalls: [], aborted: false };
  service.complete = async (params) => {
    service.completeCalls.push(params);
    if (failCompleteWith) throw failCompleteWith;
    return completeReply;
  };
  service.stream = async function* stream(params) {
    service.calls.push(params);
    const signal = params.signal;
    const abortIfNeeded = () => {
      if (!signal?.aborted) return;
      service.aborted = true;
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    };
    try {
      for (let index = 0; index < chunks.length; index += 1) {
        if (delayMs > 0) await sleep(delayMs);
        abortIfNeeded();
        if (failAfter !== null && index === failAfter) {
          throw failWith ?? new Error('上游模型出错了');
        }
        yield chunks[index];
      }
      abortIfNeeded();
      if (failAfter !== null && failAfter >= chunks.length) {
        throw failWith ?? new Error('上游模型出错了');
      }
    } finally {
      if (signal?.aborted) service.aborted = true;
    }
  };
  return service;
}

/** Starts an app with injected fakes on an ephemeral port. */
export async function startTestServer({
  dataDir,
  dictionaryService,
  llmService,
  fetchImpl,
  env = {},
  distDir,
  logger = silentLogger,
} = {}) {
  const dir = dataDir ?? (await makeTempDir());
  const store = createStore({ dataDir: dir, logger });
  await store.init();
  const app = createApp({
    store,
    dictionaryService: dictionaryService ?? createFakeDictionaryService(),
    llmService: llmService ?? createFakeLlmService(),
    fetchImpl,
    distDir: distDir ?? path.join(dir, 'no-dist'),
    env,
    logger,
  });
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request(method, pathname, body, init = {}) {
    const { headers: extraHeaders, ...rest } = init;
    const headers = { ...(extraHeaders ?? {}) };
    let payload = rest.body;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(`${baseUrl}${pathname}`, { ...rest, method, headers, body: payload });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return {
      status: response.status,
      headers: response.headers,
      text,
      data,
      contentType: response.headers.get('content-type') ?? '',
    };
  }

  const ctx = {
    server,
    baseUrl,
    store,
    dataDir: dir,
    logger,
    request,
    get: (pathname, init) => request('GET', pathname, undefined, init),
    post: (pathname, body, init) => request('POST', pathname, body, init),
    put: (pathname, body, init) => request('PUT', pathname, body, init),
    patch: (pathname, body, init) => request('PATCH', pathname, body, init),
    del: (pathname, init) => request('DELETE', pathname, undefined, init),
    async close() {
      server.closeIdleConnections?.();
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
    async dispose() {
      await ctx.close();
      await removeTempDir(dir);
    },
  };
  return ctx;
}

/** Parses a complete SSE response body into event objects. */
export function parseSseText(text) {
  const events = [];
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''));
    if (dataLines.length === 0) continue;
    const payload = dataLines.join('\n');
    try {
      events.push(JSON.parse(payload));
    } catch {
      events.push({ raw: payload });
    }
  }
  return events;
}

export async function makeDistDir(
  html = '<!doctype html><html><body><div id="app">vnote-spa</div></body></html>',
) {
  const dir = await makeTempDir('vnote-dist-');
  await fs.writeFile(path.join(dir, 'index.html'), html, 'utf8');
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.writeFile(path.join(dir, 'assets', 'app.js'), 'console.log("asset");\n', 'utf8');
  return dir;
}

/** Loops a real OpenAI-compatible streaming endpoint on 127.0.0.1 (no internet needed). */
export async function startFakeUpstream({
  chunks = ['你好', '，', '世界'],
  status = 200,
  delayMs = 0,
  failAfter = null,
} = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      requests.push({ url: req.url, method: req.method, headers: req.headers, body });
      res.on('error', () => {});
      if (status !== 200) {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'upstream exploded' } }));
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
      });
      res.write(': keep-alive\n\n');
      for (let index = 0; index < chunks.length; index += 1) {
        if (delayMs > 0) await sleep(delayMs);
        if (failAfter !== null && index === failAfter) {
          res.write(`data: ${JSON.stringify({ error: { message: '上游模型出错了' } })}\n\n`);
          res.end();
          return;
        }
        res.write(
          `data: ${JSON.stringify({ choices: [{ delta: { content: chunks[index] } }] })}\n\n`,
        );
      }
      if (failAfter !== null) {
        res.write(`data: ${JSON.stringify({ error: { message: '上游模型出错了' } })}\n\n`);
        res.end();
        return;
      }
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    requests,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
