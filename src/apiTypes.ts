import type {
  AppState,
  AppSettings,
  ChatStreamEvent,
  ImportResult,
  LearningBackup,
  LibraryGroup,
  TranslateResult,
  WordDetail,
} from './types';

export interface CreateWordInput {
  term: string;
  groupIds?: string[];
  note?: string;
  context?: string;
}

export interface UpdateWordInput {
  term?: string;
  note?: string;
  context?: string;
  groupIds?: string[];
  status?: 'learning' | 'mastered';
}

export interface SettingsInput {
  llm: {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    clearApiKey?: boolean;
  };
}

export interface ChatStreamOptions {
  signal?: AbortSignal;
  onEvent: (event: ChatStreamEvent) => void;
}

/** The surface used by the UI. Implemented by the web HTTP client and the native local store. */
export interface VnoteApi {
  state(): Promise<AppState>;

  createGroup(name: string): Promise<LibraryGroup>;
  renameGroup(id: string, name: string): Promise<LibraryGroup>;
  deleteGroup(id: string): Promise<{ ok: boolean }>;

  createWord(input: CreateWordInput): Promise<{ word: WordDetail; created: boolean }>;
  getWord(id: string): Promise<WordDetail>;
  updateWord(id: string, input: UpdateWordInput): Promise<WordDetail>;
  deleteWord(id: string): Promise<{ ok: boolean }>;
  enrichWord(id: string): Promise<{ word: WordDetail }>;
  clearChat(id: string): Promise<WordDetail>;

  exportData(): Promise<LearningBackup>;
  importData(backup: LearningBackup): Promise<ImportResult>;

  updateSettings(input: SettingsInput): Promise<AppSettings>;
  translate(text: string): Promise<TranslateResult>;
  streamChat(wordId: string, message: string, options: ChatStreamOptions): Promise<void>;
}
