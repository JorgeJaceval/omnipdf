import { render, screen, waitFor } from '@testing-library/react';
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
});
