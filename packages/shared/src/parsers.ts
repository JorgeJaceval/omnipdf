import { MAX_PAGES_LIMIT } from './constants.js';
import type { PdfBidirectionalLink } from './schemas.js';

const MAX_RANGE_INPUT_LENGTH = 50_000;
const SINGLE_PAGE_RE = /^(\d+)$/;
const PAGE_SPAN_RE = /^(\d+)\s*-\s*(\d+)$/;
const DOCUMENT_ID_RE = /^[A-Za-z0-9._-]+$/;
const BIDIRECTIONAL_BRACKET_RE = /\[\[([^[\]\r\n]+)\]\]/g;
const BIDIRECTIONAL_INNER_RE = /^pdf:([A-Za-z0-9._-]+)(?:#p=([1-9]\d*))?(?:\|([^|[\]\r\n]+))?$/;
const FTS5_OPERATORS = new Set(['AND', 'OR', 'NOT', 'NEAR']);
const MAX_FTS_TOKENS = 20;
const MAX_FTS_TOKEN_LENGTH = 64;

export function parsePageRange(input: string, totalPages: number): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error(`Invalid totalPages value: ${String(totalPages)}`);
  }

  if (typeof input !== 'string') {
    throw new Error('Page range input must be a string');
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new Error('Page range cannot be empty');
  }

  if (trimmed.length > MAX_RANGE_INPUT_LENGTH) {
    throw new Error(`Page range expression exceeds maximum length of ${MAX_RANGE_INPUT_LENGTH}`);
  }

  const segments = trimmed.split(',');
  if (segments.length > MAX_PAGES_LIMIT) {
    throw new Error(`Page range exceeds maximum of ${MAX_PAGES_LIMIT} pages`);
  }

  const result: number[] = [];
  const seen = new Set<number>();
  let expandedCount = 0;

  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    if (segment.length === 0) {
      throw new Error(`Invalid empty segment in page range: "${input}"`);
    }

    const singleMatch = SINGLE_PAGE_RE.exec(segment);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (!Number.isSafeInteger(page) || page <= 0) {
        throw new Error(`Page number must be a positive integer: "${segment}"`);
      }
      if (page > MAX_PAGES_LIMIT) {
        throw new Error(`Page number ${page} exceeds maximum limit of ${MAX_PAGES_LIMIT}`);
      }
      if (page > totalPages) {
        throw new Error(`Page number ${page} exceeds total pages (${totalPages})`);
      }

      expandedCount += 1;
      if (expandedCount > MAX_PAGES_LIMIT) {
        throw new Error(`Page range exceeds maximum of ${MAX_PAGES_LIMIT} pages`);
      }

      if (!seen.has(page)) {
        seen.add(page);
        result.push(page);
      }
      continue;
    }

    const spanMatch = PAGE_SPAN_RE.exec(segment);
    if (spanMatch) {
      const start = Number(spanMatch[1]);
      const end = Number(spanMatch[2]);

      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end <= 0) {
        throw new Error(`Page range bounds must be positive integers: "${segment}"`);
      }
      if (start > end) {
        throw new Error(`Inverted page range is not allowed: "${segment}"`);
      }
      if (end > MAX_PAGES_LIMIT || end - start + 1 > MAX_PAGES_LIMIT) {
        throw new Error(`Page range "${segment}" exceeds maximum limit of ${MAX_PAGES_LIMIT}`);
      }
      if (end > totalPages) {
        throw new Error(`Page range "${segment}" exceeds total pages (${totalPages})`);
      }

      const spanLength = end - start + 1;
      expandedCount += spanLength;
      if (expandedCount > MAX_PAGES_LIMIT) {
        throw new Error(`Page range exceeds maximum of ${MAX_PAGES_LIMIT} pages`);
      }

      for (let page = start; page <= end; page += 1) {
        if (!seen.has(page)) {
          seen.add(page);
          result.push(page);
        }
      }
      continue;
    }

    throw new Error(`Invalid page range token: "${segment}"`);
  }

  return result;
}

export function validatePageOrder(order: number[], totalPages: number): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error(`Invalid totalPages value: ${String(totalPages)}`);
  }

  if (!Array.isArray(order) || order.length === 0) {
    throw new Error('Page order must be a non-empty array');
  }

  if (order.length > MAX_PAGES_LIMIT) {
    throw new Error(`Page order exceeds maximum limit of ${MAX_PAGES_LIMIT} pages`);
  }

  const validated: number[] = [];
  for (const page of order) {
    if (typeof page !== 'number' || !Number.isInteger(page)) {
      throw new Error(`Page order contains non-integer value: ${String(page)}`);
    }
    if (page < 1 || page > totalPages || page > MAX_PAGES_LIMIT) {
      throw new Error(`Page number ${page} is out of bounds (1..${totalPages})`);
    }
    validated.push(page);
  }

  return validated;
}

export function parseBidirectionalLinks(markdown: string): PdfBidirectionalLink[] {
  if (typeof markdown !== 'string' || markdown.length === 0) {
    return [];
  }

  const links: PdfBidirectionalLink[] = [];
  BIDIRECTIONAL_BRACKET_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = BIDIRECTIONAL_BRACKET_RE.exec(markdown)) !== null) {
    const raw = match[0];
    const inner = match[1];
    if (!inner) {
      continue;
    }

    const parsed = BIDIRECTIONAL_INNER_RE.exec(inner);
    if (!parsed) {
      continue;
    }

    const documentId = parsed[1];
    const rawPage = parsed[2];
    const rawLabel = parsed[3];

    if (!documentId) {
      continue;
    }

    let page: number | undefined;
    if (rawPage !== undefined) {
      const parsedPage = Number(rawPage);
      if (!Number.isSafeInteger(parsedPage) || parsedPage < 1 || parsedPage > MAX_PAGES_LIMIT) {
        continue;
      }
      page = parsedPage;
    }

    let label: string | undefined;
    if (rawLabel !== undefined) {
      const trimmedLabel = rawLabel.trim();
      if (trimmedLabel.length === 0) {
        continue;
      }
      label = trimmedLabel;
    }

    links.push({
      raw,
      documentId,
      ...(page !== undefined ? { page } : {}),
      ...(label !== undefined ? { label } : {}),
    });
  }

  return links;
}

export function formatBidirectionalLink(documentId: string, page?: number, label?: string): string {
  const cleanId = typeof documentId === 'string' ? documentId.trim() : '';
  if (!DOCUMENT_ID_RE.test(cleanId)) {
    throw new Error(`Invalid documentId for bidirectional link: "${String(documentId)}"`);
  }

  let inner = `pdf:${cleanId}`;

  if (page !== undefined) {
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGES_LIMIT) {
      throw new Error(`Invalid page number for bidirectional link: ${String(page)}`);
    }
    inner += `#p=${page}`;
  }

  if (label !== undefined) {
    const cleanLabel = label.trim();
    if (cleanLabel.length > 0) {
      if (/[[\]|\r\n]/.test(cleanLabel)) {
        throw new Error('Bidirectional link label cannot contain brackets, pipes, or newlines');
      }
      inner += `|${cleanLabel}`;
    }
  }

  return `[[${inner}]]`;
}

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      out += ' ';
    } else {
      out += input[i] ?? '';
    }
  }
  return out;
}

export function sanitizeFtsQuery(raw: string): string {
  if (typeof raw !== 'string') {
    return '';
  }

  const withoutControl = stripControlChars(raw);
  const normalized = withoutControl.replace(/[^\p{L}\p{N}_]+/gu, ' ').trim();

  if (normalized.length === 0) {
    return '';
  }

  const rawTokens = normalized.split(/\s+/);
  const safeTokens: string[] = [];

  for (const token of rawTokens) {
    if (token.length === 0) {
      continue;
    }
    if (FTS5_OPERATORS.has(token.toUpperCase())) {
      continue;
    }
    const clipped = token.slice(0, MAX_FTS_TOKEN_LENGTH);
    safeTokens.push(`"${clipped}"*`);
    if (safeTokens.length >= MAX_FTS_TOKENS) {
      break;
    }
  }

  return safeTokens.join(' ');
}
