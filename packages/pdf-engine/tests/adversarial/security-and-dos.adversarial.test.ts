import { describe, expect, it } from 'vitest';
import {
  assertValidPdfBuffer,
  burnAnnotations,
  compressPdf,
  createSamplePdf,
  deletePages,
  extractOrOcrPdf,
  extractPages,
  extractPdfText,
  imagesToPdf,
  inspectPdf,
  mergePdfs,
  redactPdf,
  reorderAndRotatePages,
  rotatePages,
  runOcrOnImage,
  signPdf,
  splitPdf,
} from '../../src/index.js';

describe('@omnipdf/pdf-engine adversarial security & DoS suite', () => {
  it('rejects polyglot payloads masquerading as PDFs', async () => {
    const polyglots = [
      Buffer.from('<html><body>%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF</body></html>'),
      Buffer.from('<script>alert(1)</script>%PDF-1.7\n%%EOF'),
      Buffer.from('GIF89a%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF'),
      Buffer.from('PK\x03\x04%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF'),
      Buffer.from('   %PDF-1.7\n1 0 obj<<>>endobj\n%%EOF'),
    ];

    for (const payload of polyglots) {
      expect(() => assertValidPdfBuffer(payload)).toThrow();
      await expect(inspectPdf(payload)).rejects.toThrow();
      await expect(extractPdfText(payload)).rejects.toThrow();
    }
  });

  it('rejects empty, truncated, corrupted, and oversized PDF buffers', async () => {
    const realPdf = await createSamplePdf(['Valid content']);
    const truncated = realPdf.subarray(0, Math.floor(realPdf.byteLength / 2));
    const headerOnly = Buffer.from('%PDF-1.7\n');
    const corruptWithMarkers = Buffer.from('%PDF-1.7\nCORRUPT_BINARY_DATA_NO_XREF\n%%EOF');

    expect(() => assertValidPdfBuffer(new Uint8Array())).toThrow();
    expect(() => assertValidPdfBuffer(headerOnly)).toThrow();
    expect(() => assertValidPdfBuffer(truncated)).toThrow();
    expect(() => assertValidPdfBuffer(realPdf, realPdf.byteLength - 1)).toThrow();

    await expect(inspectPdf(truncated)).rejects.toThrow();
    await expect(inspectPdf(corruptWithMarkers)).rejects.toThrow();
    await expect(extractPdfText(corruptWithMarkers)).rejects.toThrow();
    await expect(compressPdf(corruptWithMarkers)).rejects.toThrow();
    await expect(extractOrOcrPdf(corruptWithMarkers)).rejects.toThrow();
  });

  it('rejects malicious and DoS page ranges in splitPdf without hanging', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3']);
    const maliciousRanges = [
      '1-99999999',
      '8-2',
      '0',
      '-5',
      '',
      '   ',
      '1,,2',
      '1-2-3',
      'abc',
      '1-4',
      '0-2',
    ];

    for (const range of maliciousRanges) {
      await expect(splitPdf(pdf, range)).rejects.toThrow();
    }
  });

  it('rejects attempts to delete all pages or reference out-of-bounds pages', async () => {
    const twoPagePdf = await createSamplePdf(['Page 1', 'Page 2']);
    const onePagePdf = await createSamplePdf(['Only Page']);

    await expect(deletePages(onePagePdf, [1])).rejects.toThrow();
    await expect(deletePages(twoPagePdf, [1, 2])).rejects.toThrow();
    await expect(deletePages(twoPagePdf, [2, 1, 2])).rejects.toThrow();

    await expect(extractPages(twoPagePdf, [])).rejects.toThrow();
    await expect(extractPages(twoPagePdf, [0])).rejects.toThrow();
    await expect(extractPages(twoPagePdf, [3])).rejects.toThrow();
    await expect(rotatePages(twoPagePdf, [3], 90)).rejects.toThrow();
    await expect(reorderAndRotatePages(twoPagePdf, [])).rejects.toThrow();
    await expect(reorderAndRotatePages(twoPagePdf, [{ page: 5 }])).rejects.toThrow();
    await expect(signPdf(twoPagePdf, { signerName: 'Mallory', pageNumber: 9 })).rejects.toThrow();
    await expect(
      redactPdf(twoPagePdf, {
        pageNumber: 9,
        rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
      }),
    ).rejects.toThrow();
    await expect(
      redactPdf(twoPagePdf, {
        pageNumber: 1,
        rect: { x: 0.1, y: 0.1, width: 0, height: 0.1 },
      }),
    ).rejects.toThrow();
    await expect(
      burnAnnotations(twoPagePdf, [
        {
          id: 'bad-ann',
          documentId: 'doc-1',
          pageNumber: 4,
          type: 'highlight',
          color: '#fef08a',
          rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
          createdAt: '2026-12-13T19:30:00.000Z',
          updatedAt: '2026-12-13T19:30:00.000Z',
        },
      ]),
    ).rejects.toThrow();
  });

  it('rejects invalid merge inputs', async () => {
    const validPdf = await createSamplePdf(['Valid']);
    const fakePdf = Buffer.from('<html>%PDF-1.7\n%%EOF</html>');

    await expect(mergePdfs([])).rejects.toThrow();
    await expect(mergePdfs([validPdf])).rejects.toThrow();
    await expect(mergePdfs([validPdf, fakePdf])).rejects.toThrow();
  });

  it('rejects fake or mismatched image payloads in imagesToPdf and runOcrOnImage', async () => {
    const htmlPayload = Buffer.from('<html>not an image</html>');
    const fakePngPrefixOnly = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff,
    ]);
    const fakeJpegPrefixOnly = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02]);

    await expect(imagesToPdf([])).rejects.toThrow();
    await expect(
      imagesToPdf([{ bytes: new Uint8Array(), mimeType: 'image/png' }]),
    ).rejects.toThrow();
    await expect(imagesToPdf([{ bytes: htmlPayload, mimeType: 'image/png' }])).rejects.toThrow();
    await expect(imagesToPdf([{ bytes: htmlPayload, mimeType: 'image/jpeg' }])).rejects.toThrow();
    // Valid PNG magic header mislabeled as JPEG
    await expect(
      imagesToPdf([{ bytes: fakePngPrefixOnly, mimeType: 'image/jpeg' }]),
    ).rejects.toThrow();
    // Valid JPEG magic header mislabeled as PNG
    await expect(
      imagesToPdf([{ bytes: fakeJpegPrefixOnly, mimeType: 'image/png' }]),
    ).rejects.toThrow();
    // Corrupt PNG/JPEG body after valid magic prefix
    await expect(
      imagesToPdf([{ bytes: fakePngPrefixOnly, mimeType: 'image/png' }]),
    ).rejects.toThrow();
    await expect(
      imagesToPdf([{ bytes: fakeJpegPrefixOnly, mimeType: 'image/jpeg' }]),
    ).rejects.toThrow();

    await expect(runOcrOnImage(new Uint8Array())).rejects.toThrow();
    await expect(runOcrOnImage(htmlPayload)).rejects.toThrow();
  });
});
