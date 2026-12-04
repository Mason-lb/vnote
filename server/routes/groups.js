import { Router } from 'express';
import { asyncHandler } from '../http.js';
import { newGroupId } from '../id.js';
import { findGroupById } from '../model.js';
import { nowIso } from '../util.js';
import { validateGroupName } from '../validation.js';

export function createGroupsRouter({ store }) {
  const router = Router();

  router.post(
    '/groups',
    asyncHandler(async (req, res) => {
      const { value: name, error } = validateGroupName(req.body?.name);
      if (error) return res.status(400).json({ error, code: 'invalid_group_name' });
      const state = store.getState();
      const duplicate = state.groups.some(
        (group) => group.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) return res.status(409).json({ error: '分组名称已存在', code: 'group_exists' });
      const group = { id: newGroupId(), name, createdAt: nowIso() };
      state.groups.push(group);
      await store.save();
      return res.status(201).json(group);
    }),
  );

  router.patch(
    '/groups/:id',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const group = findGroupById(state, req.params.id);
      if (!group) return res.status(404).json({ error: '分组不存在', code: 'not_found' });
      const { value: name, error } = validateGroupName(req.body?.name);
      if (error) return res.status(400).json({ error, code: 'invalid_group_name' });
      const duplicate = state.groups.some(
        (item) => item.id !== group.id && item.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) return res.status(409).json({ error: '分组名称已存在', code: 'group_exists' });
      group.name = name;
      await store.save();
      return res.json(group);
    }),
  );

  router.delete(
    '/groups/:id',
    asyncHandler(async (req, res) => {
      const state = store.getState();
      const index = state.groups.findIndex((group) => group.id === req.params.id);
      if (index === -1) return res.status(404).json({ error: '分组不存在', code: 'not_found' });
      const [removed] = state.groups.splice(index, 1);
      // Deleting a group only strips the id; words themselves are never deleted.
      for (const word of state.words) {
        if (!word.groupIds.includes(removed.id)) continue;
        word.groupIds = word.groupIds.filter((id) => id !== removed.id);
        word.updatedAt = nowIso();
      }
      await store.save();
      return res.json({ ok: true });
    }),
  );

  return router;
}
