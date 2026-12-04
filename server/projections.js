import { collapseWhitespace } from './util.js';

const PREVIEW_MAX = 160;
const NOTE_PREVIEW_MAX = 80;

export function preferredPhonetic(word) {
  const dictionary = word?.dictionary;
  if (!dictionary) return '';
  const phonetic = typeof dictionary.phonetic === 'string' ? dictionary.phonetic.trim() : '';
  if (phonetic) return phonetic;
  const fromList = Array.isArray(dictionary.phonetics)
    ? dictionary.phonetics.find((item) => typeof item?.text === 'string' && item.text.trim())
    : null;
  return fromList ? fromList.text.trim() : '';
}

export function wordPreview(word) {
  const meanings = word?.dictionary?.meanings;
  if (!Array.isArray(meanings)) return '';
  for (const meaning of meanings) {
    if (!Array.isArray(meaning?.definitions)) continue;
    for (const definition of meaning.definitions) {
      const text = collapseWhitespace(definition?.definition);
      if (text) return text.slice(0, PREVIEW_MAX);
    }
  }
  return '';
}

export function notePreview(word) {
  const text = collapseWhitespace(word?.note);
  return text.slice(0, NOTE_PREVIEW_MAX);
}

export function toSummary(word) {
  return {
    id: word.id,
    term: word.term,
    status: word.status,
    groupIds: [...word.groupIds],
    phonetic: preferredPhonetic(word),
    preview: wordPreview(word),
    notePreview: notePreview(word),
    hasDictionary: Boolean(word.dictionary),
    hasChat: Array.isArray(word.chat) && word.chat.length > 0,
    createdAt: word.createdAt,
    updatedAt: word.updatedAt,
    masteredAt: word.masteredAt ?? null,
  };
}

export function toDetail(word) {
  return {
    ...toSummary(word),
    note: word.note ?? '',
    context: word.context ?? '',
    dictionaryStatus: word.dictionaryStatus ?? (word.dictionary ? 'ready' : 'idle'),
    dictionaryError: word.dictionaryError ?? '',
    dictionary: word.dictionary ?? null,
    chat: (word.chat ?? []).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      at: message.at,
    })),
  };
}

export function buildCounts(groups, words) {
  const counts = { all: words.length, inbox: 0, done: 0, groups: {} };
  for (const group of groups) {
    counts.groups[group.id] = { inbox: 0, done: 0 };
  }
  for (const word of words) {
    const mastered = word.status === 'mastered';
    if (mastered) counts.done += 1;
    else counts.inbox += 1;
    for (const groupId of word.groupIds) {
      const bucket = counts.groups[groupId];
      if (!bucket) continue;
      if (mastered) bucket.done += 1;
      else bucket.inbox += 1;
    }
  }
  return counts;
}

/** Summaries for /api/state, newest first. */
export function orderedSummaries(words) {
  return [...words]
    .sort((a, b) => {
      const byCreated = String(b.createdAt).localeCompare(String(a.createdAt));
      return byCreated !== 0 ? byCreated : a.id.localeCompare(b.id);
    })
    .map(toSummary);
}
