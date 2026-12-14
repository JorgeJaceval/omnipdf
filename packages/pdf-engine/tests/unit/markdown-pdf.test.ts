import { PDFDocument, PageSizes } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  assertValidPdfBuffer,
  createPdfFromMarkdown,
  extractPdfText,
  inspectPdf,
} from '../../src/index.js';

describe('@omnipdf/pdf-engine Markdown -> PDF mobile generator', () => {
  it('generates a valid mobile-sized PDF (420x680) with metadata, formatting, Spanish accents, and emojis', async () => {
    const markdown = [
      '# Guía rápida de lectura móvil',
      '',
      'Este resumen tiene **negritas**, *cursivas*, `código en línea` y un [enlace](https://omnipdf.local/guia).',
      '',
      '## Puntos clave en español',
      '',
      '- Configuración cómoda con acentos: áéíóú ñ ¿Qué tal? ¡Excelente!',
      '1. Lectura en pantalla vertical con emojis 📚✨ sin errores.',
      '',
      '> Cita destacada: Leer desde el celular sin hacer zoom horizontal es más descansado.',
      '',
      '---',
      '',
      '```ts',
      'const modoComodo = true;',
      '```',
    ].join('\n');

    const bytes = await createPdfFromMarkdown(markdown, {
      title: 'Guía de Estudio Móvil',
      author: 'ChatGPT + OmniPDF',
      subtitle: 'Resumen generado automáticamente',
    });

    assertValidPdfBuffer(bytes);

    const pdfDoc = await PDFDocument.load(bytes);
    const firstPage = pdfDoc.getPage(0);
    const { width, height } = firstPage.getSize();
    expect(width).toBe(420);
    expect(height).toBe(680);
    expect(pdfDoc.getTitle()).toBe('Guía de Estudio Móvil');
    expect(pdfDoc.getAuthor()).toBe('ChatGPT + OmniPDF');

    const extracted = await extractPdfText(bytes);
    expect(extracted.fullText).toContain('Guía rápida de lectura móvil');
    expect(extracted.fullText).toContain('Puntos clave en español');
    expect(extracted.fullText).toContain('OmniPDF');
  });

  it('supports A4 desktop layout when mobileFriendly is false and paginates long content', async () => {
    const longMarkdown = Array.from(
      { length: 45 },
      (_, idx) =>
        `## Sección ${idx + 1}\n\nPárrafo número ${idx + 1} con contenido extenso pensado para comprobar la paginación automática del generador Markdown a PDF.`,
    ).join('\n\n');

    const bytes = await createPdfFromMarkdown(longMarkdown, {
      title: 'Documento Extenso A4',
      mobileFriendly: false,
    });

    const info = await inspectPdf(bytes);
    expect(info.pageCount).toBeGreaterThan(1);

    const pdfDoc = await PDFDocument.load(bytes);
    const { width, height } = pdfDoc.getPage(0).getSize();
    expect(Math.round(width)).toBe(Math.round(PageSizes.A4[0]));
    expect(Math.round(height)).toBe(Math.round(PageSizes.A4[1]));

    const extracted = await extractPdfText(bytes);
    expect(extracted.fullText).toContain('Sección 1');
    expect(extracted.fullText).toContain('Sección 45');
  });

  it('rejects empty or whitespace-only markdown content', async () => {
    await expect(createPdfFromMarkdown('')).rejects.toThrow(/cannot be empty/i);
    await expect(createPdfFromMarkdown('   \n\t  ')).rejects.toThrow(/cannot be empty/i);
  });
});
