/** Small shared helpers for the reading core (no framework, no DOM assumptions). */

/** Current wall-clock time as an ISO string (used for `createdAt` / `fetchedAt`). */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Best-effort unique id; uses `crypto.randomUUID` when the platform provides it. */
export function newId(prefix = ''): string {
  const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `${prefix}${cryptoApi.randomUUID()}`;
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}${Date.now().toString(36)}-${random}`;
}

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** Coerce an untrusted value to a finite number, falling back otherwise. */
export function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Trim and shorten a string, adding an ellipsis when it was cut. */
export function truncate(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/** Human-readable message for anything thrown by a promise chain. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return '未知错误';
}

/** Remove consecutive duplicate strings (used after DOM paragraph harvesting). */
export function dedupeAdjacent(values: string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    if (result[result.length - 1] !== value) result.push(value);
  }
  return result;
}
