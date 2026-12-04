import { Router } from 'express';
import { toDetail } from '../projections.js';
import { nowIso } from '../util.js';

export function createExportRouter({ store }) {
  const router = Router();

  router.get('/export', (req, res) => {
    const state = store.getState();
    const exportedAt = nowIso();
    const payload = {
      version: 1,
      createdAt: state.createdAt,
      exportedAt,
      groups: state.groups.map((group) => ({ ...group })),
      words: state.words.map((word) => toDetail(word)),
      // The API key is deliberately never part of an export.
      settings: {
        llm: {
          baseUrl: state.settings.llm.baseUrl,
          model: state.settings.llm.model,
        },
      },
    };
    const filename = `vnote-backup-${exportedAt.slice(0, 10)}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.type('application/json; charset=utf-8');
    return res.send(`${JSON.stringify(payload, null, 2)}\n`);
  });

  return router;
}
