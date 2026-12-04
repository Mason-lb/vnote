import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { newMessageId } from '../id.js';
import { appendChatMessage, findWordById, touchWord } from '../model.js';
import { buildChatMessages } from '../prompt.js';
import { resolveApiKey } from '../settings.js';
import { isPlainObject, nowIso } from '../util.js';

function sseWrite(res, event) {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  } catch {
    // Client is gone; the close handler aborts the upstream request.
  }
}

export function createChatRouter({ store, llmService, env, logger = console }) {
  const router = Router();

  router.post(
    '/words/:id/chat',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const word = findWordById(state, req.params.id);
      if (!word) return res.status(404).json({ error: '词条不存在', code: 'not_found' });

      const rawMessage = isPlainObject(req.body) ? req.body.message : undefined;
      if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
        return res.status(400).json({ error: '消息不能为空', code: 'invalid_message' });
      }
      const message = rawMessage.trim();
      if (Array.from(message).length > 4000) {
        return res
          .status(400)
          .json({ error: '消息过长，最多 4000 个字符', code: 'invalid_message' });
      }

      const apiKey = resolveApiKey(state.settings, env);
      if (!apiKey) {
        return res.status(400).json({
          error: '还没有配置 DeepSeek API Key，请先在设置中填写。',
          code: 'missing_api_key',
        });
      }

      const priorMessages = word.chat
        .slice(-20)
        .map((item) => ({ role: item.role, content: item.content }));
      const userMessage = { id: newMessageId(), role: 'user', content: message, at: nowIso() };
      appendChatMessage(word, userMessage);
      touchWord(word);
      await store.save();

      const controller = new AbortController();
      let settled = false;
      const onClientClose = () => {
        if (!settled) controller.abort();
      };
      res.on('close', onClientClose);
      res.on('error', () => {});

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders?.();
      sseWrite(res, { type: 'start', userMessage });

      let assistantText = '';
      try {
        const messages = buildChatMessages({ word, priorMessages, userMessage: message });
        const stream = llmService.stream({
          apiKey,
          baseUrl: state.settings.llm.baseUrl,
          model: state.settings.llm.model,
          messages,
          signal: controller.signal,
        });
        for await (const delta of stream) {
          if (controller.signal.aborted) break;
          if (typeof delta !== 'string' || delta === '') continue;
          assistantText += delta;
          sseWrite(res, { type: 'delta', content: delta });
        }
        if (controller.signal.aborted) return;

        const assistantMessage = {
          id: newMessageId(),
          role: 'assistant',
          content: assistantText,
          at: nowIso(),
        };
        appendChatMessage(word, assistantMessage);
        touchWord(word);
        await store.save();
        sseWrite(res, { type: 'done', message: assistantMessage });
      } catch (error) {
        if (controller.signal.aborted) return;
        const message =
          error?.name === 'AbortError'
            ? 'AI 请求已取消。'
            : error?.message || 'AI 回复失败，请稍后重试。';
        logger.warn?.('[vnote] AI 聊天失败：', message);
        sseWrite(res, { type: 'error', error: message });
      } finally {
        settled = true;
        res.off('close', onClientClose);
        if (!res.writableEnded && !res.destroyed) res.end();
      }
    }),
  );

  return router;
}
