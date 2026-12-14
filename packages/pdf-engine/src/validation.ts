import { createHash } from 'node:crypto';
import type { PDFFont, RGB } from 'pdf-lib';
import { PDFDocument, rgb } from 'pdf-lib';
import { MAX_PAGES_LIMIT, MAX_PDF_BYTES, OMNIPDF_APP_NAME } from '@omnipdf/shared';

export const PDF_MAGIC_HEADER = '%PDF-';
export const MIN_PDF_BYTES = 16;

const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const PDF_HEADER_VERSION_RE = /^%PDF-[12]\.\d/;
const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_MAGIC_BYTES = [0xff, 0xd8, 0xff] as const;
const EOF_TAIL_WINDOW = 1024;

function matchesPrefix(buffer: Uint8Array, prefix: readonly number[]): boolean {
  if (!(buffer instanceof Uint8Array) || buffer.byteLength < prefix.length) {
    return false;
  }
  for (let i = 0; i < prefix.length; i += 1) {
    if (buffer[i] !== prefix[i]) {
      return false;
    }
  }
  return true;
}

export function hasPdfMagicHeader(buffer: Uint8Array): boolean {
  return matchesPrefix(buffer, PDF_MAGIC_BYTES);
}

export function hasPngMagicHeader(buffer: Uint8Array): boolean {
  return matchesPrefix(buffer, PNG_MAGIC_BYTES);
}

export function hasJpegMagicHeader(buffer: Uint8Array): boolean {
  return matchesPrefix(buffer, JPEG_MAGIC_BYTES);
}

export function getEngineInfo(): { app: string; magicHeader: string } {
  return { app: OMNIPDF_APP_NAME, magicHeader: PDF_MAGIC_HEADER };
}

export function assertValidPdfBuffer(bytes: Uint8Array, maxBytes: number = MAX_PDF_BYTES): void {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('PDF input must be a Uint8Array');
  }

  if (typeof maxBytes !== 'number' || !Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new Error(`Invalid maxBytes limit: ${String(maxBytes)}`);
  }

  if (bytes.byteLength === 0) {
    throw new Error('PDF buffer cannot be empty');
  }

  if (bytes.byteLength > maxBytes) {
    throw new Error(
      `PDF size (${bytes.byteLength} bytes) exceeds maximum limit (${maxBytes} bytes)`,
    );
  }

  if (bytes.byteLength < MIN_PDF_BYTES) {
    throw new Error(`PDF buffer is too small (${bytes.byteLength} bytes); likely truncated`);
  }

  if (!hasPdfMagicHeader(bytes)) {
    throw new Error('Invalid PDF header: file must start with %PDF- at byte offset 0');
  }

  const headerSlice = Buffer.from(bytes.subarray(0, 8)).toString('ascii');
  if (!PDF_HEADER_VERSION_RE.test(headerSlice)) {
    throw new Error(`Unsupported or malformed PDF header version: "${headerSlice}"`);
  }

  const tailStart = Math.max(0, bytes.byteLength - EOF_TAIL_WINDOW);
  const tailText = Buffer.from(bytes.subarray(tailStart)).toString('latin1');
  if (!tailText.includes('%%EOF')) {
    throw new Error('Invalid or truncated PDF: missing %%EOF marker');
  }
}

export function computeSha256(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('Input for computeSha256 must be a Uint8Array');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

export async function loadValidatedPdfDocument(
  bytes: Uint8Array,
  maxBytes: number = MAX_PDF_BYTES,
): Promise<PDFDocument> {
  assertValidPdfBuffer(bytes, maxBytes);

  const pdfDoc = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
  const pageCount = pdfDoc.getPageCount();
  if (pageCount < 1) {
    throw new Error('Invalid or corrupt PDF: document contains zero pages');
  }
  if (pageCount > MAX_PAGES_LIMIT) {
    throw new Error(`PDF page count (${pageCount}) exceeds maximum limit (${MAX_PAGES_LIMIT})`);
  }
  return pdfDoc;
}

export function parseHexColor(hex: string): RGB {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
  if (!match || !match[1] || !match[2] || !match[3]) {
    throw new Error(`Invalid hex color: "${hex}"`);
  }
  return rgb(
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255,
  );
}

export function normalizeTypographyForWinAnsi(text: string): string {
  return text
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/[\u2713\u2714]/g, '[ok]');
}

export function toWinAnsiSafeText(text: string, font: PDFFont): string {
  const cleaned = normalizeTypographyForWinAnsi(text.replace(/\r?\n/g, ' '));
  try {
    font.encodeText(cleaned);
    return cleaned;
  } catch {
    let out = '';
    for (const ch of cleaned) {
      try {
        font.encodeText(ch);
        out += ch;
      } catch {
        out += '?';
      }
    }
    return out;
  }
}
