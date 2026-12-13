import { degrees, PDFDocument, PageSizes, rgb, StandardFonts } from 'pdf-lib';
import {
  AnnotationSchema,
  CompressPdfSchema,
  MAX_PAGES_LIMIT,
  MAX_PDF_BYTES,
  OMNIPDF_APP_NAME,
  PageNumbersSchema,
  PageStudioOperationSchema,
  parsePageRange,
  RedactPdfSchema,
  SignPdfSchema,
  validatePageOrder,
  WatermarkSchema,
  type Annotation,
  type CompressPdfInput,
  type PageNumbersInput,
  type RedactPdfInput,
  type SignPdfInput,
  type WatermarkInput,
} from '@omnipdf/shared';
import {
  assertValidPdfBuffer,
  hasJpegMagicHeader,
  hasPngMagicHeader,
  loadValidatedPdfDocument,
  parseHexColor,
  toWinAnsiSafeText,
} from './validation.js';

export interface SamplePdfMetadata {
  title?: string;
  author?: string;
}

export interface ReorderRotateSpecItem {
  page: number;
  rotation?: 0 | 90 | 180 | 270;
}

export interface CompressPdfResult {
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
}

export interface ImageToPdfInput {
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
}

function copyMetadata(source: PDFDocument, target: PDFDocument): void {
  const title = source.getTitle();
  if (title) {
    target.setTitle(title);
  }
  const author = source.getAuthor();
  if (author) {
    target.setAuthor(author);
  }
  target.setProducer(OMNIPDF_APP_NAME);
  target.setCreator(OMNIPDF_APP_NAME);
}

export async function createSamplePdf(
  pages: string[],
  metadata?: SamplePdfMetadata,
): Promise<Uint8Array> {
  if (!Array.isArray(pages) || pages.length < 1) {
    throw new Error('createSamplePdf requires at least one page');
  }
  if (pages.length > MAX_PAGES_LIMIT) {
    throw new Error(`Page count (${pages.length}) exceeds maximum limit (${MAX_PAGES_LIMIT})`);
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setProducer(OMNIPDF_APP_NAME);
  pdfDoc.setCreator(OMNIPDF_APP_NAME);
  if (metadata?.title) {
    pdfDoc.setTitle(metadata.title);
  }
  if (metadata?.author) {
    pdfDoc.setAuthor(metadata.author);
  }

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSize = 12;
  const lineHeight = 18;
  const marginX = 50;
  const marginTop = 60;
  const marginBottom = 40;

  for (const pageContent of pages) {
    const page = pdfDoc.addPage(PageSizes.A4);
    const { height } = page.getSize();
    const lines = pageContent.split(/\r?\n/);
    let y = height - marginTop;

    for (const rawLine of lines) {
      if (y < marginBottom) {
        break;
      }
      if (rawLine.length > 0) {
        const safeLine = toWinAnsiSafeText(rawLine, font);
        page.drawText(safeLine, {
          x: marginX,
          y,
          size: fontSize,
          font,
          color: rgb(0.1, 0.1, 0.1),
        });
      }
      y -= lineHeight;
    }
  }

  return pdfDoc.save();
}

export async function mergePdfs(buffers: Uint8Array[]): Promise<Uint8Array> {
  if (!Array.isArray(buffers) || buffers.length < 2) {
    throw new Error('mergePdfs requires at least 2 valid PDF buffers');
  }

  for (const buf of buffers) {
    assertValidPdfBuffer(buf);
  }

  const merged = await PDFDocument.create();
  merged.setProducer(OMNIPDF_APP_NAME);
  merged.setCreator(OMNIPDF_APP_NAME);

  let totalPages = 0;

  for (const buf of buffers) {
    const src = await loadValidatedPdfDocument(buf);
    const count = src.getPageCount();
    totalPages += count;
    if (totalPages > MAX_PAGES_LIMIT) {
      throw new Error(`Merged PDF page count exceeds maximum limit (${MAX_PAGES_LIMIT})`);
    }
    const copiedPages = await merged.copyPages(src, src.getPageIndices());
    for (const page of copiedPages) {
      merged.addPage(page);
    }
  }

  return merged.save();
}

export async function extractPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const src = await loadValidatedPdfDocument(bytes);
  const totalPages = src.getPageCount();
  const validated = validatePageOrder(pages, totalPages);

  const out = await PDFDocument.create();
  copyMetadata(src, out);

  for (const pageNum of validated) {
    const [copied] = await out.copyPages(src, [pageNum - 1]);
    if (copied) {
      out.addPage(copied);
    }
  }

  return out.save();
}

export async function splitPdf(bytes: Uint8Array, rangeExpr: string): Promise<Uint8Array> {
  const src = await loadValidatedPdfDocument(bytes);
  const totalPages = src.getPageCount();
  const selectedPages = parsePageRange(rangeExpr, totalPages);

  const out = await PDFDocument.create();
  copyMetadata(src, out);

  for (const pageNum of selectedPages) {
    const [copied] = await out.copyPages(src, [pageNum - 1]);
    if (copied) {
      out.addPage(copied);
    }
  }

  return out.save();
}

export async function reorderAndRotatePages(
  bytes: Uint8Array,
  spec: ReorderRotateSpecItem[],
): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);

  if (!Array.isArray(spec) || spec.length < 1) {
    throw new Error('reorderAndRotatePages requires at least one page specification');
  }
  if (spec.length > MAX_PAGES_LIMIT) {
    throw new Error(`Specification exceeds maximum limit (${MAX_PAGES_LIMIT} pages)`);
  }

  const parsedSpec = spec.map((item) => PageStudioOperationSchema.parse(item));

  const src = await loadValidatedPdfDocument(bytes);
  const totalPages = src.getPageCount();
  validatePageOrder(
    parsedSpec.map((item) => item.page),
    totalPages,
  );

  const out = await PDFDocument.create();
  copyMetadata(src, out);

  for (const item of parsedSpec) {
    const [copied] = await out.copyPages(src, [item.page - 1]);
    if (!copied) {
      continue;
    }
    if (item.rotation !== undefined && item.rotation !== 0) {
      const currentAngle = copied.getRotation().angle;
      const nextAngle = (((currentAngle + item.rotation) % 360) + 360) % 360;
      copied.setRotation(degrees(nextAngle));
    }
    out.addPage(copied);
  }

  return out.save();
}

export async function rotatePages(
  bytes: Uint8Array,
  pages: number[],
  angle: 90 | 180 | 270,
): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);

  if (angle !== 90 && angle !== 180 && angle !== 270) {
    throw new Error(`Invalid rotation angle: ${String(angle)}. Expected 90, 180, or 270`);
  }

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const totalPages = pdfDoc.getPageCount();
  const validated = validatePageOrder(pages, totalPages);
  const uniquePages = new Set(validated);

  for (const pageNum of uniquePages) {
    const page = pdfDoc.getPage(pageNum - 1);
    const currentAngle = page.getRotation().angle;
    const nextAngle = (((currentAngle + angle) % 360) + 360) % 360;
    page.setRotation(degrees(nextAngle));
  }

  return pdfDoc.save();
}

export async function deletePages(bytes: Uint8Array, pagesToDelete: number[]): Promise<Uint8Array> {
  const src = await loadValidatedPdfDocument(bytes);
  const totalPages = src.getPageCount();
  const validated = validatePageOrder(pagesToDelete, totalPages);
  const toDelete = new Set(validated);

  const remaining: number[] = [];
  for (let p = 1; p <= totalPages; p += 1) {
    if (!toDelete.has(p)) {
      remaining.push(p);
    }
  }

  if (remaining.length === 0) {
    throw new Error('Cannot delete all pages from a PDF document');
  }

  const out = await PDFDocument.create();
  copyMetadata(src, out);

  for (const pageNum of remaining) {
    const [copied] = await out.copyPages(src, [pageNum - 1]);
    if (copied) {
      out.addPage(copied);
    }
  }

  return out.save();
}

export async function addWatermark(bytes: Uint8Array, opts: WatermarkInput): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);
  const parsed = WatermarkSchema.parse(opts);

  const opacity = parsed.opacity ?? 0.25;
  const fontSize = parsed.fontSize ?? 48;
  const angle = parsed.angle ?? 45;
  const color = parseHexColor(parsed.color ?? '#94a3b8');

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const safeText = toWinAnsiSafeText(parsed.text, font);
  const textWidth = font.widthOfTextAtSize(safeText, fontSize);
  const textHeight = fontSize * 0.7;
  const radians = (angle * Math.PI) / 180;

  for (const page of pdfDoc.getPages()) {
    const { width, height } = page.getSize();
    const x =
      width / 2 - (textWidth / 2) * Math.cos(radians) + (textHeight / 2) * Math.sin(radians);
    const y =
      height / 2 - (textWidth / 2) * Math.sin(radians) - (textHeight / 2) * Math.cos(radians);

    page.drawText(safeText, {
      x,
      y,
      size: fontSize,
      font,
      color,
      opacity,
      rotate: degrees(angle),
    });
  }

  return pdfDoc.save();
}

export async function addPageNumbers(
  bytes: Uint8Array,
  opts: PageNumbersInput = {},
): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);
  const parsed = PageNumbersSchema.parse(opts);

  const position = parsed.position ?? 'bottom-center';
  const startFrom = parsed.startFrom ?? 1;
  const fontSize = parsed.fontSize ?? 10;
  const prefix = parsed.prefix ?? '';

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const margin = 24;

  const pages = pdfDoc.getPages();
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    if (!page) {
      continue;
    }
    const { width, height } = page.getSize();
    const label = toWinAnsiSafeText(`${prefix}${startFrom + i}`, font);
    const textWidth = font.widthOfTextAtSize(label, fontSize);

    let x: number;
    let y: number;

    if (position === 'bottom-right') {
      x = Math.max(margin, width - margin - textWidth);
      y = margin;
    } else if (position === 'top-right') {
      x = Math.max(margin, width - margin - textWidth);
      y = Math.max(margin, height - margin - fontSize);
    } else {
      x = Math.max(margin, (width - textWidth) / 2);
      y = margin;
    }

    page.drawText(label, {
      x,
      y,
      size: fontSize,
      font,
      color: rgb(0.25, 0.25, 0.25),
    });
  }

  return pdfDoc.save();
}

export async function signPdf(bytes: Uint8Array, opts: SignPdfInput): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);
  const parsed = SignPdfSchema.parse(opts);

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const totalPages = pdfDoc.getPageCount();
  const pageNumber = parsed.pageNumber ?? totalPages;

  if (pageNumber < 1 || pageNumber > totalPages) {
    throw new Error(`Signature pageNumber ${pageNumber} is out of bounds (1..${totalPages})`);
  }

  const page = pdfDoc.getPage(pageNumber - 1);
  const { width, height } = page.getSize();
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const boxWidth = Math.min(220, Math.max(120, width * 0.36));
  const boxHeight = parsed.reason ? 58 : 44;
  const xNorm = parsed.x ?? 0.6;
  const yNorm = parsed.y ?? 0.85;

  const rawX = xNorm * width;
  const rawY = height - yNorm * height - boxHeight;
  const x = Math.min(Math.max(12, rawX), Math.max(12, width - boxWidth - 12));
  const y = Math.min(Math.max(12, rawY), Math.max(12, height - boxHeight - 12));

  page.drawRectangle({
    x,
    y,
    width: boxWidth,
    height: boxHeight,
    color: rgb(0.95, 0.97, 1),
    borderColor: rgb(0.15, 0.35, 0.65),
    borderWidth: 1.2,
    opacity: 0.92,
  });

  const signerLine = toWinAnsiSafeText(`Signed by: ${parsed.signerName}`, boldFont);
  page.drawText(signerLine, {
    x: x + 8,
    y: y + boxHeight - 16,
    size: 9.5,
    font: boldFont,
    color: rgb(0.1, 0.22, 0.42),
  });

  if (parsed.reason) {
    const reasonLine = toWinAnsiSafeText(`Reason: ${parsed.reason}`, regularFont);
    page.drawText(reasonLine, {
      x: x + 8,
      y: y + boxHeight - 30,
      size: 8.5,
      font: regularFont,
      color: rgb(0.2, 0.2, 0.2),
    });
  }

  const timestampLine = toWinAnsiSafeText(
    `Date: ${new Date().toISOString().slice(0, 19)}Z`,
    regularFont,
  );
  page.drawText(timestampLine, {
    x: x + 8,
    y: y + 9,
    size: 8,
    font: regularFont,
    color: rgb(0.35, 0.35, 0.35),
  });

  return pdfDoc.save();
}

export async function redactPdf(bytes: Uint8Array, opts: RedactPdfInput): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);
  const parsed = RedactPdfSchema.parse(opts);

  if (parsed.rect.width <= 0 || parsed.rect.height <= 0) {
    throw new Error('Redaction rectangle must have positive width and height');
  }

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const totalPages = pdfDoc.getPageCount();

  if (parsed.pageNumber < 1 || parsed.pageNumber > totalPages) {
    throw new Error(
      `Redaction pageNumber ${parsed.pageNumber} is out of bounds (1..${totalPages})`,
    );
  }

  const page = pdfDoc.getPage(parsed.pageNumber - 1);
  const { width, height } = page.getSize();

  const rx = parsed.rect.x * width;
  const rw = parsed.rect.width * width;
  const rh = parsed.rect.height * height;
  const ry = height - (parsed.rect.y + parsed.rect.height) * height;

  page.drawRectangle({
    x: rx,
    y: ry,
    width: rw,
    height: rh,
    color: rgb(0, 0, 0),
    opacity: 1,
  });

  if (parsed.label && parsed.label.length > 0) {
    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const safeLabel = toWinAnsiSafeText(parsed.label, font);
    let fontSize = Math.min(12, Math.max(6, rh * 0.5));
    const measured = font.widthOfTextAtSize(safeLabel, fontSize);
    if (measured > rw - 6 && measured > 0) {
      fontSize = Math.max(5, fontSize * ((rw - 6) / measured));
    }
    const finalWidth = font.widthOfTextAtSize(safeLabel, fontSize);
    page.drawText(safeLabel, {
      x: rx + Math.max(2, (rw - finalWidth) / 2),
      y: ry + Math.max(2, (rh - fontSize * 0.7) / 2),
      size: fontSize,
      font,
      color: rgb(1, 1, 1),
    });
  }

  return pdfDoc.save();
}

export async function burnAnnotations(
  bytes: Uint8Array,
  annotations: Annotation[],
): Promise<Uint8Array> {
  assertValidPdfBuffer(bytes);
  const parsedAnnotations = AnnotationSchema.array().parse(annotations);

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const totalPages = pdfDoc.getPageCount();
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (const ann of parsedAnnotations) {
    if (ann.pageNumber < 1 || ann.pageNumber > totalPages) {
      throw new Error(
        `Annotation pageNumber ${ann.pageNumber} is out of bounds (1..${totalPages})`,
      );
    }

    const page = pdfDoc.getPage(ann.pageNumber - 1);
    const { width, height } = page.getSize();
    const color = parseHexColor(ann.color);

    const toPdfRect = (rect: NonNullable<Annotation['rect']>) => ({
      x: rect.x * width,
      width: rect.width * width,
      height: rect.height * height,
      y: height - (rect.y + rect.height) * height,
    });

    switch (ann.type) {
      case 'highlight': {
        if (ann.rect) {
          const box = toPdfRect(ann.rect);
          page.drawRectangle({
            ...box,
            color,
            opacity: 0.35,
          });
        }
        break;
      }

      case 'area': {
        if (ann.rect) {
          const box = toPdfRect(ann.rect);
          page.drawRectangle({
            ...box,
            color,
            opacity: 0.14,
            borderColor: color,
            borderWidth: 1.5,
          });
        }
        break;
      }

      case 'sticky': {
        const box = ann.rect
          ? toPdfRect(ann.rect)
          : { x: width - 160, y: height - 90, width: 140, height: 60 };
        const effectiveWidth = Math.max(box.width, 80);
        const effectiveHeight = Math.max(box.height, 36);
        page.drawRectangle({
          x: box.x,
          y: box.y,
          width: effectiveWidth,
          height: effectiveHeight,
          color,
          opacity: 0.88,
          borderColor: rgb(0.35, 0.35, 0.35),
          borderWidth: 0.8,
        });
        if (ann.content) {
          const safeText = toWinAnsiSafeText(ann.content.slice(0, 120), regularFont);
          page.drawText(safeText, {
            x: box.x + 6,
            y: box.y + effectiveHeight - 14,
            size: 8.5,
            font: regularFont,
            color: rgb(0.1, 0.1, 0.1),
            maxWidth: Math.max(20, effectiveWidth - 12),
          });
        }
        break;
      }

      case 'text': {
        if (ann.content) {
          const safeText = toWinAnsiSafeText(ann.content, regularFont);
          const x = ann.rect ? ann.rect.x * width : 50;
          const y = ann.rect ? height - ann.rect.y * height - 12 : height - 60;
          page.drawText(safeText, {
            x,
            y: Math.max(12, y),
            size: 11,
            font: regularFont,
            color,
            maxWidth: ann.rect && ann.rect.width > 0 ? ann.rect.width * width : width - 100,
          });
        }
        break;
      }

      case 'freehand': {
        if (ann.points && ann.points.length >= 2) {
          for (let i = 1; i < ann.points.length; i += 1) {
            const prev = ann.points[i - 1];
            const curr = ann.points[i];
            if (!prev || !curr) {
              continue;
            }
            page.drawLine({
              start: { x: prev.x * width, y: height - prev.y * height },
              end: { x: curr.x * width, y: height - curr.y * height },
              thickness: 2,
              color,
              opacity: 0.9,
            });
          }
        }
        break;
      }

      case 'signature': {
        if (ann.points && ann.points.length >= 2) {
          for (let i = 1; i < ann.points.length; i += 1) {
            const prev = ann.points[i - 1];
            const curr = ann.points[i];
            if (!prev || !curr) {
              continue;
            }
            page.drawLine({
              start: { x: prev.x * width, y: height - prev.y * height },
              end: { x: curr.x * width, y: height - curr.y * height },
              thickness: 2,
              color,
              opacity: 0.95,
            });
          }
        }
        if (ann.content) {
          const box = ann.rect
            ? toPdfRect(ann.rect)
            : { x: width - 190, y: 40, width: 160, height: 32 };
          const safeSig = toWinAnsiSafeText(ann.content, boldFont);
          page.drawText(safeSig, {
            x: box.x + 4,
            y: box.y + Math.max(6, box.height / 3),
            size: 11,
            font: boldFont,
            color: rgb(0.1, 0.15, 0.35),
          });
        }
        break;
      }
    }
  }

  return pdfDoc.save();
}

export async function compressPdf(
  bytes: Uint8Array,
  opts: CompressPdfInput = {},
): Promise<CompressPdfResult> {
  assertValidPdfBuffer(bytes);
  const parsed = CompressPdfSchema.parse(opts);
  const useObjectStreams = parsed.useObjectStreams ?? true;

  const pdfDoc = await loadValidatedPdfDocument(bytes);
  const outBytes = await pdfDoc.save({
    useObjectStreams,
    addDefaultPage: false,
    objectsPerTick: 50,
  });

  const originalBytes = bytes.byteLength;
  const compressedBytes = outBytes.byteLength;

  return {
    bytes: outBytes,
    originalBytes,
    compressedBytes,
    savedBytes: originalBytes - compressedBytes,
  };
}

export async function imagesToPdf(images: ImageToPdfInput[]): Promise<Uint8Array> {
  if (!Array.isArray(images) || images.length < 1) {
    throw new Error('imagesToPdf requires at least one image');
  }
  if (images.length > MAX_PAGES_LIMIT) {
    throw new Error(`Image count (${images.length}) exceeds maximum limit (${MAX_PAGES_LIMIT})`);
  }

  let totalBytes = 0;
  for (const img of images) {
    if (!img || !(img.bytes instanceof Uint8Array) || img.bytes.byteLength === 0) {
      throw new Error('Each image must provide a non-empty Uint8Array');
    }
    totalBytes += img.bytes.byteLength;
    if (totalBytes > MAX_PDF_BYTES) {
      throw new Error(`Total image payload exceeds maximum limit (${MAX_PDF_BYTES} bytes)`);
    }
    if (img.mimeType === 'image/png') {
      if (!hasPngMagicHeader(img.bytes)) {
        throw new Error('Invalid PNG image: magic bytes do not match PNG signature');
      }
    } else if (img.mimeType === 'image/jpeg') {
      if (!hasJpegMagicHeader(img.bytes)) {
        throw new Error('Invalid JPEG image: magic bytes do not match JPEG signature');
      }
    } else {
      throw new Error(`Unsupported image MIME type: ${String(img.mimeType)}`);
    }
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setProducer(OMNIPDF_APP_NAME);
  pdfDoc.setCreator(OMNIPDF_APP_NAME);

  for (const img of images) {
    const embedded =
      img.mimeType === 'image/png'
        ? await pdfDoc.embedPng(img.bytes)
        : await pdfDoc.embedJpg(img.bytes);

    const width = Math.max(1, embedded.width);
    const height = Math.max(1, embedded.height);
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  return pdfDoc.save();
}
