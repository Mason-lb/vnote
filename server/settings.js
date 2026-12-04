import { defaultSettings, normalizeSettings } from './model.js';
import { hasOwn, isPlainObject } from './util.js';

export function resolveApiKey(settings, env = process.env) {
  const saved = settings?.llm?.apiKey;
  if (typeof saved === 'string' && saved.trim()) return saved.trim();
  const fromEnv = env?.DEEPSEEK_API_KEY;
  return typeof fromEnv === 'string' ? fromEnv.trim() : '';
}

export function apiKeySource(settings, env = process.env) {
  const saved = settings?.llm?.apiKey;
  if (typeof saved === 'string' && saved.trim()) return 'settings';
  const fromEnv = env?.DEEPSEEK_API_KEY;
  return typeof fromEnv === 'string' && fromEnv.trim() ? 'env' : 'none';
}

/** AppSettings as exposed over HTTP: never contains the raw key. */
export function maskSettings(settings, env = process.env) {
  const normalized = settings ?? defaultSettings();
  return {
    llm: {
      baseUrl: normalized.llm?.baseUrl ?? '',
      model: normalized.llm?.model ?? '',
      hasApiKey: Boolean(resolveApiKey(normalized, env)),
      apiKeySource: apiKeySource(normalized, env),
    },
  };
}

const BASE_URL_PATTERN = /^https?:\/\//i;

/**
 * Applies a PUT /api/settings body to the current settings.
 * Returns `{ settings }` on success or `{ error }` for a 400 response.
 */
export function applySettingsPatch(current, body) {
  if (!isPlainObject(body)) return { error: '请求体格式不正确' };
  if (hasOwn(body, 'llm') && !isPlainObject(body.llm)) return { error: 'llm 必须是对象' };
  const patch = isPlainObject(body.llm) ? body.llm : {};
  const next = normalizeSettings(current);

  if (hasOwn(patch, 'baseUrl')) {
    if (typeof patch.baseUrl !== 'string') return { error: 'baseUrl 必须是字符串' };
    const baseUrl = patch.baseUrl.trim();
    if (!baseUrl) return { error: 'baseUrl 不能为空' };
    if (!BASE_URL_PATTERN.test(baseUrl)) {
      return { error: 'baseUrl 必须以 http:// 或 https:// 开头' };
    }
    try {
      new URL(baseUrl);
    } catch {
      return { error: 'baseUrl 不是有效的 URL' };
    }
    next.llm.baseUrl = baseUrl;
  }

  if (hasOwn(patch, 'model')) {
    if (typeof patch.model !== 'string') return { error: 'model 必须是字符串' };
    const model = patch.model.trim();
    if (!model) return { error: '模型名称不能为空' };
    next.llm.model = model;
  }

  const clearApiKey = patch.clearApiKey === true || body.clearApiKey === true;
  if (clearApiKey) {
    next.llm.apiKey = '';
  } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim() !== '') {
    // An empty apiKey string keeps the saved key: the UI only ever sees a mask.
    next.llm.apiKey = patch.apiKey.trim();
  }

  return { settings: next };
}
