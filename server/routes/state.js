import { Router } from 'express';
import { buildCounts, orderedSummaries } from '../projections.js';
import { maskSettings } from '../settings.js';

export function createStateRouter({ store, env }) {
  const router = Router();
  router.get('/state', (req, res) => {
    const state = store.getState();
    res.json({
      groups: state.groups,
      words: orderedSummaries(state.words),
      counts: buildCounts(state.groups, state.words),
      settings: maskSettings(state.settings, env),
    });
  });
  return router;
}
