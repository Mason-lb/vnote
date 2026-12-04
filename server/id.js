import { randomUUID } from 'node:crypto';

export function newId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export const newWordId = () => newId('wrd');
export const newGroupId = () => newId('grp');
export const newMessageId = () => newId('msg');
