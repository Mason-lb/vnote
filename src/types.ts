export type WordStatus = 'learning' | 'mastered';

export interface LibraryGroup {
  id: string;
  name: string;
  createdAt: string;
}

export interface DictionaryDefinition {
  definition: string;
  example?: string;
  synonyms: string[];
  antonyms: string[];
}

export interface DictionaryMeaning {
  partOfSpeech: string;
  definitions: DictionaryDefinition[];
  synonyms: string[];
  antonyms: string[];
}

export interface PhoneticInfo {
  text?: string;
  audio?: string;
  sourceUrl?: string;
}

export interface ChineseDefinitionGroup {
  partOfSpeech: string;
  definitions: string[];
}

export interface ChineseInfo {
  source: 'youdao' | 'deepseek';
  groups: ChineseDefinitionGroup[];
}

export interface DictionaryInfo {
  word: string;
  phonetic: string;
  phonetics: PhoneticInfo[];
  meanings: DictionaryMeaning[];
  origin: string;
  sourceUrls: string[];
  synonyms: string[];
  antonyms: string[];
  related: string[];
  chinese: ChineseInfo | null;
  fetchedAt: string;
  source: string;
}

export interface TranslateResult {
  translation: string;
  source: 'mymemory' | 'deepseek' | 'youdao';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  at: string;
}

export type DictionaryStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface WordSummary {
  id: string;
  term: string;
  status: WordStatus;
  groupIds: string[];
  phonetic: string;
  preview: string;
  notePreview: string;
  hasDictionary: boolean;
  hasChat: boolean;
  createdAt: string;
  updatedAt: string;
  masteredAt: string | null;
}

export interface WordDetail extends WordSummary {
  note: string;
  context: string;
  dictionaryStatus: DictionaryStatus;
  dictionaryError: string;
  dictionary: DictionaryInfo | null;
  chat: ChatMessage[];
}

export interface LlmSettings {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeySource: 'settings' | 'env' | 'none';
}

export interface AppSettings {
  llm: LlmSettings;
}

export interface Counts {
  all: number;
  inbox: number;
  done: number;
  groups: Record<string, { inbox: number; done: number }>;
}

export interface AppState {
  groups: LibraryGroup[];
  words: WordSummary[];
  counts: Counts;
  settings: AppSettings;
}

export type ChatStreamEvent =
  | { type: 'start'; userMessage: ChatMessage }
  | { type: 'delta'; content: string }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; error: string; code?: string };

export type LibraryKey = 'all' | 'inbox' | 'done' | `group:${string}:inbox` | `group:${string}:done`;

export interface ParsedLibraryKey {
  scope: 'all' | 'inbox' | 'done' | 'group-inbox' | 'group-done';
  groupId?: string;
}

export interface WordTab {
  id: string;
  term: string;
}

export interface LearningBackupCounts {
  groups: number;
  words: number;
  mastered: number;
  notes: number;
  chats: number;
}

/** Portable, versioned learning-record format used by export/import. */
export interface LearningWord {
  id: string;
  term: string;
  status: WordStatus;
  groupIds: string[];
  note: string;
  context: string;
  dictionaryStatus: DictionaryStatus;
  dictionaryError: string;
  dictionary: DictionaryInfo | null;
  chat: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  masteredAt: string | null;
}

export interface LearningBackup {
  format: 'vnote.learning';
  formatVersion: 1;
  appVersion: string;
  exportedAt: string;
  createdAt?: string;
  counts?: LearningBackupCounts;
  groups: LibraryGroup[];
  words: LearningWord[];
}

export interface ImportResult {
  ok: boolean;
  groups: number;
  words: number;
}

export interface PersistedUiState {
  tabs: WordTab[];
  activeTab: string;
  activeLibrary: LibraryKey;
}
