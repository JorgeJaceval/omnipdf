import { deflateSync, inflateSync } from 'node:zlib';
import type { PDFDocument } from 'pdf-lib';
import { PDFDict, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { MAX_PDF_BYTES, type OcrPageResult, type OcrResult } from '@omnipdf/shared';
import { extractPdfText } from './inspect.js';
import { extractPages } from './operations.js';
import {
  assertValidPdfBuffer,
  hasJpegMagicHeader,
  hasPngMagicHeader,
  loadValidatedPdfDocument,
} from './validation.js';

export type OcrRecognizer = (
  img: Uint8Array,
  lang: string,
) => Promise<{ text: string; confidence: number }>;

export interface OcrOptions {
  language?: string;
  recognizer?: OcrRecognizer;
}

export interface ImageOcrResult {
  text: string;
  confidence: number;
  language: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i] ?? 0;
    const lookup = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = lookup ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  const crcInput = chunk.subarray(4, 8 + data.length);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return chunk;
}

function encodeRawPixelsAsPng(
  pixels: Uint8Array,
  width: number,
  height: number,
  colorType: 0 | 2,
): Uint8Array | undefined {
  const bytesPerPixel = colorType === 2 ? 3 : 1;
  const expectedLength = width * height * bytesPerPixel;
  if (pixels.byteLength < expectedLength) {
    return undefined;
  }

  const rowStride = width * bytesPerPixel;
  const filtered = new Uint8Array(height * (rowStride + 1));
  for (let row = 0; row < height; row += 1) {
    const outOffset = row * (rowStride + 1);
    filtered[outOffset] = 0; // Filter type 0 (None)
    filtered.set(pixels.subarray(row * rowStride, (row + 1) * rowStride), outOffset + 1);
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = colorType;
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', deflateSync(filtered));
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let offset = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function extractFirstRasterImageFromPage(
  pdfDoc: PDFDocument,
  pageIndex: number,
): Uint8Array | undefined {
  const page = pdfDoc.getPage(pageIndex);
  const resources = page.node.Resources();
  if (!resources) {
    return undefined;
  }

  const xObjects = resources.lookup(PDFName.of('XObject'));
  if (!(xObjects instanceof PDFDict)) {
    return undefined;
  }

  for (const [, ref] of xObjects.entries()) {
    const obj = pdfDoc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) {
      continue;
    }

    const subtype = obj.dict.lookup(PDFName.of('Subtype'));
    if (subtype !== PDFName.of('Image')) {
      continue;
    }

    const filter = obj.dict.lookup(PDFName.of('Filter'));
    if (filter === PDFName.of('DCTDecode') && hasJpegMagicHeader(obj.contents)) {
      return new Uint8Array(obj.contents);
    }

    if (filter === PDFName.of('FlateDecode')) {
      const widthObj = obj.dict.lookup(PDFName.of('Width'));
      const heightObj = obj.dict.lookup(PDFName.of('Height'));
      const bpcObj = obj.dict.lookup(PDFName.of('BitsPerComponent'));
      const colorSpace = obj.dict.lookup(PDFName.of('ColorSpace'));

      if (
        widthObj instanceof PDFNumber &&
        heightObj instanceof PDFNumber &&
        bpcObj instanceof PDFNumber &&
        bpcObj.asNumber() === 8
      ) {
        const colorType =
          colorSpace === PDFName.of('DeviceRGB')
            ? 2
            : colorSpace === PDFName.of('DeviceGray')
              ? 0
              : undefined;
        if (colorType !== undefined) {
          try {
            const rawPixels = inflateSync(obj.contents);
            const png = encodeRawPixelsAsPng(
              rawPixels,
              widthObj.asNumber(),
              heightObj.asNumber(),
              colorType,
            );
            if (png) {
              return png;
            }
          } catch {
            // Fall through if stream cannot be decoded as simple RGB/Gray Flate image
          }
        }
      }
    }
  }

  return undefined;
}

function isSupportedTesseractImage(bytes: Uint8Array): boolean {
  if (hasPngMagicHeader(bytes) || hasJpegMagicHeader(bytes)) {
    return true;
  }
  // BMP ('BM') or WebP ('RIFF....WEBP')
  if (bytes.byteLength >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return true;
  }
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true;
  }
  return false;
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

export async function runOcrOnImage(
  imageBytes: Uint8Array,
  opts: OcrOptions = {},
): Promise<ImageOcrResult> {
  if (!(imageBytes instanceof Uint8Array) || imageBytes.byteLength === 0) {
    throw new Error('runOcrOnImage requires a non-empty Uint8Array');
  }
  if (imageBytes.byteLength > MAX_PDF_BYTES) {
    throw new Error(`Image size (${imageBytes.byteLength} bytes) exceeds maximum limit`);
  }

  const language = opts.language?.trim() || 'eng';

  if (opts.recognizer) {
    const result = await opts.recognizer(imageBytes, language);
    return {
      text: result.text.trim(),
      confidence: clampConfidence(result.confidence),
      language,
    };
  }

  if (!isSupportedTesseractImage(imageBytes)) {
    throw new Error('Unsupported image format for Tesseract OCR; expected PNG, JPEG, BMP, or WebP');
  }

  const tesseractModule = await import('tesseract.js');
  const tesseract = tesseractModule.default ?? tesseractModule;
  const recognized = await tesseract.recognize(Buffer.from(imageBytes), language);

  return {
    text: recognized.data.text.trim(),
    confidence: clampConfidence(recognized.data.confidence),
    language,
  };
}

export async function extractOrOcrPdf(
  bytes: Uint8Array,
  opts: OcrOptions = {},
): Promise<OcrResult> {
  assertValidPdfBuffer(bytes);
  const language = opts.language?.trim() || 'eng';

  const extracted = await extractPdfText(bytes);
  if (extracted.fullText.trim().length > 0) {
    return {
      pages: extracted.pages.map((p) => ({
        pageNumber: p.pageNumber,
        text: p.text,
        confidence: 100,
      })),
      fullText: extracted.fullText,
      language,
      engine: 'pdfjs',
    };
  }

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const totalPages = pdfDoc.getPageCount();
  const ocrPages: OcrPageResult[] = [];

  for (let i = 0; i < totalPages; i += 1) {
    const pageNumber = i + 1;
    const embeddedImage = extractFirstRasterImageFromPage(pdfDoc, i);

    if (embeddedImage) {
      const pageOcr = await runOcrOnImage(embeddedImage, {
        language,
        ...(opts.recognizer ? { recognizer: opts.recognizer } : {}),
      });
      ocrPages.push({
        pageNumber,
        text: pageOcr.text,
        confidence: pageOcr.confidence,
      });
      continue;
    }

    if (opts.recognizer) {
      const singlePageBytes = totalPages === 1 ? bytes : await extractPages(bytes, [pageNumber]);
      const pageOcr = await runOcrOnImage(singlePageBytes, {
        language,
        recognizer: opts.recognizer,
      });
      ocrPages.push({
        pageNumber,
        text: pageOcr.text,
        confidence: pageOcr.confidence,
      });
      continue;
    }

    ocrPages.push({
      pageNumber,
      text: '',
      confidence: 0,
    });
  }

  const fullText = ocrPages
    .map((p) => p.text)
    .filter((t) => t.length > 0)
    .join('\n');

  return {
    pages: ocrPages,
    fullText,
    language,
    engine: opts.recognizer ? 'custom-ocr' : 'tesseract.js',
  };
}
