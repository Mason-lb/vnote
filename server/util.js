export function nowIso(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  return Number.isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
}

export function isoOrNow(value) {
  if (typeof value === 'string' && value) {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  return nowIso();
}

export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function asString(value) {
  return typeof value === 'string' ? value : '';
}

export function asText(value) {
  return typeof value === 'string' ? value : '';
}

export function charLength(value) {
  return Array.from(String(value)).length;
}

export function clampText(value, max) {
  const text = typeof value === 'string' ? value : '';
  return text.length > max ? text.slice(0, max) : text;
}

export function collapseWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object ?? {}, key);
}

export function arrayOfStrings(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim());
}

/** Trim, drop blanks/duplicates (case-insensitive) and optionally exclude some values. */
export function uniqueStrings(values, { exclude = [], limit = 0 } = {}) {
  const excluded = new Set(exclude.map((value) => String(value).toLowerCase()));
  const seen = new Set();
  const out = [];
  for (const raw of values ?? []) {
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (excluded.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (limit > 0 && out.length >= limit) break;
  }
  return out;
}
