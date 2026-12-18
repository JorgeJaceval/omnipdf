import type { Request } from 'express';
import {
  extractPdfText,
  type ExtractedPdfPageText,
  type ExtractedPdfText,
} from '@omnipdf/pdf-engine';
import type { Document } from '@omnipdf/shared';
import { badRequest, toBadRequest } from '../errors.js';

export function getParam(req: Request, key: string): string {
  const value = req.params[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw badRequest(`Missing route parameter: ${key}`);
  }
  return value;
}

export function getQueryString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return undefined;
}

export function parseOptionalBooleanQuery(value: unknown, fieldName: string): boolean | undefined {
  const raw = getQueryString(value);
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'true' || lowered === '1') {
    return true;
  }
  if (lowered === 'false' || lowered === '0') {
    return false;
  }
  throw badRequest(`Invalid boolean query parameter "${fieldName}"`);
}

export function isDownloadFlag(value: unknown): boolean {
  const raw = getQueryString(value);
  if (!raw) {
    return false;
  }
  const lowered = raw.trim().toLowerCase();
  return lowered === '1' || lowered === 'true';
}

export interface ReadingStats {
  wordCount: number;
  estimatedReadingMinutes: number;
}

export interface DocumentTextPayload extends ReadingStats {
  pages: ExtractedPdfPageText[];
  fullText: string;
}

/** Counts words and estimates reading time in minutes at ~220 wpm. */
export function computeReadingStats(fullText: string): ReadingStats {
  const trimmed = fullText.trim();
  if (trimmed.length === 0) {
    return { wordCount: 0, estimatedReadingMinutes: 0 };
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return {
    wordCount,
    estimatedReadingMinutes: wordCount === 0 ? 0 : Math.max(1, Math.ceil(wordCount / 220)),
  };
}

/** Extracts per-page PDF text (with OCR fallback) alongside reading time metrics. */
export async function extractDocumentTextWithStats(
  doc: Pick<Document, 'ocrApplied' | 'extractedText'>,
  bytes: Uint8Array,
): Promise<DocumentTextPayload> {
  let extracted: ExtractedPdfText;
  try {
    extracted = await extractPdfText(bytes);
  } catch (error) {
    throw toBadRequest(error, 'Failed to extract text from PDF');
  }

  if (
    extracted.fullText.trim().length === 0 &&
    doc.ocrApplied &&
    doc.extractedText &&
    doc.extractedText.trim().length > 0
  ) {
    const fallbackPages =
      extracted.pages.length > 0
        ? extracted.pages.map((p, idx) =>
            idx === 0 ? { pageNumber: p.pageNumber, text: doc.extractedText ?? '' } : p,
          )
        : [{ pageNumber: 1, text: doc.extractedText }];
    return {
      pages: fallbackPages,
      fullText: doc.extractedText,
      ...computeReadingStats(doc.extractedText),
    };
  }

  return {
    pages: extracted.pages,
    fullText: extracted.fullText,
    ...computeReadingStats(extracted.fullText),
  };
}
