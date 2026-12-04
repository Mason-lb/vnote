import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { resolveApiKey } from '../settings.js';
import {
  translateWithLlm,
  translateWithMyMemory,
  validateTranslationText,
} from '../translate.js';

export function createTranslateRouter({ store, llmService, fetchImpl, env }) {
  const router = Router();

  router.post(
    '/translate',
    asyncHandler(async (req, res) => {
      const { value: text, error } = validateTranslationText(req.body?.text);
      if (error) return res.status(400).json({ error, code: 'invalid_text' });

      const state = store.getState();
      const apiKey = resolveApiKey(state.settings, env);
      const llm = {
        apiKey,
        baseUrl: state.settings.llm.baseUrl,
        model: state.settings.llm.model,
      };

      let translation = await translateWithMyMemory(text, { fetchImpl });
      let source = 'mymemory';
      if (!translation) {
        translation = await translateWithLlm({ text, llmService, ...llm });
        source = 'deepseek';
      }
      if (!translation) {
        return res.status(502).json({
          error: '翻译服务暂时不可用，请稍后重试。',
          code: 'translate_failed',
        });
      }
      return res.json({ translation, source });
    }),
  );

  return router;
}
