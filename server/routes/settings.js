import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { applySettingsPatch, maskSettings } from '../settings.js';

export function createSettingsRouter({ store, env }) {
  const router = Router();

  router.get('/settings', (req, res) => {
    res.json(maskSettings(store.getState().settings, env));
  });

  router.put(
    '/settings',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const result = applySettingsPatch(state.settings, req.body);
      if (result.error) {
        return res.status(400).json({ error: result.error, code: 'invalid_settings' });
      }
      state.settings = result.settings;
      await store.save();
      return res.json(maskSettings(state.settings, env));
    }),
  );

  return router;
}
