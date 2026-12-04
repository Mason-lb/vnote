import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { ProxyError, fetchProxiedText } from '../proxy.js';

export function createProxyRouter({ fetchImpl }) {
  const router = Router();

  router.get(
    '/proxy',
    asyncHandler(async (req, res) => {
      const rawUrl = Array.isArray(req.query.url) ? req.query.url[0] : req.query.url;
      try {
        const { text, contentType } = await fetchProxiedText({ url: rawUrl, fetchImpl });
        res.setHeader('Content-Type', contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(text);
      } catch (error) {
        if (error instanceof ProxyError) {
          return res.status(error.status).json({ error: error.message, code: error.code });
        }
        return res
          .status(502)
          .json({ error: '抓取失败，请稍后重试。', code: 'proxy_error' });
      }
    }),
  );

  return router;
}
