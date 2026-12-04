/**
 * Plain-text (TXT) book support: decoding and chapter/paragraph splitting.
 *
 * Decoding order matches the spec: UTF-8 first, then gb18030 (the common
 * encoding for Chinese downloaded novels). UTF-16 BOMs are handled explicitly
 * so a mislabelled file still opens.
 */

export interface TextChapter {
  title: string;
  paragraphs: string[];
}

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

function createDecoder(label: string): TextDecoder | null {
  try {
    return new TextDecoder(label);
  } catch {
    return null;
  }
}

const GB18030_DECODER = createDecoder('gb18030');

const MAX_CHAPTER_TITLE_LENGTH = 80;
const PREFACE_MIN_LENGTH = 300;
const NO_HEADING_CHUNK_SIZE = 8000;
const HARD_WRAP_THRESHOLD = 60;
const MAX_PARAGRAPH_LENGTH = 1200;

const CHAPTER_TITLE_PATTERNS: RegExp[] = [
  // 第 1 章 / 第十二回 / 第三卷 ...
  /^第\s*[0-9０-９零〇一二三四五六七八九十百千万两]+\s*[章回节卷篇部集](?:\s*[:：、.．\-—]?\s*\S.*)?$/,
  // Chapter 3 / CHAPTER IV / Part 2: ...
  /^(?:chapter|part|section|book)\s+(?:\d+|[ivxlcdm]+)(?:\s*[:：、.．\-—]\s*\S.*)?$/i,
  // 序章 / 前言 / 楔子 / 尾声 / 番外 ...
  /^(?:序章|序言|自序|前言|引子|楔子|尾声|终章|后记|番外|附录)(?:\s*[:：、.．\-—]?\s*\S.*)?$/,
];

/** Decode a TXT file buffer into a normalised string. */
export function decodeTextFile(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) throw new Error('文件内容为空。');
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return normaliseNewlines(new TextDecoder('utf-16le').decode(buffer));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return normaliseNewlines(new TextDecoder('utf-16be').decode(buffer));
  }
  try {
    return normaliseNewlines(UTF8_DECODER.decode(buffer));
  } catch {
    if (!GB18030_DECODER) {
      throw new Error('无法识别 TXT 文件编码，请另存为 UTF-8 后重试。');
    }
    return normaliseNewlines(GB18030_DECODER.decode(buffer));
  }
}

function normaliseNewlines(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Book title from a file name (`三体.epub` → `三体`). */
export function fileNameToTitle(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim();
  return base || '未命名书籍';
}

function matchChapterTitle(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > MAX_CHAPTER_TITLE_LENGTH) return null;
  if (/[。，,；;]$/.test(trimmed)) return null;
  for (const pattern of CHAPTER_TITLE_PATTERNS) {
    if (pattern.test(trimmed)) return trimmed;
  }
  return null;
}

/** Split a whole TXT book into chapters (headings, or ~8k-character chunks). */
export function splitTxtIntoChapters(text: string): TextChapter[] {
  const normalised = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  if (!normalised.trim()) return [];
  const lines = normalised.split('\n');
  const sections: { title: string; lines: string[] }[] = [];
  const prefaceLines: string[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const title = matchChapterTitle(line);
    if (title) {
      if (current) sections.push(current);
      current = { title, lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else {
      prefaceLines.push(line);
    }
  }
  if (current) sections.push(current);

  const prefaceText = prefaceLines.join('\n');
  const chapters: TextChapter[] = [];
  // Only keep a "前言" chapter when real chapter headings exist; otherwise the
  // preface is simply the start of the (heading-less) book.
  if (sections.length > 0 && prefaceText.trim().length >= PREFACE_MIN_LENGTH) {
    const paragraphs = splitParagraphs(prefaceText);
    if (paragraphs.length > 0) chapters.push({ title: '前言', paragraphs });
  }
  for (const section of sections) {
    const paragraphs = splitParagraphs(section.lines.join('\n'));
    if (paragraphs.length > 0) chapters.push({ title: section.title, paragraphs });
  }
  if (chapters.length > 0) return chapters;
  return chunkTextIntoChapters(prefaceText);
}

function chunkTextIntoChapters(text: string): TextChapter[] {
  const paragraphs = splitParagraphs(text);
  if (paragraphs.length === 0) return [];
  const chapters: TextChapter[] = [];
  let buffer: string[] = [];
  let length = 0;
  for (const paragraph of paragraphs) {
    buffer.push(paragraph);
    length += paragraph.length;
    if (length >= NO_HEADING_CHUNK_SIZE) {
      chapters.push({ title: `第 ${chapters.length + 1} 章`, paragraphs: buffer });
      buffer = [];
      length = 0;
    }
  }
  if (buffer.length > 0) {
    chapters.push({ title: `第 ${chapters.length + 1} 章`, paragraphs: buffer });
  }
  return chapters;
}

function splitParagraphs(rawText: string): string[] {
  const text = rawText.trim();
  if (!text) return [];
  const blocks = text
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  let paragraphs: string[];
  if (blocks.length > 1) {
    // Standard blank-line separated text: a block is one paragraph, even when
    // the source additionally hard-wrapped it over several lines.
    paragraphs = blocks.flatMap((block) => {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      return lines.length > 1 ? [lines.join(' ')] : lines;
    });
  } else {
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length <= 1) {
      paragraphs = lines;
    } else {
      const average = lines.reduce((sum, line) => sum + line.length, 0) / lines.length;
      paragraphs = average > HARD_WRAP_THRESHOLD ? groupHardWrappedLines(lines) : lines;
    }
  }
  return splitLongParagraphs(cleanParagraphs(paragraphs));
}

/** Join hard-wrapped lines back into ~one sentence/paragraph-size block. */
function groupHardWrappedLines(lines: string[]): string[] {
  const paragraphs: string[] = [];
  let buffer: string[] = [];
  for (const line of lines) {
    buffer.push(line);
    const merged = buffer.join(' ');
    if (merged.length >= 400 && /[.!?;:。！？；：”’」』"]$/.test(line)) {
      paragraphs.push(merged);
      buffer = [];
    }
  }
  if (buffer.length > 0) paragraphs.push(buffer.join(' '));
  return paragraphs;
}

function cleanParagraphs(paragraphs: string[]): string[] {
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    const cleaned = paragraph
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    if (cleaned) result.push(cleaned);
  }
  return result;
}

/** Very long single-paragraph screens (no blank lines at all) are split for readability. */
function splitLongParagraphs(paragraphs: string[]): string[] {
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= MAX_PARAGRAPH_LENGTH) {
      result.push(paragraph);
      continue;
    }
    let remaining = paragraph;
    while (remaining.length > MAX_PARAGRAPH_LENGTH) {
      const searchFrom = Math.min(1000, remaining.length - 1);
      const candidates = [
        remaining.lastIndexOf('。', searchFrom),
        remaining.lastIndexOf('！', searchFrom),
        remaining.lastIndexOf('？', searchFrom),
        remaining.lastIndexOf('. ', searchFrom),
        remaining.lastIndexOf('! ', searchFrom),
        remaining.lastIndexOf('? ', searchFrom),
      ];
      let cut = Math.max(...candidates);
      if (cut < 400) cut = searchFrom;
      result.push(remaining.slice(0, cut + 1).trim());
      remaining = remaining.slice(cut + 1).trim();
    }
    if (remaining) result.push(remaining);
  }
  return result;
}
