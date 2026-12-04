import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { lookupChineseWithLlm } from '../chinese.js';
import {
  createWord,
  findWordById,
  findWordByTerm,
  sanitizeGroupIds,
  touchWord,
  WORD_STATUSES,
} from '../model.js';
import { toDetail } from '../projections.js';
import { resolveApiKey } from '../settings.js';
import { asText, hasOwn, isPlainObject, nowIso } from '../util.js';
import { validateString, validateTerm } from '../validation.js';

function notFound(res) {
  return res.status(404).json({ error: '词条不存在', code: 'not_found' });
}

export function createWordsRouter({ store, dictionaryService, llmService, env }) {
  const router = Router();

  router.get('/words/:id', (req, res) => {
    const word = findWordById(store.getState(), req.params.id);
    if (!word) return notFound(res);
    return res.json(toDetail(word));
  });

  router.post(
    '/words',
    asyncHandler(async (req, res) => {
      const body = isPlainObject(req.body) ? req.body : {};
      const { value: term, error } = validateTerm(body.term);
      if (error) return res.status(400).json({ error, code: 'invalid_term' });

      const state = store.getState();
      const groupIds = sanitizeGroupIds(body.groupIds, state.groups);
      const existing = findWordByTerm(state, term);
      if (existing) {
        // Existing term: merge supplied groups and any genuinely new note/context
        // instead of silently dropping what the user typed in the add dialog.
        const merged = [...existing.groupIds];
        let changed = false;
        for (const id of groupIds) {
          if (!merged.includes(id)) {
            merged.push(id);
            changed = true;
          }
        }
        if (changed) {
          existing.groupIds = merged;
        }

        const extraNote = asText(body.note).trim();
        if (extraNote && !existing.note.includes(extraNote)) {
          existing.note = existing.note ? `${existing.note}\n\n${extraNote}` : extraNote;
          changed = true;
        }
        const extraContext = asText(body.context).trim();
        if (extraContext && !existing.context.includes(extraContext)) {
          existing.context = existing.context
            ? `${existing.context}\n\n${extraContext}`
            : extraContext;
          changed = true;
        }

        if (changed) {
          touchWord(existing);
          await store.save();
        }
        return res.status(200).json({ word: toDetail(existing), created: false });
      }

      const word = createWord({
        term,
        groupIds,
        note: asText(body.note),
        context: asText(body.context),
      });
      state.words.push(word);
      await store.save();
      return res.status(201).json({ word: toDetail(word), created: true });
    }),
  );

  router.patch(
    '/words/:id',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const word = findWordById(state, req.params.id);
      if (!word) return notFound(res);
      const body = isPlainObject(req.body) ? req.body : {};
      let changed = false;

      if (hasOwn(body, 'term')) {
        const { value: term, error } = validateTerm(body.term);
        if (error) return res.status(400).json({ error, code: 'invalid_term' });
        const collision = findWordByTerm(state, term);
        if (collision && collision.id !== word.id) {
          return res.status(409).json({ error: '已存在同名词条', code: 'term_exists' });
        }
        if (word.term !== term) {
          word.term = term;
          changed = true;
        }
      }

      if (hasOwn(body, 'note')) {
        const { value, error } = validateString(body.note, '笔记');
        if (error) return res.status(400).json({ error, code: 'invalid_note' });
        if (word.note !== value) {
          word.note = value;
          changed = true;
        }
      }

      if (hasOwn(body, 'context')) {
        const { value, error } = validateString(body.context, '语境');
        if (error) return res.status(400).json({ error, code: 'invalid_context' });
        if (word.context !== value) {
          word.context = value;
          changed = true;
        }
      }

      if (hasOwn(body, 'groupIds')) {
        if (!Array.isArray(body.groupIds)) {
          return res.status(400).json({ error: 'groupIds 必须是数组', code: 'invalid_group_ids' });
        }
        const groupIds = sanitizeGroupIds(body.groupIds, state.groups);
        const same =
          groupIds.length === word.groupIds.length &&
          groupIds.every((id, index) => word.groupIds[index] === id);
        if (!same) {
          word.groupIds = groupIds;
          changed = true;
        }
      }

      if (hasOwn(body, 'status')) {
        if (!WORD_STATUSES.includes(body.status)) {
          return res
            .status(400)
            .json({ error: 'status 只能是 learning 或 mastered', code: 'invalid_status' });
        }
        if (word.status !== body.status) {
          word.status = body.status;
          word.masteredAt = body.status === 'mastered' ? nowIso() : null;
          changed = true;
        }
      }

      if (changed) {
        touchWord(word);
        await store.save();
      }
      return res.json(toDetail(word));
    }),
  );

  router.delete(
    '/words/:id/chat',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const word = findWordById(state, req.params.id);
      if (!word) return notFound(res);
      if (word.chat.length > 0) {
        word.chat = [];
        touchWord(word);
        await store.save();
      }
      return res.json(toDetail(word));
    }),
  );

  router.delete(
    '/words/:id',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const index = state.words.findIndex((word) => word.id === req.params.id);
      if (index === -1) return notFound(res);
      state.words.splice(index, 1);
      await store.save();
      return res.json({ ok: true });
    }),
  );

  router.post(
    '/words/:id/enrich',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const word = findWordById(state, req.params.id);
      if (!word) return notFound(res);

      word.dictionaryStatus = 'loading';
      word.dictionaryError = '';
      try {
        let dictionary = await dictionaryService.lookup(word.term);
        // Youdao misses are filled by DeepSeek, but only when a key is configured.
        // Both Chinese fallbacks are best-effort and never fail the enrich request.
        const apiKey = resolveApiKey(state.settings, env);
        if (!dictionary.chinese && apiKey) {
          const chinese = await lookupChineseWithLlm({
            term: word.term,
            llmService,
            apiKey,
            baseUrl: state.settings.llm.baseUrl,
            model: state.settings.llm.model,
          });
          if (chinese) dictionary = { ...dictionary, chinese };
        }
        word.dictionary = { ...dictionary, chinese: dictionary.chinese ?? null };
        word.dictionaryStatus = 'ready';
        word.dictionaryError = '';
        touchWord(word);
        await store.save();
        return res.json({ word: toDetail(word) });
      } catch (error) {
        word.dictionaryStatus = 'error';
        word.dictionaryError =
          typeof error?.message === 'string' && error.message
            ? error.message
            : '词典查询失败，请稍后重试。';
        // Never drop an older dictionary on refresh failure; notes are untouched either way.
        touchWord(word);
        await store.save();
        return res.status(502).json({ error: word.dictionaryError, word: toDetail(word) });
      }
    }),
  );

  return router;
}
