import { charLength } from './util.js';

export function validateTerm(value) {
  if (typeof value !== 'string') return { error: '词条不能为空' };
  const term = value.trim();
  if (!term) return { error: '词条不能为空' };
  if (charLength(term) > 80) return { error: '词条长度不能超过 80 个字符' };
  return { value: term };
}

export function validateGroupName(value) {
  if (typeof value !== 'string') return { error: '分组名称不能为空' };
  const name = value.trim();
  if (!name) return { error: '分组名称不能为空' };
  if (charLength(name) > 24) return { error: '分组名称不能超过 24 个字符' };
  return { value: name };
}

export function validateString(value, label) {
  if (typeof value !== 'string') return { error: `${label}必须是字符串` };
  return { value };
}
