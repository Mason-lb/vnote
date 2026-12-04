import type { WordDetail, WordSummary } from './types';

export function summaryFromWord(word: WordDetail): WordSummary {
  const {
    id,
    term,
    status,
    groupIds,
    phonetic,
    preview,
    notePreview,
    hasDictionary,
    hasChat,
    createdAt,
    updatedAt,
    masteredAt,
  } = word;
  return {
    id,
    term,
    status,
    groupIds,
    phonetic,
    preview,
    notePreview,
    hasDictionary,
    hasChat,
    createdAt,
    updatedAt,
    masteredAt,
  };
}
