import { readFileSync } from 'node:fs';
import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { normalizeState } from '../model.js';
import { toDetail } from '../projections.js';
import { isPlainObject, nowIso } from '../util.js';

function appVersion() {
  try {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    );
    return typeof packageJson.version === 'string' ? packageJson.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function createExportRouter({ store }) {
  const router = Router();

  router.get('/export', (req, res) => {
    const state = store.getState();
    const exportedAt = nowIso();
    const mastered = state.words.filter((word) => word.status === 'mastered').length;
    const notes = state.words.filter((word) => Boolean(word.note?.trim())).length;
    const chats = state.words.filter(
      (word) => Array.isArray(word.chat) && word.chat.length > 0,
    ).length;
    const payload = {
      format: 'vnote.learning',
      formatVersion: 1,
      appVersion: appVersion(),
      version: 1,
      createdAt: state.createdAt,
      exportedAt,
      counts: {
        groups: state.groups.length,
        words: state.words.length,
        mastered,
        notes,
        chats,
      },
      groups: state.groups.map((group) => ({ ...group })),
      words: state.words.map((word) => toDetail(word)),
      // Kept for older readers; the API key is deliberately never exported.
      settings: {
        llm: {
          baseUrl: state.settings.llm.baseUrl,
          model: state.settings.llm.model,
        },
      },
    };
    const stamp = exportedAt.replace(/[:]/g, '-').slice(0, 16).replace('T', '-');
    const filename = `vnote-learning-${stamp}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.type('application/json; charset=utf-8');
    return res.send(`${JSON.stringify(payload, null, 2)}\n`);
  });

  router.post(
    '/import',
    asyncHandler(async (req, res) => {
      const body = isPlainObject(req.body) ? req.body : {};
      if (body.format !== undefined && body.format !== 'vnote.learning') {
        return res
          .status(400)
          .json({ error: '不是 vnote 学习记录格式', code: 'invalid_backup_format' });
      }
      const formatVersion = Number(body.formatVersion ?? body.version ?? 1);
      if (!Number.isFinite(formatVersion) || formatVersion < 1) {
        return res
          .status(400)
          .json({ error: '学习记录版本无效', code: 'invalid_backup_version' });
      }
      if (formatVersion > 1) {
        return res
          .status(400)
          .json({ error: '学习记录来自更新版本的 vnote', code: 'unsupported_backup_version' });
      }
      if (!Array.isArray(body.groups) || !Array.isArray(body.words)) {
        return res
          .status(400)
          .json({ error: '学习记录缺少 groups 或 words', code: 'invalid_backup_data' });
      }
      if (body.words.length > 10_000) {
        return res
          .status(413)
          .json({ error: '一次最多导入 10000 个单词', code: 'backup_too_large' });
      }

      const state = store.getState();
      const normalized = normalizeState({
        groups: body.groups,
        words: body.words,
        createdAt: state.createdAt,
        settings: state.settings,
      });
      state.groups = normalized.groups;
      state.words = normalized.words;
      await store.save();
      return res.json({
        ok: true,
        groups: state.groups.length,
        words: state.words.length,
      });
    }),
  );

  return router;
}
