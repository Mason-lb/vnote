import { ApiError } from './errors';
import type {
  ChatStreamOptions,
  CreateWordInput,
  SettingsInput,
  UpdateWordInput,
  VnoteApi,
} from './apiTypes';
import type {
  AppSettings,
  AppState,
  ChatStreamEvent,
  ImportResult,
  LearningBackup,
  LibraryGroup,
  TranslateResult,
  WordDetail,
} from './types';

const API_BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError('无法连接到 vnote 服务，请确认服务已启动。', 0, 'network_error');
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const body = payload as { error?: string; code?: string } | null;
    throw new ApiError(
      body?.error || `请求失败（HTTP ${response.status}）`,
      response.status,
      body?.code,
      payload,
    );
  }

  return payload as T;
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

export function createHttpApi(): VnoteApi {
  return {
    state(): Promise<AppState> {
      return request<AppState>('/state');
    },

    createGroup(name: string): Promise<LibraryGroup> {
      return request<LibraryGroup>('/groups', {
        method: 'POST',
        body: jsonBody({ name }),
      });
    },

    renameGroup(id: string, name: string): Promise<LibraryGroup> {
      return request<LibraryGroup>(`/groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: jsonBody({ name }),
      });
    },

    deleteGroup(id: string): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>(`/groups/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    createWord(input: CreateWordInput): Promise<{ word: WordDetail; created: boolean }> {
      return request<{ word: WordDetail; created: boolean }>('/words', {
        method: 'POST',
        body: jsonBody(input),
      });
    },

    getWord(id: string): Promise<WordDetail> {
      return request<WordDetail>(`/words/${encodeURIComponent(id)}`);
    },

    updateWord(id: string, input: UpdateWordInput): Promise<WordDetail> {
      return request<WordDetail>(`/words/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: jsonBody(input),
      });
    },

    deleteWord(id: string): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>(`/words/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
    },

    enrichWord(id: string): Promise<{ word: WordDetail }> {
      return request<{ word: WordDetail }>(`/words/${encodeURIComponent(id)}/enrich`, {
        method: 'POST',
      });
    },

    clearChat(id: string): Promise<WordDetail> {
      return request<WordDetail>(`/words/${encodeURIComponent(id)}/chat`, {
        method: 'DELETE',
      });
    },

    exportData(): Promise<LearningBackup> {
      return request<LearningBackup>('/export');
    },

    importData(backup: LearningBackup): Promise<ImportResult> {
      return request<ImportResult>('/import', {
        method: 'POST',
        body: jsonBody(backup),
      });
    },

    updateSettings(input: SettingsInput): Promise<AppSettings> {
      return request<AppSettings>('/settings', {
        method: 'PUT',
        body: jsonBody(input),
      });
    },

    translate(text: string): Promise<TranslateResult> {
      return request<TranslateResult>('/translate', {
        method: 'POST',
        body: jsonBody({ text }),
      });
    },

    async streamChat(
      wordId: string,
      message: string,
      options: ChatStreamOptions,
    ): Promise<void> {
      let response: Response;
      try {
        response = await fetch(`${API_BASE}/words/${encodeURIComponent(wordId)}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: jsonBody({ message }),
          signal: options.signal,
        });
      } catch (error) {
        if ((error as Error).name === 'AbortError') throw error;
        throw new ApiError('无法连接到 vnote 服务，请确认服务已启动。', 0, 'network_error');
      }

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string; code?: string }
          | null;
        throw new ApiError(
          payload?.error || `请求失败（HTTP ${response.status}）`,
          response.status,
          payload?.code,
          payload,
        );
      }

      if (!response.body) {
        throw new ApiError('当前浏览器不支持流式响应。', 0, 'no_stream');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const emit = (raw: string) => {
        const lines = raw.split(/\r?\n/);
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trimStart();
          if (!data) continue;
          let event: ChatStreamEvent;
          try {
            event = JSON.parse(data) as ChatStreamEvent;
          } catch {
            continue;
          }
          options.onEvent(event);
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.search(/\r?\n\r?\n/);
        while (boundary !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, '');
          emit(block);
          boundary = buffer.search(/\r?\n\r?\n/);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) emit(buffer);
    },
  };
}
