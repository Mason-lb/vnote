import type { VnoteApi } from './apiTypes';
import { createHttpApi } from './httpApi';
import { createLocalApi } from './native/localApi';
import { isLocalMode } from './platform';

export { ApiError } from './errors';
export type {
  ChatStreamOptions,
  CreateWordInput,
  SettingsInput,
  UpdateWordInput,
  VnoteApi,
} from './apiTypes';
export { summaryFromWord } from './summary';

/**
 * One UI, two storage engines:
 * - browser / desktop web app → HTTP API backed by the local Express server
 * - Android APK (Capacitor) → IndexedDB + native HTTP, no server required
 */
export const api: VnoteApi = isLocalMode ? createLocalApi() : createHttpApi();
