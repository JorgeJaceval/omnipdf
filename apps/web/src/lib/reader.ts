export type ReaderFontFamily = 'serif' | 'sans' | 'mono';
export type ReaderMeasure = 'narrow' | 'optimal' | 'wide';
export type ReaderLineHeight = 1.45 | 1.65 | 1.9;

export interface ReaderPreferences {
  fontFamily: ReaderFontFamily;
  fontSize: number;
  lineHeight: ReaderLineHeight;
  measure: ReaderMeasure;
  readingGuide: boolean;
  glossaryHighlights: boolean;
  keyboardShortcuts: boolean;
}

export interface ReflowBlock {
  kind: 'heading' | 'list-item' | 'paragraph';
  text: string;
}

export const READER_PREFS_STORAGE_KEY = 'omnipdf.readerPrefs.v1';
export const MIN_REFLOW_FONT_SIZE = 14;
export const MAX_REFLOW_FONT_SIZE = 28;
export const ALLOWED_LINE_HEIGHTS = [1.45, 1.65, 1.9] as const;

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  fontFamily: 'serif',
  fontSize: 18,
  lineHeight: 1.65,
  measure: 'optimal',
  readingGuide: false,
  glossaryHighlights: false,
  keyboardShortcuts: true,
};

const VALID_FONT_FAMILIES: readonly ReaderFontFamily[] = ['serif', 'sans', 'mono'];
const VALID_MEASURES: readonly ReaderMeasure[] = ['narrow', 'optimal', 'wide'];

const UNSAFE_CHARS_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

const HEADING_PREFIX_REGEX = /^#{1,6}\s+(.+)$/;
const LIST_ITEM_PREFIX_REGEX = /^(?:[-*•▪◦]|\d+[.)])\s+(.+)$/;
const STRONG_ENDING_REGEX = /[.!?…]$/;
const NEW_SENTENCE_START_REGEX = /^[\p{Lu}0-9¿¡]/u;
const HYPHEN_END_REGEX = /\p{L}-$/u;
const LOWER_START_REGEX = /^\p{Ll}/u;

const MAX_BLOCK_CHARS = 25_000;

function ownProp(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/** Validates untrusted preferences JSON against strict whitelists and bounds. */
export function sanitizeReaderPreferences(raw: unknown): ReaderPreferences {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_READER_PREFERENCES };
  }

  const record = raw as Record<string, unknown>;

  const rawFont = ownProp(record, 'fontFamily');
  const fontFamily: ReaderFontFamily =
    typeof rawFont === 'string' && VALID_FONT_FAMILIES.includes(rawFont as ReaderFontFamily)
      ? (rawFont as ReaderFontFamily)
      : DEFAULT_READER_PREFERENCES.fontFamily;

  const rawSize = ownProp(record, 'fontSize');
  const fontSize =
    typeof rawSize === 'number' && Number.isFinite(rawSize)
      ? Math.max(MIN_REFLOW_FONT_SIZE, Math.min(MAX_REFLOW_FONT_SIZE, Math.round(rawSize)))
      : DEFAULT_READER_PREFERENCES.fontSize;

  const rawLineHeight = ownProp(record, 'lineHeight');
  const lineHeight: ReaderLineHeight =
    typeof rawLineHeight === 'number' &&
    ALLOWED_LINE_HEIGHTS.includes(rawLineHeight as ReaderLineHeight)
      ? (rawLineHeight as ReaderLineHeight)
      : DEFAULT_READER_PREFERENCES.lineHeight;

  const rawMeasure = ownProp(record, 'measure');
  const measure: ReaderMeasure =
    typeof rawMeasure === 'string' && VALID_MEASURES.includes(rawMeasure as ReaderMeasure)
      ? (rawMeasure as ReaderMeasure)
      : DEFAULT_READER_PREFERENCES.measure;

  const rawGuide = ownProp(record, 'readingGuide');
  const readingGuide =
    typeof rawGuide === 'boolean' ? rawGuide : DEFAULT_READER_PREFERENCES.readingGuide;

  const rawHighlights = ownProp(record, 'glossaryHighlights');
  const glossaryHighlights =
    typeof rawHighlights === 'boolean'
      ? rawHighlights
      : DEFAULT_READER_PREFERENCES.glossaryHighlights;

  const rawKeyboardShortcuts = ownProp(record, 'keyboardShortcuts');
  const keyboardShortcuts =
    typeof rawKeyboardShortcuts === 'boolean'
      ? rawKeyboardShortcuts
      : DEFAULT_READER_PREFERENCES.keyboardShortcuts;

  return {
    fontFamily,
    fontSize,
    lineHeight,
    measure,
    readingGuide,
    glossaryHighlights,
    keyboardShortcuts,
  };
}

export function loadReaderPreferences(): ReaderPreferences {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_READER_PREFERENCES };
  }
  try {
    const raw = window.localStorage.getItem(READER_PREFS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_READER_PREFERENCES };
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizeReaderPreferences(parsed);
  } catch {
    return { ...DEFAULT_READER_PREFERENCES };
  }
}

export function saveReaderPreferences(prefs: ReaderPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const safe = sanitizeReaderPreferences(prefs);
    window.localStorage.setItem(READER_PREFS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/** Strips control characters and Unicode Bidi override marks to keep extracted text safe. */
export function sanitizeReadableText(raw: string): string {
  return raw.replace(UNSAFE_CHARS_REGEX, '');
}

function truncateBlockText(text: string): string {
  if (text.length <= MAX_BLOCK_CHARS) {
    return text;
  }
  return `${text.slice(0, MAX_BLOCK_CHARS - 1)}…`;
}

function splitBlankLineSections(normalizedText: string): string[][] {
  const sections: string[][] = [];
  let current: string[] = [];

  for (const rawLine of normalizedText.split('\n')) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) {
      if (current.length > 0) {
        sections.push(current);
        current = [];
      }
      continue;
    }
    current.push(trimmed);
  }

  if (current.length > 0) {
    sections.push(current);
  }

  return sections;
}

function parseSingleLineBlock(line: string): ReflowBlock {
  const headingMatch = HEADING_PREFIX_REGEX.exec(line);
  if (headingMatch && headingMatch[1]) {
    return { kind: 'heading', text: truncateBlockText(headingMatch[1].trim()) };
  }
  const listMatch = LIST_ITEM_PREFIX_REGEX.exec(line);
  if (listMatch && listMatch[1]) {
    return { kind: 'list-item', text: truncateBlockText(listMatch[1].trim()) };
  }
  return { kind: 'paragraph', text: truncateBlockText(line) };
}

/**
 * Reconstructs natural reading paragraphs, headings, and lists from PDF line-broken text
 * in linear O(n) time without ReDoS-prone regexes.
 */
export function reconstructReflowBlocks(rawText: string, maxBlocks = 600): ReflowBlock[] {
  const cleaned = sanitizeReadableText(rawText).replace(/\r\n?/g, '\n').replace(/\t/g, ' ');
  if (cleaned.trim().length === 0) {
    return [];
  }

  const sections = splitBlankLineSections(cleaned);
  const blocks: ReflowBlock[] = [];
  const cap = Math.max(1, maxBlocks);

  const pushBlock = (block: ReflowBlock): boolean => {
    if (blocks.length >= cap) {
      return false;
    }
    blocks.push({ kind: block.kind, text: truncateBlockText(block.text) });
    return blocks.length < cap;
  };

  for (const section of sections) {
    if (blocks.length >= cap) {
      break;
    }

    if (section.length === 1) {
      pushBlock(parseSingleLineBlock(section[0] ?? ''));
      continue;
    }

    let buffer = '';
    let prevLineLength = 0;

    const flushParagraph = (): boolean => {
      if (buffer.length === 0) {
        return blocks.length < cap;
      }
      const ok = pushBlock({ kind: 'paragraph', text: buffer });
      buffer = '';
      prevLineLength = 0;
      return ok;
    };

    for (const line of section) {
      if (blocks.length >= cap) {
        break;
      }

      const headingMatch = HEADING_PREFIX_REGEX.exec(line);
      if (headingMatch && headingMatch[1]) {
        if (!flushParagraph()) break;
        if (!pushBlock({ kind: 'heading', text: headingMatch[1].trim() })) break;
        continue;
      }

      const listMatch = LIST_ITEM_PREFIX_REGEX.exec(line);
      if (listMatch && listMatch[1]) {
        if (!flushParagraph()) break;
        if (!pushBlock({ kind: 'list-item', text: listMatch[1].trim() })) break;
        continue;
      }

      if (buffer.length === 0) {
        buffer = line;
        prevLineLength = line.length;
        continue;
      }

      const shouldBreakParagraph =
        prevLineLength > 0 &&
        prevLineLength < 44 &&
        STRONG_ENDING_REGEX.test(buffer) &&
        NEW_SENTENCE_START_REGEX.test(line);

      if (shouldBreakParagraph) {
        if (!flushParagraph()) break;
        buffer = line;
        prevLineLength = line.length;
        continue;
      }

      if (HYPHEN_END_REGEX.test(buffer) && LOWER_START_REGEX.test(line)) {
        buffer = `${buffer.slice(0, -1)}${line}`;
      } else {
        buffer = `${buffer} ${line}`;
      }
      prevLineLength = line.length;
    }

    if (buffer.length > 0 && blocks.length < cap) {
      flushParagraph();
    }
  }

  return blocks;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function estimateReadingMinutes(words: number, wpm = 220): number {
  if (!Number.isFinite(words) || words <= 0) {
    return 0;
  }
  return Math.max(1, Math.ceil(words / Math.max(80, wpm)));
}

export function getFontFamilyCss(family: ReaderFontFamily): string {
  switch (family) {
    case 'serif':
      return '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, Cambria, serif';
    case 'mono':
      return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
    case 'sans':
    default:
      return "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
  }
}

export function getMeasureMaxWidth(measure: ReaderMeasure): string {
  switch (measure) {
    case 'narrow':
      return '52ch';
    case 'wide':
      return '78ch';
    case 'optimal':
    default:
      return '66ch';
  }
}

/** Prevents keyboard shortcuts from hijacking typing inside form controls. */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as { tagName?: unknown; isContentEditable?: unknown };
  if (el.isContentEditable === true) {
    return true;
  }
  if (typeof el.tagName !== 'string') {
    return false;
  }
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION';
}
