import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Document } from '@omnipdf/shared';
import {
  createPdfJsMock,
  jsonResponse,
  sampleAnnotation,
  sampleCollection,
  sampleDoc1,
  sampleNote,
  sampleShareActive,
  sampleTag,
  sampleVersions,
  sampleWorkspace,
} from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { App } from '../../src/App';
import { PublicShareView } from '../../src/components/PublicShareView';
import { ReaderTab } from '../../src/components/ReaderTab';
import { extractDocumentContext, lookupTerm } from '../../src/lib/glossary';
import {
  DEFAULT_READER_PREFERENCES,
  READER_PREFS_STORAGE_KEY,
  reconstructReflowBlocks,
  sanitizeReadableText,
  sanitizeReaderPreferences,
} from '../../src/lib/reader';

const sampleTechDoc: Document = {
  ...sampleDoc1,
  id: 'doc-tech',
  title: 'Guía GPU y Verificación',
  pageCount: 3,
  currentPage: 1,
  extractedText:
    'Una tarjeta gráfica (GPU) y su memoria VRAMShare ayudan a PyTorch a entrenar más rápido.\nAdemás, Lean verifica teoremas y FTS5 busca palabras en SQLite.',
};

function ReaderTestHarness({
  initialMode = 'reflow',
  onCreateAnnotation = vi.fn().mockResolvedValue(undefined),
}: {
  initialMode?: 'pdf' | 'reflow';
  onCreateAnnotation?: ReturnType<typeof vi.fn>;
}) {
  const [doc, setDoc] = useState<Document>(sampleTechDoc);
  const [page, setPage] = useState(1);

  return (
    <ReaderTab
      document={doc}
      fileUrl="/api/documents/doc-tech/file"
      currentPage={page}
      onChangePage={(p) => {
        setPage(p);
        setDoc((prev) => ({ ...prev, currentPage: p }));
      }}
      annotations={[]}
      initialReadingMode={initialMode}
      onUpdateDocument={async (patch) => {
        setDoc((prev) => ({
          ...prev,
          ...(patch.readerTheme ? { readerTheme: patch.readerTheme } : {}),
          ...(patch.protectImages !== undefined ? { protectImages: patch.protectImages } : {}),
          ...(patch.zoom !== undefined ? { zoom: patch.zoom } : {}),
          ...(patch.currentPage !== undefined ? { currentPage: patch.currentPage } : {}),
        }));
      }}
      onCreateAnnotation={onCreateAnnotation}
      onUpdateAnnotation={vi.fn().mockResolvedValue(undefined)}
      onDeleteAnnotation={vi.fn().mockResolvedValue(undefined)}
      onBurnAnnotations={vi.fn().mockResolvedValue(undefined)}
      onNotify={vi.fn()}
    />
  );
}

describe('MinimalistReader — ergonomía tipográfica, glosario de contexto y pruebas adversarias', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.history.pushState({}, '', '/');
    window.localStorage?.clear();
    fetchMock.mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

      if (url === '/api/documents/doc-tech/text') {
        return jsonResponse({
          pages: [
            {
              pageNumber: 1,
              text: [
                'El procesador gráfico (GPU) y la memoria rápida VRAMShare',
                'permiten entrenar redes neuronales con PyTorch.',
                '',
                'También usa árbol BSP y SIMD, sigla en inglés de una instrucción múltiples datos.',
              ].join('\n'),
            },
            {
              pageNumber: 2,
              text: 'En la página dos AWS ejecuta evaluaciones con CloudWatch y FTS5.',
            },
            {
              pageNumber: 3,
              text: 'Página tres de conclusiones sin tecnicismos complejos.',
            },
          ],
          fullText: 'GPU VRAMShare PyTorch BSP AWS CloudWatch FTS5',
          wordCount: 54,
          estimatedReadingMinutes: 1,
        });
      }
      if (url === '/api/public/shares/tok_share_text') {
        return jsonResponse({
          share: { ...sampleShareActive, token: 'tok_share_text' },
          document: sampleTechDoc,
          annotations: [sampleAnnotation],
        });
      }
      if (url === '/api/public/shares/tok_share_text/text') {
        return jsonResponse({
          pages: [
            {
              pageNumber: 1,
              text: 'Lectura pública cómoda sobre GPU y arquitectura SQLite WAL.',
            },
          ],
          fullText: 'Lectura pública cómoda sobre GPU y arquitectura SQLite WAL.',
          wordCount: 10,
          estimatedReadingMinutes: 1,
        });
      }
      if (url.startsWith('/api/workspaces')) {
        return jsonResponse({ workspaces: [sampleWorkspace] });
      }
      if (url.startsWith('/api/tags')) {
        return jsonResponse({ tags: [sampleTag] });
      }
      if (url.startsWith('/api/collections')) {
        return jsonResponse({ collections: [sampleCollection] });
      }
      if (url.startsWith('/api/documents') && !url.includes('/api/documents/')) {
        return jsonResponse({ documents: [sampleTechDoc], total: 1 });
      }
      if (url === '/api/documents/doc-tech') {
        return jsonResponse({
          document: sampleTechDoc,
          versions: sampleVersions,
          annotationsCount: 0,
          notesCount: 0,
        });
      }
      if (/^\/api\/documents\/[^/]+$/.test(url)) {
        return jsonResponse({ error: 'Not found' }, 404);
      }
      if (url.includes('/annotations')) return jsonResponse({ annotations: [] });
      if (url.startsWith('/api/notes')) return jsonResponse({ notes: [sampleNote] });
      if (url.includes('/backlinks')) return jsonResponse({ notes: [] });
      if (url.includes('/shares')) return jsonResponse({ shares: [] });
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    window.localStorage?.clear();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('reconstructReflowBlocks une líneas partidas, palabras con guion y respeta títulos y listas', () => {
    const raw = [
      '# Título del capítulo',
      'Primera línea de computa-',
      'ción paralela en tarjetas',
      'modernas.',
      '',
      '- Primer punto clave',
      '2. Segundo punto',
    ].join('\n');

    const blocks = reconstructReflowBlocks(raw);
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Título del capítulo' },
      { kind: 'paragraph', text: 'Primera línea de computación paralela en tarjetas modernas.' },
      { kind: 'list-item', text: 'Primer punto clave' },
      { kind: 'list-item', text: 'Segundo punto' },
    ]);
  });

  it('popover Aa cambia tipografía, interlineado, medida, guía y persiste tras remontar', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ReaderTestHarness />);

    const article = await screen.findByTestId('reflow-article');
    expect(article).toHaveAttribute('data-font-family', 'serif');
    expect(article).toHaveAttribute('data-measure', 'optimal');
    expect(article).toHaveAttribute('data-line-height', '1.65');
    expect(screen.getByTestId('reader-eta')).toHaveTextContent(/min/);

    await user.click(screen.getByTestId('reader-typography-toggle'));
    expect(screen.getByTestId('reader-typography-popover')).toBeInTheDocument();

    await user.click(screen.getByTestId('font-family-sans'));
    await user.click(screen.getByTestId('line-height-1.9'));
    await user.click(screen.getByTestId('measure-narrow'));
    await user.click(screen.getByTestId('reading-guide-toggle'));

    expect(article).toHaveAttribute('data-font-family', 'sans');
    expect(article).toHaveAttribute('data-line-height', '1.9');
    expect(article).toHaveAttribute('data-measure', 'narrow');
    expect(article).toHaveAttribute('data-reading-guide', 'true');

    unmount();
    render(<ReaderTestHarness />);
    const remounted = await screen.findByTestId('reflow-article');
    expect(remounted).toHaveAttribute('data-font-family', 'sans');
    expect(remounted).toHaveAttribute('data-line-height', '1.9');
    expect(remounted).toHaveAttribute('data-measure', 'narrow');

    await user.click(screen.getByTestId('reader-typography-toggle'));
    await user.click(screen.getByTestId('reader-prefs-reset'));
    expect(remounted).toHaveAttribute('data-font-family', 'serif');
    expect(remounted).toHaveAttribute('data-measure', 'optimal');
  });

  it('panel Contexto explica siglas técnicas, detecta definiciones del PDF, salta de página y resalta términos', async () => {
    const user = userEvent.setup();
    render(<ReaderTestHarness />);

    await screen.findByText(/El procesador gráfico \(GPU\)/);
    await user.click(screen.getByTestId('reader-context-toggle'));

    const panel = await screen.findByTestId('reader-context-panel');
    expect(panel).toBeInTheDocument();
    expect(screen.getByTestId('glossary-card-doc-gpu')).toBeInTheDocument();
    expect(screen.getByTestId('glossary-card-bsp')).toBeInTheDocument();
    expect(screen.getByTestId('glossary-card-doc-simd')).toBeInTheDocument();

    // Search for AWS (appears on page 2) and jump directly
    await user.type(screen.getByTestId('context-term-search'), 'AWS');
    const lookupResult = await screen.findByTestId('context-lookup-result');
    expect(lookupResult).toHaveTextContent('Amazon');
    expect(screen.getByTestId('context-wikipedia-link')).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/es\.wikipedia\.org\/wiki\//),
    );
    expect(screen.getByTestId('context-rae-link')).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/dle\.rae\.es\//),
    );

    await user.click(screen.getByRole('button', { name: /Pág\. 2:/ }));
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 2 / 3');

    // Enable glossary highlights in reflow text
    await user.click(screen.getByTestId('reader-typography-toggle'));
    await user.click(screen.getByTestId('glossary-highlights-toggle'));
    const chips = await screen.findAllByTestId('glossary-term-chip');
    expect(chips.length).toBeGreaterThanOrEqual(1);
    await user.click(chips[0]!);
    expect(await screen.findByTestId('reader-context-panel')).toBeInTheDocument();
  });

  it('atajos de teclado navegan y abren Zen, ignorando pulsaciones dentro de inputs', async () => {
    const user = userEvent.setup();
    render(<ReaderTestHarness />);

    await screen.findByTestId('reflow-article');

    // Typing inside page jump input MUST NOT trigger Zen or skip pages on 'f' / 'j'
    await user.click(screen.getByTestId('reader-typography-toggle'));
    const pageInput = screen.getByLabelText('Ir a página');
    await user.click(pageInput);
    fireEvent.keyDown(pageInput, { key: 'f' });
    expect(screen.queryByTestId('zen-reader-overlay')).not.toBeInTheDocument();
    pageInput.blur();
    await user.click(screen.getByRole('button', { name: 'Cerrar ajustes de lectura' }));

    // ArrowRight & j navigate forward; ArrowLeft & k navigate back
    fireEvent.keyDown(window, { key: 'PageDown' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 3');
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 2 / 3');

    fireEvent.keyDown(window, { key: 'k' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 3');

    // 'f' enters Zen, 'h' toggles controls, Escape exits Zen
    fireEvent.keyDown(window, { key: 'f' });
    expect(await screen.findByTestId('zen-reader-overlay')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'h' });
    expect(screen.getByTestId('zen-show-controls-btn')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('zen-reader-overlay')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('reader-typography-toggle'));
    await user.click(screen.getByTestId('keyboard-shortcuts-toggle'));
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.queryByTestId('zen-reader-overlay')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'j' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 3');
    expect(JSON.parse(window.localStorage.getItem(READER_PREFS_STORAGE_KEY) ?? '{}')).toMatchObject(
      {
        keyboardShortcuts: false,
      },
    );
  });

  it('PageUp/PageDown conservan el desplazamiento y +/- se desactivan con los atajos', async () => {
    render(<ReaderTestHarness initialMode="pdf" />);
    expect(await screen.findByTestId('reader-page-indicator')).toHaveTextContent('1 / 3');
    fireEvent.keyDown(window, { key: 'PageDown' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('1 / 3');
    fireEvent.keyDown(window, { key: 'PageUp' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('1 / 3');
    fireEvent.keyDown(window, { key: '+' });
    fireEvent.keyDown(window, { key: '-' });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('1 / 3');

    const user = userEvent.setup();
    await user.click(screen.getByTestId('reader-typography-toggle'));
    await user.click(screen.getByTestId('keyboard-shortcuts-toggle'));
    await user.click(screen.getByTestId('reader-mode-reflow'));
    expect(await screen.findByTestId('reflow-font-size')).toHaveTextContent('18px');
    fireEvent.keyDown(window, { key: '+' });
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('18px');
    fireEvent.keyDown(window, { key: '-' });
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('18px');
    expect(JSON.parse(window.localStorage.getItem(READER_PREFS_STORAGE_KEY) ?? '{}')).toMatchObject(
      {
        keyboardShortcuts: false,
      },
    );
  });

  it('el toque con una herramienta seleccionada no escribe anotaciones en modo inmersivo', async () => {
    const onCreateAnnotation = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<ReaderTestHarness initialMode="pdf" onCreateAnnotation={onCreateAnnotation} />);
    await user.click(screen.getByRole('button', { name: 'Nota adhesiva' }));
    await waitFor(() => {
      expect(screen.queryByTestId('pdf-loading')).not.toBeInTheDocument();
    });
    const canvas = screen.getByTestId('reader-canvas-stage').querySelector('canvas');
    expect(canvas).not.toBeNull();
    fireEvent.pointerDown(canvas!, { pointerType: 'touch', clientX: 20, clientY: 20 });
    expect(onCreateAnnotation).toHaveBeenCalledTimes(1);
    onCreateAnnotation.mockClear();
    await user.click(screen.getByTestId('zen-reader-toggle'));
    const zenCanvas = screen
      .getByTestId('zen-reader-overlay')
      .querySelector('[data-testid="reader-canvas-stage"] canvas');
    expect(zenCanvas).not.toBeNull();
    fireEvent.pointerDown(zenCanvas!, { pointerType: 'touch', clientX: 20, clientY: 20 });
    expect(onCreateAnnotation).not.toHaveBeenCalled();
  });

  it('un deep link válido respeta su página aunque una petición secundaria responda 404', async () => {
    const defaultFetch = fetchMock.getMockImplementation();
    window.history.pushState({}, '', '/?doc=doc-tech&page=3');
    fetchMock.mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/documents/doc-tech/annotations')) {
        return jsonResponse({ error: 'Not found' }, 404);
      }
      if (url.startsWith('/api/documents') && !url.includes('/api/documents/')) {
        return jsonResponse({
          documents: [
            { ...sampleTechDoc, id: 'other-doc', title: 'Otro documento' },
            sampleTechDoc,
          ],
          total: 2,
        });
      }
      return defaultFetch ? defaultFetch(input) : jsonResponse({});
    });

    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Guía GPU y Verificación' }),
    ).toBeInTheDocument();
    expect(await screen.findByTestId('reader-page-indicator')).toHaveTextContent('3 / 3');
    expect(
      fetchMock.mock.calls.some(([input]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        return url === '/api/documents/other-doc';
      }),
    ).toBe(false);
    expect(
      fetchMock.mock.calls.some(([input]) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        return url === '/api/documents/doc-tech';
      }),
    ).toBe(true);
    await userEvent.setup().click(screen.getByTestId('tab-notes'));
    expect(await screen.findByText('Resumen arquitectura')).toBeInTheDocument();
  });

  it('App permite colapsar la barra lateral en escritorio manteniendo visible el título OmniPDF', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByText('Guía GPU y Verificación')).toBeInTheDocument();
    const toggleBtn = screen.getByTestId('desktop-library-toggle');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(toggleBtn).toHaveTextContent('OmniPDF');

    // Toggle back via 'b' keyboard shortcut
    fireEvent.keyDown(window, { key: 'b' });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    window.localStorage.setItem(
      READER_PREFS_STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_READER_PREFERENCES, keyboardShortcuts: false }),
    );
    fireEvent.keyDown(window, { key: 'b' });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  });

  it('PublicShareView soporta Texto cómodo vía /api/public/shares/:token/text, Contexto e Inmersivo', async () => {
    const user = userEvent.setup();
    render(<PublicShareView token="tok_share_text" />);

    expect(await screen.findByTestId('public-share-view')).toBeInTheDocument();
    await user.click(await screen.findByTestId('reader-mode-reflow'));

    expect(await screen.findByText(/Lectura pública cómoda sobre GPU/i)).toBeInTheDocument();
    await user.click(screen.getByTestId('reader-context-toggle'));
    expect(await screen.findByTestId('glossary-card-gpu')).toBeInTheDocument();
    expect(screen.getByTestId('glossary-card-sqlite')).toBeInTheDocument();
  });

  it('pruebas adversarias frontend: resiste localStorage corrupto, __proto__, XSS, Bidi overrides, 100KB de texto y límites A+/A-', async () => {
    const user = userEvent.setup();

    // 1. Corrupt localStorage + prototype pollution payload
    window.localStorage.setItem(READER_PREFS_STORAGE_KEY, '{corrupt_json');
    expect(sanitizeReaderPreferences(JSON.parse('{"__proto__":{"polluted":true}}'))).toEqual(
      DEFAULT_READER_PREFERENCES,
    );
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect(
      sanitizeReaderPreferences({
        fontFamily: 'javascript:alert(1)',
        fontSize: 999999,
        lineHeight: 99,
        measure: '1000ch',
        readingGuide: 'yes',
      }),
    ).toEqual({
      ...DEFAULT_READER_PREFERENCES,
      fontSize: 28,
      keyboardShortcuts: true,
    });

    // 2. Hostile PDF text with XSS, Unicode Bidi Trojan Source, NUL bytes, and 100KB payload
    const hostileText = [
      '<script>window.__readerXss = true;</script>',
      '<img src=x onerror="window.__readerXss = true" />',
      'Texto\u0000 limpio \u202Eescondido\u202C con \u2066aislamiento\u2069.',
      'A '.repeat(50_000),
    ].join('\n\n');

    expect(sanitizeReadableText('hola\u0000\u202Emundo\u202C')).toBe('holamundo');

    const start = Date.now();
    const hostileBlocks = reconstructReflowBlocks(hostileText);
    const elapsedMs = Date.now() - start;
    expect(elapsedMs).toBeLessThan(1000);
    expect(hostileBlocks.length).toBeGreaterThanOrEqual(3);
    expect(hostileBlocks[2]?.text).toBe('Texto limpio escondido con aislamiento.');

    const ctx = extractDocumentContext(hostileText.slice(0, 4000), hostileText);
    expect(Array.isArray(ctx.overviewSentences)).toBe(true);

    // 3. Adversarial lookup query with javascript: URL scheme must never emit unsafe links
    const advLookup = lookupTerm('javascript:alert(1)', [], [{ pageNumber: 1, text: 'hola' }]);
    expect(advLookup.wikipediaUrl).toMatch(/^https:\/\/es\.wikipedia\.org\//);
    expect(advLookup.raeUrl).toMatch(/^https:\/\/dle\.rae\.es\//);

    // 4. Malicious deep-link query + extreme A+ / A- clamping
    window.history.pushState(
      {},
      '',
      '/?doc=%3Cscript%3Ealert(1)%3C%2Fscript%3E&mode=evil&page=-99999',
    );
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'OmniPDF' })).toBeInTheDocument();
    expect((window as unknown as { __readerXss?: unknown }).__readerXss).toBeUndefined();

    // Switch to reflow and hammer A+ / A-
    await user.click(await screen.findByTestId('reader-mode-reflow'));
    const incBtn = await screen.findByTestId('reflow-font-increase');
    const decBtn = screen.getByTestId('reflow-font-decrease');
    for (let i = 0; i < 10; i += 1) {
      await user.click(incBtn);
    }
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('28px');
    for (let i = 0; i < 12; i += 1) {
      await user.click(decBtn);
    }
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('14px');

    await waitFor(() => {
      const container = document.body;
      expect(container.querySelector('script')).toBeNull();
    });
  });
});
