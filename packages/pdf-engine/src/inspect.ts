import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { MAX_PAGES_LIMIT } from '@omnipdf/shared';
import { assertValidPdfBuffer, computeSha256, loadValidatedPdfDocument } from './validation.js';

const require = createRequire(import.meta.url);
const workerPath = require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs');
pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;

export interface PdfInspectionResult {
  pageCount: number;
  title?: string;
  author?: string;
  sha256: string;
  sizeBytes: number;
}

export interface ExtractedPdfPageText {
  pageNumber: number;
  text: string;
}

export interface ExtractedPdfText {
  pages: ExtractedPdfPageText[];
  fullText: string;
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspectionResult> {
  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const pageCount = pdfDoc.getPageCount();

  const rawTitle = pdfDoc.getTitle()?.trim();
  const rawAuthor = pdfDoc.getAuthor()?.trim();

  return {
    pageCount,
    ...(rawTitle ? { title: rawTitle } : {}),
    ...(rawAuthor ? { author: rawAuthor } : {}),
    sha256: computeSha256(bytes),
    sizeBytes: bytes.byteLength,
  };
}

export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedPdfText> {
  assertValidPdfBuffer(bytes);

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    isEvalSupported: false,
    useWorkerFetch: false,
    verbosity: 0,
  });

  let pdf: Awaited<typeof loadingTask.promise> | undefined;
  try {
    pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PAGES_LIMIT) {
      throw new Error(
        `PDF page count (${pdf.numPages}) exceeds maximum limit (${MAX_PAGES_LIMIT})`,
      );
    }

    const pages: ExtractedPdfPageText[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const lines: string[] = [];
        let currentLine = '';
        let lastY: number | undefined;

        for (const item of content.items) {
          if (!('str' in item)) {
            continue;
          }

          const y =
            Array.isArray(item.transform) && typeof item.transform[5] === 'number'
              ? item.transform[5]
              : undefined;

          if (
            lastY !== undefined &&
            y !== undefined &&
            Math.abs(y - lastY) > 2 &&
            currentLine.length > 0
          ) {
            lines.push(currentLine.trimEnd());
            currentLine = '';
          }

          if (item.str.length > 0) {
            if (currentLine.length > 0 && !currentLine.endsWith(' ') && !item.str.startsWith(' ')) {
              currentLine += ' ';
            }
            currentLine += item.str;
          }

          if (item.hasEOL) {
            lines.push(currentLine.trimEnd());
            currentLine = '';
            lastY = undefined;
          } else if (y !== undefined) {
            lastY = y;
          }
        }

        if (currentLine.trim().length > 0) {
          lines.push(currentLine.trimEnd());
        }

        const text = lines
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .join('\n');

        pages.push({ pageNumber, text });
      } finally {
        page.cleanup();
      }
    }

    const fullText = pages
      .map((p) => p.text)
      .filter((t) => t.length > 0)
      .join('\n');

    return { pages, fullText };
  } finally {
    if (pdf) {
      await pdf.destroy();
    }
    await loadingTask.destroy();
  }
}
