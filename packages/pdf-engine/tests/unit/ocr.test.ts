import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { OcrResultSchema } from '@omnipdf/shared';
import {
  createSamplePdf,
  extractOrOcrPdf,
  hasPngMagicHeader,
  imagesToPdf,
  runOcrOnImage,
} from '../../src/index.js';

function createMinimalValidPng(): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }

  const crc32 = (data: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i += 1) {
      crc = (crcTable[(crc ^ (data[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    out.set(Buffer.from(type, 'ascii'), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };

  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const idat = deflateSync(new Uint8Array([0, 10, 20, 30]));
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

describe('@omnipdf/pdf-engine OCR pipeline', () => {
  it('returns pdfjs text directly when PDF already has a text layer', async () => {
    const pdf = await createSamplePdf(['Digital text page one', 'Digital text page two']);
    const recognizer = vi.fn(async () => ({ text: 'Should not run', confidence: 50 }));

    const result = await extractOrOcrPdf(pdf, { language: 'spa', recognizer });

    expect(OcrResultSchema.safeParse(result).success).toBe(true);
    expect(result.engine).toBe('pdfjs');
    expect(result.language).toBe('spa');
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.confidence).toBe(100);
    expect(result.fullText).toContain('Digital text page one');
    expect(recognizer).not.toHaveBeenCalled();
  });

  it('extracts embedded raster images and invokes recognizer for scanned image-only PDFs', async () => {
    const png = createMinimalValidPng();
    const scannedPdf = await imagesToPdf([{ bytes: png, mimeType: 'image/png' }]);

    const receivedImages: Uint8Array[] = [];
    const recognizer = vi.fn(async (img: Uint8Array, lang: string) => {
      receivedImages.push(img);
      return { text: `  Scanned invoice (${lang})  `, confidence: 94.5 };
    });

    const result = await extractOrOcrPdf(scannedPdf, { language: 'eng', recognizer });

    expect(OcrResultSchema.safeParse(result).success).toBe(true);
    expect(result.engine).toBe('custom-ocr');
    expect(result.pages).toEqual([
      { pageNumber: 1, text: 'Scanned invoice (eng)', confidence: 94.5 },
    ]);
    expect(result.fullText).toBe('Scanned invoice (eng)');
    expect(recognizer).toHaveBeenCalledTimes(1);
    expect(receivedImages[0] && hasPngMagicHeader(receivedImages[0])).toBe(true);
  });

  it('invokes deterministic recognizer per page on blank textless PDFs', async () => {
    const blankPdf = await createSamplePdf(['', '']);
    let call = 0;
    const recognizer = vi.fn(async (_img: Uint8Array, lang: string) => {
      call += 1;
      return { text: `OCR page ${call} [${lang}]`, confidence: 88 };
    });

    const result = await extractOrOcrPdf(blankPdf, { language: 'spa', recognizer });
    expect(OcrResultSchema.safeParse(result).success).toBe(true);
    expect(result.pages).toHaveLength(2);
    expect(result.fullText).toBe('OCR page 1 [spa]\nOCR page 2 [spa]');
    expect(recognizer).toHaveBeenCalledTimes(2);
  });

  it('runOcrOnImage clamps confidence and trims whitespace with custom recognizer', async () => {
    const png = createMinimalValidPng();
    const res = await runOcrOnImage(png, {
      language: 'eng',
      recognizer: async () => ({ text: '  Detected Title\n  ', confidence: 140 }),
    });

    expect(res).toEqual({
      text: 'Detected Title',
      confidence: 100,
      language: 'eng',
    });
  });
});
