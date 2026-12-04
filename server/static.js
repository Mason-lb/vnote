import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';

/**
 * Serves the built SPA and falls back to index.html for client-side routes.
 * API requests are handled before this middleware, so they never get HTML back.
 */
export function mountStatic(app, { distDir, logger = console } = {}) {
  if (!distDir) return;
  const indexPath = path.resolve(distDir, 'index.html');

  app.use(
    express.static(distDir, {
      index: 'index.html',
      fallthrough: true,
      redirect: false,
    }),
  );

  app.get('*', (req, res) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      // Defensive: the API router should already have answered.
      return res.status(404).json({ error: '接口不存在', code: 'not_found' });
    }
    if (existsSync(indexPath)) {
      return res.sendFile(indexPath);
    }
    logger.warn?.('[vnote] 未找到 dist/index.html，请先运行 npm run build。');
    return res
      .status(404)
      .type('text/plain; charset=utf-8')
      .send('前端尚未构建：请先运行 npm run build，或使用 npm run dev 进行开发。');
  });
}
