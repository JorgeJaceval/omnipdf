import { describe, expect, it } from 'vitest';
import { DiffResultSchema } from '@omnipdf/shared';
import {
  assertValidPdfBuffer,
  computeSha256,
  createSamplePdf,
  diffPdfs,
  extractPdfText,
  getEngineInfo,
  hasPdfMagicHeader,
  inspectPdf,
  PDF_MAGIC_HEADER,
} from '../../src/index.js';

describe('@omnipdf/pdf-engine inspect, text extraction, and diff', () => {
  it('exposes engine info, magic header validation, and SHA-256 hashing', async () => {
    expect(PDF_MAGIC_HEADER).toBe('%PDF-');
    expect(getEngineInfo()).toEqual({ app: 'OmniPDF', magicHeader: '%PDF-' });

    const pdf = await createSamplePdf(['Hello OmniPDF'], {
      title: 'Intro Document',
      author: 'Ada Lovelace',
    });

    expect(hasPdfMagicHeader(pdf)).toBe(true);
    expect(() => assertValidPdfBuffer(pdf)).not.toThrow();

    const hash = computeSha256(pdf);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(computeSha256(pdf)).toBe(hash);
  });

  it('inspects metadata, page count, hash, and byte size of generated PDFs', async () => {
    const pdf = await createSamplePdf(['Page One', 'Page Two', 'Page Three'], {
      title: 'Quarterly Report',
      author: 'Grace Hopper',
    });

    const info = await inspectPdf(pdf);
    expect(info.pageCount).toBe(3);
    expect(info.title).toBe('Quarterly Report');
    expect(info.author).toBe('Grace Hopper');
    expect(info.sizeBytes).toBe(pdf.byteLength);
    expect(info.sha256).toBe(computeSha256(pdf));
  });

  it('extracts multi-page text with pdfjs-dist without detaching caller buffer', async () => {
    const pdf = await createSamplePdf([
      'First page line one\nFirst page line two',
      'Second page content with Spanish accents: información técnica',
    ]);
    const originalByteLength = pdf.byteLength;

    const extracted = await extractPdfText(pdf);
    expect(pdf.byteLength).toBe(originalByteLength);
    expect(extracted.pages).toHaveLength(2);
    expect(extracted.pages[0]?.pageNumber).toBe(1);
    expect(extracted.pages[0]?.text).toContain('First page line one');
    expect(extracted.pages[0]?.text).toContain('First page line two');
    expect(extracted.pages[1]?.pageNumber).toBe(2);
    expect(extracted.pages[1]?.text).toContain('información técnica');
    expect(extracted.fullText).toContain('First page line one');
    expect(extracted.fullText).toContain('Second page content');
  });

  it('computes structured line diffs between two PDFs', async () => {
    const leftPdf = await createSamplePdf(['Header Line\nOriginal Clause\nFooter Line']);
    const rightPdf = await createSamplePdf([
      'Header Line\nRevised Clause\nFooter Line',
      'Appended Second Page',
    ]);

    const diff = await diffPdfs(leftPdf, rightPdf);
    expect(DiffResultSchema.safeParse(diff).success).toBe(true);
    expect(diff.leftPageCount).toBe(1);
    expect(diff.rightPageCount).toBe(2);
    expect(diff.addedLines).toBeGreaterThanOrEqual(2);
    expect(diff.removedLines).toBeGreaterThanOrEqual(1);
    expect(diff.unchangedLines).toBeGreaterThanOrEqual(2);
    expect(
      diff.hunks.some((h) => h.type === 'removed' && h.value.includes('Original Clause')),
    ).toBe(true);
    expect(diff.hunks.some((h) => h.type === 'added' && h.value.includes('Revised Clause'))).toBe(
      true,
    );

    const sameDiff = await diffPdfs(leftPdf, leftPdf);
    expect(sameDiff.addedLines).toBe(0);
    expect(sameDiff.removedLines).toBe(0);
    expect(sameDiff.unchangedLines).toBeGreaterThanOrEqual(3);
  });
});
