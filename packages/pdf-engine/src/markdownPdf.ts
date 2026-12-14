import { PDFDocument, PageSizes, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import { MAX_PAGES_LIMIT, OMNIPDF_APP_NAME } from '@omnipdf/shared';
import { toWinAnsiSafeText } from './validation.js';

export interface MarkdownPdfOptions {
  title?: string;
  author?: string;
  subtitle?: string;
  mobileFriendly?: boolean;
}

type BlockKind = 'h1' | 'h2' | 'h3' | 'paragraph' | 'bullet' | 'quote' | 'code' | 'hr';

interface StyledLine {
  text: string;
  font: PDFFont;
  size: number;
  lineHeight: number;
  indent: number;
  color: ReturnType<typeof rgb>;
  kind: BlockKind;
  spaceBefore: number;
  spaceAfter: number;
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1');
}

function wrapTextToWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const safe = toWinAnsiSafeText(text, font).trim();
  if (safe.length === 0) {
    return [''];
  }

  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushOversizedWord = (word: string): void => {
    let chunk = '';
    for (const ch of word) {
      const candidate = chunk + ch;
      if (chunk.length > 0 && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk.length > 0) {
      current = chunk;
    }
  };

  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current.length > 0) {
      lines.push(current);
      current = '';
    }
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      pushOversizedWord(word);
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

export async function createPdfFromMarkdown(
  markdown: string,
  options: MarkdownPdfOptions = {},
): Promise<Uint8Array> {
  const normalizedInput = markdown.trim();
  if (normalizedInput.length === 0) {
    throw new Error('Markdown content cannot be empty');
  }

  const mobileFriendly = options.mobileFriendly ?? true;
  const pageSize: [number, number] = mobileFriendly
    ? [420, 680]
    : [PageSizes.A4[0], PageSizes.A4[1]];
  const marginX = mobileFriendly ? 28 : 48;
  const marginTop = mobileFriendly ? 34 : 52;
  const marginBottom = mobileFriendly ? 34 : 48;
  const contentWidth = pageSize[0] - marginX * 2;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setProducer(OMNIPDF_APP_NAME);
  pdfDoc.setCreator(`${OMNIPDF_APP_NAME} Markdown Reader`);
  if (options.title?.trim()) {
    pdfDoc.setTitle(options.title.trim());
  }
  if (options.author?.trim()) {
    pdfDoc.setAuthor(options.author.trim());
  }

  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier);

  const bodySize = mobileFriendly ? 12.5 : 11;
  const h1Size = mobileFriendly ? 18.5 : 18;
  const h2Size = mobileFriendly ? 15 : 14.5;
  const h3Size = mobileFriendly ? 13 : 12.5;
  const codeSize = mobileFriendly ? 10.5 : 9.5;

  const blocks: StyledLine[] = [];

  const rawLines = normalizedInput.replace(/\r\n/g, '\n').split('\n');
  const firstHeadingMatch = /^\s*#\s+(.+)$/.exec(rawLines[0] ?? '');
  const titleText = options.title?.trim();

  if (
    titleText &&
    (!firstHeadingMatch || firstHeadingMatch[1]?.trim().toLowerCase() !== titleText.toLowerCase())
  ) {
    const wrappedTitle = wrapTextToWidth(titleText, boldFont, h1Size, contentWidth);
    wrappedTitle.forEach((line, idx) => {
      blocks.push({
        text: line,
        font: boldFont,
        size: h1Size,
        lineHeight: h1Size * 1.32,
        indent: 0,
        color: rgb(0.08, 0.09, 0.14),
        kind: 'h1',
        spaceBefore: idx === 0 ? 0 : 0,
        spaceAfter: idx === wrappedTitle.length - 1 ? 6 : 0,
      });
    });
    if (options.subtitle?.trim()) {
      const subLines = wrapTextToWidth(options.subtitle.trim(), italicFont, 10, contentWidth);
      subLines.forEach((line, idx) => {
        blocks.push({
          text: line,
          font: italicFont,
          size: 10,
          lineHeight: 14,
          indent: 0,
          color: rgb(0.38, 0.42, 0.5),
          kind: 'paragraph',
          spaceBefore: 0,
          spaceAfter: idx === subLines.length - 1 ? 10 : 0,
        });
      });
    }
    blocks.push({
      text: '',
      font: regularFont,
      size: 6,
      lineHeight: 8,
      indent: 0,
      color: rgb(0.75, 0.78, 0.85),
      kind: 'hr',
      spaceBefore: 2,
      spaceAfter: 8,
    });
  }

  let inCodeBlock = false;
  let paragraphBuffer: string[] = [];

  const flushParagraph = (): void => {
    if (paragraphBuffer.length === 0) {
      return;
    }
    const text = stripInlineMarkdown(paragraphBuffer.join(' '));
    paragraphBuffer = [];
    const wrapped = wrapTextToWidth(text, regularFont, bodySize, contentWidth);
    wrapped.forEach((line, idx) => {
      blocks.push({
        text: line,
        font: regularFont,
        size: bodySize,
        lineHeight: bodySize * 1.48,
        indent: 0,
        color: rgb(0.12, 0.14, 0.18),
        kind: 'paragraph',
        spaceBefore: 0,
        spaceAfter: idx === wrapped.length - 1 ? 7 : 0,
      });
    });
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      flushParagraph();
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (inCodeBlock) {
      const codeIndent = 10;
      const wrapped = wrapTextToWidth(
        rawLine.replace(/\t/g, '  '),
        monoFont,
        codeSize,
        contentWidth - codeIndent * 2,
      );
      for (const line of wrapped) {
        blocks.push({
          text: line,
          font: monoFont,
          size: codeSize,
          lineHeight: codeSize * 1.42,
          indent: codeIndent,
          color: rgb(0.15, 0.2, 0.3),
          kind: 'code',
          spaceBefore: 0,
          spaceAfter: 2,
        });
      }
      continue;
    }

    if (trimmed.length === 0) {
      flushParagraph();
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      blocks.push({
        text: '',
        font: regularFont,
        size: 6,
        lineHeight: 8,
        indent: 0,
        color: rgb(0.75, 0.78, 0.85),
        kind: 'hr',
        spaceBefore: 4,
        spaceAfter: 8,
      });
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      flushParagraph();
      const level = headingMatch[1].length;
      const size = level === 1 ? h1Size : level === 2 ? h2Size : h3Size;
      const kind: BlockKind = level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
      const cleanHeading = stripInlineMarkdown(headingMatch[2]);
      const wrapped = wrapTextToWidth(cleanHeading, boldFont, size, contentWidth);
      wrapped.forEach((line, idx) => {
        blocks.push({
          text: line,
          font: boldFont,
          size,
          lineHeight: size * 1.35,
          indent: 0,
          color: rgb(0.08, 0.1, 0.18),
          kind,
          spaceBefore: idx === 0 ? 8 : 0,
          spaceAfter: idx === wrapped.length - 1 ? 5 : 0,
        });
      });
      continue;
    }

    const quoteMatch = /^>\s*(.*)$/.exec(trimmed);
    if (quoteMatch) {
      flushParagraph();
      const quoteIndent = 14;
      const cleanQuote = stripInlineMarkdown(quoteMatch[1] ?? '');
      const wrapped = wrapTextToWidth(
        cleanQuote,
        italicFont,
        bodySize - 0.5,
        contentWidth - quoteIndent,
      );
      wrapped.forEach((line, idx) => {
        blocks.push({
          text: line,
          font: italicFont,
          size: bodySize - 0.5,
          lineHeight: (bodySize - 0.5) * 1.45,
          indent: quoteIndent,
          color: rgb(0.28, 0.32, 0.4),
          kind: 'quote',
          spaceBefore: idx === 0 ? 2 : 0,
          spaceAfter: idx === wrapped.length - 1 ? 6 : 0,
        });
      });
      continue;
    }

    const listMatch = /^(?:([-*+])|(\d+)\.)\s+(.+)$/.exec(trimmed);
    if (listMatch && listMatch[3]) {
      flushParagraph();
      const prefix = listMatch[2] ? `${listMatch[2]}.` : '-';
      const listIndent = 14;
      const cleanItem = stripInlineMarkdown(listMatch[3]);
      const wrapped = wrapTextToWidth(
        `${prefix} ${cleanItem}`,
        regularFont,
        bodySize,
        contentWidth - listIndent,
      );
      wrapped.forEach((line, idx) => {
        blocks.push({
          text: line,
          font: regularFont,
          size: bodySize,
          lineHeight: bodySize * 1.46,
          indent: idx === 0 ? 6 : listIndent,
          color: rgb(0.12, 0.14, 0.18),
          kind: 'bullet',
          spaceBefore: 0,
          spaceAfter: idx === wrapped.length - 1 ? 4 : 0,
        });
      });
      continue;
    }

    paragraphBuffer.push(trimmed);
  }
  flushParagraph();

  if (blocks.length === 0) {
    blocks.push({
      text: toWinAnsiSafeText(normalizedInput, regularFont),
      font: regularFont,
      size: bodySize,
      lineHeight: bodySize * 1.48,
      indent: 0,
      color: rgb(0.12, 0.14, 0.18),
      kind: 'paragraph',
      spaceBefore: 0,
      spaceAfter: 0,
    });
  }

  const pages: PDFPage[] = [];
  const createPage = (): { page: PDFPage; y: number } => {
    if (pages.length >= MAX_PAGES_LIMIT) {
      throw new Error(`Generated PDF exceeds maximum page limit (${MAX_PAGES_LIMIT})`);
    }
    const page = pdfDoc.addPage(pageSize);
    pages.push(page);
    return { page, y: pageSize[1] - marginTop };
  };

  let { page, y } = createPage();

  for (const item of blocks) {
    const requiredHeight = item.spaceBefore + item.lineHeight;
    if (y - requiredHeight < marginBottom) {
      ({ page, y } = createPage());
    } else {
      y -= item.spaceBefore;
    }

    if (item.kind === 'hr') {
      const lineY = y - item.lineHeight / 2;
      page.drawLine({
        start: { x: marginX, y: lineY },
        end: { x: pageSize[0] - marginX, y: lineY },
        thickness: 0.75,
        color: item.color,
      });
    } else {
      if (item.kind === 'quote') {
        page.drawLine({
          start: { x: marginX + 4, y: y - item.lineHeight + 3 },
          end: { x: marginX + 4, y: y + 1 },
          thickness: 2,
          color: rgb(0.39, 0.4, 0.95),
        });
      }
      if (item.kind === 'code') {
        page.drawRectangle({
          x: marginX + 2,
          y: y - item.lineHeight + 3,
          width: contentWidth - 4,
          height: item.lineHeight,
          color: rgb(0.95, 0.96, 0.98),
        });
      }
      if (item.text.length > 0) {
        page.drawText(item.text, {
          x: marginX + item.indent,
          y: y - item.size,
          size: item.size,
          font: item.font,
          color: item.color,
        });
      }
    }

    y -= item.lineHeight + item.spaceAfter;
  }

  // Stamp subtle footer page numbers
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    const footerText = `${OMNIPDF_APP_NAME}  |  ${idx + 1} / ${totalPages}`;
    const footerWidth = regularFont.widthOfTextAtSize(footerText, 8.5);
    p.drawText(footerText, {
      x: (pageSize[0] - footerWidth) / 2,
      y: 14,
      size: 8.5,
      font: regularFont,
      color: rgb(0.5, 0.54, 0.62),
    });
  });

  return pdfDoc.save();
}
