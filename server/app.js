import path from 'node:path';
import express from 'express';
import { createDictionaryService } from './dictionary.js';
import { createLlmService } from './llm.js';
import { createChatRouter } from './routes/chat.js';
import { createExportRouter } from './routes/export.js';
import { createGroupsRouter } from './routes/groups.js';
import { createProxyRouter } from './routes/proxy.js';
import { createSettingsRouter } from './routes/settings.js';
import { createStateRouter } from './routes/state.js';
import { createTranslateRouter } from './routes/translate.js';
import { createWordsRouter } from './routes/words.js';
import { mountStatic } from './static.js';

function errorHandler(logger) {
  return (error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '请求体不是有效的 JSON', code: 'invalid_json' });
    }
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: '请求体过大', code: 'payload_too_large' });
    }
    logger.error?.('[vnote] 未处理的服务器错误：', error?.stack ?? error?.message ?? error);
    return res.status(500).json({ error: '服务器内部错误', code: 'internal_error' });
  };
}

/**
 * Builds the Express app. All external integrations are injectable so tests run offline:
 *   createApp({ store, dictionaryService, llmService, distDir, env })
 * An initialized store is required; see `createStore()` + `store.init()`.
 */
export function createApp({
  store,
  dictionaryService,
  llmService,
  distDir = path.resolve(process.cwd(), 'dist'),
  env = process.env,
  logger = console,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!store) throw new Error('createApp 需要一个已初始化的 store');

  const ctx = {
    store,
    env,
    logger,
    fetchImpl,
    dictionaryService:
      dictionaryService ??
      createDictionaryService({ fetchImpl, cacheDir: store.getCacheDir(), logger }),
    llmService: llmService ?? createLlmService({ fetchImpl }),
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.get('/health', (req, res) => res.json({ ok: true, name: 'vnote', version: '1.5.0' }));
  api.use(createStateRouter(ctx));
  api.use(createGroupsRouter(ctx));
  api.use(createWordsRouter(ctx));
  api.use(createChatRouter(ctx));
  api.use(createTranslateRouter(ctx));
  api.use(createProxyRouter(ctx));
  api.use(createSettingsRouter(ctx));
  api.use(createExportRouter(ctx));
  api.use((req, res) => res.status(404).json({ error: '接口不存在', code: 'not_found' }));
  app.use('/api', api);

  mountStatic(app, { distDir, logger });

  // Anything that reaches here is not an API route and not a GET (the SPA fallback
  // only answers GETs), e.g. POST /whatever.
  app.use((req, res) => res.status(404).json({ error: '资源不存在', code: 'not_found' }));
  app.use(errorHandler(logger));

  return app;
}
