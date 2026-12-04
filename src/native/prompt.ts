import type { ChatMessage, DictionaryInfo } from '../types';

const MAX_NOTE_CHARS = 1_200;
const MAX_CONTEXT_CHARS = 600;
const MAX_DEFINITIONS = 6;

export interface PromptWord {
  term: string;
  note: string;
  context: string;
  dictionary: DictionaryInfo | null;
}

function clampText(value: string, max: number): string {
  const text = String(value ?? '');
  return text.length > max ? text.slice(0, max) : text;
}

function dictionaryText(dictionary: DictionaryInfo | null): string {
  if (!dictionary || !Array.isArray(dictionary.meanings)) return '';
  const lines: string[] = [];
  let count = 0;
  for (const meaning of dictionary.meanings) {
    const partOfSpeech = meaning.partOfSpeech ? `(${meaning.partOfSpeech}) ` : '';
    for (const definition of meaning.definitions) {
      if (!definition.definition) continue;
      lines.push(`- ${partOfSpeech}${definition.definition}`);
      count += 1;
      if (count >= MAX_DEFINITIONS) return lines.join('\n');
    }
  }
  return lines.join('\n');
}

export function buildSystemPrompt(word: PromptWord): string {
  const lines = [
    '你是一位耐心、专业的英语词汇导师，正在帮助一位中文母语的学习者真正掌握一个英文单词。',
    '回答要求：',
    '- 默认用简体中文回答；如果用户明确要求英文，可以用英文回答。',
    '- 简洁实用：先给结论，再给必要的解释，避免空话。',
    '- 结合下面提供的单词、词典释义、用户笔记和用户语境来回答。',
    '- 举例时给出英文例句，并附上中文翻译。',
    '- 对词源、词根的解释要谨慎；不确定就不要编造。',
    '',
    `当前单词：${word.term}`,
  ];
  const phonetic =
    word.dictionary?.phonetic ||
    word.dictionary?.phonetics.find((item) => item.text)?.text ||
    '';
  if (phonetic) lines.push(`音标：${phonetic}`);
  const meanings = dictionaryText(word.dictionary);
  if (meanings) {
    lines.push('词典释义：', meanings);
  } else {
    lines.push('（暂时没有词典释义；如需解释，请基于你的知识回答，并说明这是你的理解。）');
  }
  const note = clampText(word.note, MAX_NOTE_CHARS).trim();
  if (note) lines.push(`用户笔记：${note}`);
  const context = clampText(word.context, MAX_CONTEXT_CHARS).trim();
  if (context) lines.push(`用户语境：${context}`);
  return lines.join('\n');
}

export interface ChatPromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function buildChatMessages({
  word,
  priorMessages = [],
  userMessage,
}: {
  word: PromptWord;
  priorMessages?: ChatMessage[];
  userMessage: string;
}): ChatPromptMessage[] {
  const messages: ChatPromptMessage[] = [
    { role: 'system', content: buildSystemPrompt(word) },
  ];
  for (const message of priorMessages.slice(-20)) {
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    messages.push({ role: message.role, content: message.content });
  }
  messages.push({ role: 'user', content: userMessage });
  return messages;
}
