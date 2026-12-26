import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPdfJsMock,
  jsonResponse,
  sampleAnnotation,
  sampleCollection,
  sampleDoc1,
  sampleDoc2,
  sampleNote,
  sampleSearchResults,
  sampleShareActive,
  sampleTag,
  sampleVersions,
  sampleWorkspace,
} from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { App } from '../../src/App';
import { getReaderThemePresentation } from '../../src/lib/format';

interface DeferredResponse {
  promise: Promise<Response>;
  resolve: (response: Response) => void;
}

function deferredResponse(): DeferredResponse {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// Entrega una respuesta retenida y deja que terminen las cadenas de promesas de la app.
async function settle(reply: DeferredResponse | undefined, response: Response) {
  if (!reply) throw new Error('La petición esperada todavía no se ha emitido');
  await act(async () => {
    reply.resolve(response);
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

function pageBodyOf(init?: RequestInit): { currentPage?: number } {
  return JSON.parse(String(init?.body ?? '{}')) as { currentPage?: number };
}

describe('App component — biblioteca, FTS5 y navegación', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.history.pushState({}, '', '/');
    fetchMock.mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.startsWith('/api/workspaces') && method === 'GET') {
        return jsonResponse({ workspaces: [sampleWorkspace] });
      }
      if (url.startsWith('/api/tags') && method === 'GET') {
        return jsonResponse({ tags: [sampleTag] });
      }
      if (url.startsWith('/api/collections') && method === 'GET') {
        return jsonResponse({ collections: [sampleCollection] });
      }
      if (
        url.startsWith('/api/documents') &&
        !url.includes('/api/documents/') &&
        method === 'GET'
      ) {
        return jsonResponse({ documents: [sampleDoc1, sampleDoc2], total: 2 });
      }
      if (url === '/api/documents' && method === 'POST') {
        const created = {
          ...sampleDoc1,
          id: 'doc-uploaded',
          title: 'Contrato Nuevo',
          originalFilename: 'contrato.pdf',
          pageCount: 3,
        };
        return jsonResponse({ document: created }, 201);
      }
      if (url.startsWith('/api/search')) {
        return jsonResponse({ results: sampleSearchResults, query: 'seguridad' });
      }
      if (/^\/api\/documents\/[^/]+$/.test(url) && method === 'GET') {
        const doc = url.endsWith('doc-2') ? sampleDoc2 : sampleDoc1;
        return jsonResponse({
          document: doc,
          versions: sampleVersions,
          annotationsCount: 1,
          notesCount: 1,
        });
      }
      if (url.includes('/annotations') && method === 'GET') {
        return jsonResponse({ annotations: [sampleAnnotation] });
      }
      if (url.startsWith('/api/notes') && method === 'GET') {
        return jsonResponse({ notes: [sampleNote] });
      }
      if (url.includes('/backlinks') && method === 'GET') {
        return jsonResponse({ notes: [sampleNote] });
      }
      if (url.includes('/shares') && method === 'GET') {
        return jsonResponse({ shares: [sampleShareActive] });
      }
      return jsonResponse({});
    });

    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('renderiza el encabezado OmniPDF y carga biblioteca con documentos, colecciones y etiquetas', async () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'OmniPDF' })).toBeInTheDocument();

    expect(await screen.findByText('Manual Arquitectura OmniPDF')).toBeInTheDocument();
    expect(screen.getByText('Papers IA')).toBeInTheDocument();
    expect(screen.getAllByText('Urgente').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId('tab-reader')).toBeInTheDocument();
    expect(screen.getByTestId('tab-notes')).toBeInTheDocument();
    expect(screen.getByTestId('tab-studio')).toBeInTheDocument();
    expect(screen.getByTestId('tab-workbench')).toBeInTheDocument();
    expect(screen.getByTestId('tab-share')).toBeInTheDocument();
  });

  it('ejecuta búsqueda full-text FTS5 y muestra resultados seguros con snippets', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Manual Arquitectura OmniPDF');

    const searchInput = screen.getByTestId('fts-search-input');
    await user.type(searchInput, 'seguridad');

    await waitFor(() => {
      expect(screen.getByTestId('fts-search-results')).toBeInTheDocument();
      expect(screen.getByText('1 coincidencia(s)')).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/search?q=seguridad'),
      expect.anything(),
    );
    expect(screen.getByText('seguridad', { selector: 'mark' })).toBeInTheDocument();
  });

  it('permite subir un PDF usando pdf-upload-input enviando FormData', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Manual Arquitectura OmniPDF');

    const uploadInput = screen.getByTestId('pdf-upload-input');
    const file = new File(['%PDF-1.4\n'], 'contrato.pdf', { type: 'application/pdf' });
    await user.upload(uploadInput, file);

    await waitFor(() => {
      expect(screen.getAllByText('Contrato Nuevo').length).toBeGreaterThanOrEqual(1);
    });

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/documents' && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    expect(postCall?.[1]?.body).toBeInstanceOf(FormData);
  });

  // Sustituye las respuestas de las rutas indicadas; el resto usa la simulación de beforeEach.
  const overrideFetch = (
    handler: (
      url: string,
      method: string,
      init?: RequestInit,
    ) => Response | Promise<Response> | undefined,
  ) => {
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const custom = handler(url, method, init);
      if (custom) return custom;
      return base ? base(input, init) : jsonResponse({});
    });
  };

  it('la respuesta tardía del detalle no revierte la página si el lector ya navegó', async () => {
    const user = userEvent.setup();
    const detail = deferredResponse();
    overrideFetch((url, method, init) => {
      if (method === 'GET' && url === '/api/documents/doc-1') return detail.promise;
      if (method === 'PATCH' && url === '/api/documents/doc-1') {
        return jsonResponse({
          document: { ...sampleDoc1, currentPage: pageBodyOf(init).currentPage },
        });
      }
      return undefined;
    });

    render(<App />);
    expect(await screen.findByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 4');

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 2 / 4');

    // El detalle llega con la página guardada antes del cambio (1).
    await settle(
      detail,
      jsonResponse({
        document: sampleDoc1,
        versions: sampleVersions,
        annotationsCount: 1,
        notesCount: 1,
      }),
    );

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).endsWith('/api/documents/doc-1/annotations'),
        ),
      ).toBe(true);
    });
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 2 / 4');
  });

  it('el salto de enlace profundo sigue aplicándose si el lector no navegó durante la carga', async () => {
    window.history.pushState({}, '', '/?doc=doc-1&page=3');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 3 / 4');
    });
  });

  it('envía los PATCH de página en orden y una respuesta antigua no revierte página ni lista', async () => {
    const user = userEvent.setup();
    const bodies: Array<{ currentPage?: number }> = [];
    const replies: DeferredResponse[] = [];
    overrideFetch((url, method, init) => {
      if (method === 'PATCH' && url === '/api/documents/doc-1') {
        bodies.push(pageBodyOf(init));
        const reply = deferredResponse();
        replies.push(reply);
        return reply.promise;
      }
      return undefined;
    });

    render(<App />);
    expect(await screen.findByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 4');

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 3 / 4');

    // El segundo PATCH no sale hasta que responde el primero.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(bodies).toHaveLength(1);

    await settle(replies[0], jsonResponse({ document: { ...sampleDoc1, currentPage: 2 } }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    // La respuesta antigua (página 2) no revierte ni el lector ni la fila de la lista.
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 3 / 4');
    expect(screen.getByTestId('document-item-doc-1')).toHaveTextContent('Pág. 3/4');

    await settle(replies[1], jsonResponse({ document: { ...sampleDoc1, currentPage: 3 } }));
    expect(bodies).toEqual([{ currentPage: 2 }, { currentPage: 3 }]);
    expect(screen.getByTestId('document-item-doc-1')).toHaveTextContent('Pág. 3/4');
  });

  it('un PATCH de página fallido no bloquea los siguientes y su aviso usa las clases de la presentación', async () => {
    const user = userEvent.setup();
    const bodies: Array<{ currentPage?: number }> = [];
    const replies: DeferredResponse[] = [];
    overrideFetch((url, method, init) => {
      if (method === 'PATCH' && url === '/api/documents/doc-1') {
        bodies.push(pageBodyOf(init));
        const reply = deferredResponse();
        replies.push(reply);
        return reply.promise;
      }
      return undefined;
    });

    render(<App />);
    expect(await screen.findByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 4');

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));

    await settle(replies[0], jsonResponse({ error: 'Fallo simulado' }, 500));
    await waitFor(() => expect(bodies).toHaveLength(2));

    const errorNotice = await screen.findByRole('status');
    const { noticeErrorClass } = getReaderThemePresentation('light', false);
    expect(errorNotice).toHaveClass(...noticeErrorClass.split(' '));
    expect(errorNotice.className).not.toContain('text-rose-200');

    await settle(replies[1], jsonResponse({ document: { ...sampleDoc1, currentPage: 3 } }));
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 3 / 4');
    expect(screen.getByTestId('document-item-doc-1')).toHaveTextContent('Pág. 3/4');
  });

  it('en el lector claro el aviso usa las clases de presentación y el botón de cerrar se ve sobre fondo claro', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByTestId('tab-reader')).toHaveAttribute('aria-current', 'page');
    await user.click(await screen.findByTestId('app-more-menu-toggle'));
    await user.click(await screen.findByTestId('install-pwa-btn'));

    const notice = await screen.findByRole('status');
    const { noticeSuccessClass } = getReaderThemePresentation('light', false);
    expect(notice).toHaveClass(...noticeSuccessClass.split(' '));
    expect(notice.className).not.toContain('text-emerald-200');
    expect(within(notice).getByRole('button', { name: 'Cerrar notificación' })).toHaveClass(
      'hover:bg-black/10',
    );
  });
});
