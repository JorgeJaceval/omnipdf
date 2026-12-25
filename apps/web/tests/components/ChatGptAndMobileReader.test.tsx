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
  sampleShareActive,
  sampleTag,
  sampleVersions,
  sampleWorkspace,
} from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { App } from '../../src/App';
import { ChatGptConnectModal } from '../../src/components/ChatGptConnectModal';
import { ReaderTab } from '../../src/components/ReaderTab';

describe('ChatGptConnectModal & Mobile Reflow Reader', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.history.pushState({}, '', '/');
    fetchMock.mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url === '/api/chatgpt/status' && method === 'GET') {
        return jsonResponse({
          enabled: true,
          authRequired: false,
          openApiUrl: 'https://omnipdf-app.azurewebsites.net/api/chatgpt/openapi.json',
          uploadUrl: 'https://omnipdf-app.azurewebsites.net/api/chatgpt/upload',
          mcpUrl: 'https://omnipdf-app.azurewebsites.net/mcp',
          privacyUrl: 'https://omnipdf-app.azurewebsites.net/api/chatgpt/privacy',
        });
      }
      if (url === '/api/chatgpt/upload' && method === 'POST') {
        return jsonResponse(
          {
            document: {
              ...sampleDoc2,
              id: 'doc-chatgpt',
              title: 'Resumen ChatGPT Móvil',
            },
            documents: [{ ...sampleDoc2, id: 'doc-chatgpt', title: 'Resumen ChatGPT Móvil' }],
            readerUrl: 'https://omnipdf-app.azurewebsites.net/?doc=doc-chatgpt',
            mobileReaderUrl: 'https://omnipdf-app.azurewebsites.net/?doc=doc-chatgpt&mode=reflow',
          },
          201,
        );
      }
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
      if (/^\/api\/documents\/[^/]+\/text$/.test(url) && method === 'GET') {
        return jsonResponse({
          pages: [
            {
              pageNumber: 1,
              text: 'Primer párrafo cómodo desde ChatGPT.\n\nSegundo párrafo legible en celular.',
            },
          ],
          fullText: 'Primer párrafo cómodo desde ChatGPT.\n\nSegundo párrafo legible en celular.',
        });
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
    window.history.pushState({}, '', '/');
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('ChatGptConnectModal muestra OpenAPI/MCP URLs y envía Markdown rápido hacia /api/chatgpt/upload', async () => {
    const user = userEvent.setup();
    const onDocumentCreated = vi.fn();
    const onClose = vi.fn();
    const onNotify = vi.fn();

    render(
      <ChatGptConnectModal
        open
        onClose={onClose}
        onDocumentCreated={onDocumentCreated}
        onNotify={onNotify}
      />,
    );

    expect(await screen.findByTestId('chatgpt-openapi-url')).toHaveTextContent(
      'https://omnipdf-app.azurewebsites.net/api/chatgpt/openapi.json',
    );
    expect(screen.getByTestId('chatgpt-mcp-url')).toHaveTextContent(
      'https://omnipdf-app.azurewebsites.net/mcp',
    );
    expect(screen.getByTestId('chatgpt-privacy-url')).toHaveTextContent(
      'https://omnipdf-app.azurewebsites.net/api/chatgpt/privacy',
    );

    await user.type(screen.getByPlaceholderText(/Título del documento/i), 'Resumen Móvil Test');
    await user.type(
      screen.getByPlaceholderText(/Pega aquí la respuesta de ChatGPT/i),
      '# Hola\n\nContenido de lectura.',
    );
    await user.click(
      screen.getByRole('button', { name: /Guardar en OmniPDF para leer en celular/i }),
    );

    await waitFor(() => {
      expect(onDocumentCreated).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'doc-chatgpt', title: 'Resumen ChatGPT Móvil' }),
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('ChatGptConnectModal muestra campo token Bearer cuando authRequired es true y lo envía en Authorization', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/chatgpt/status') {
        return jsonResponse({
          enabled: true,
          authRequired: true,
          openApiUrl: 'https://omnipdf-app.azurewebsites.net/api/chatgpt/openapi.json',
          uploadUrl: 'https://omnipdf-app.azurewebsites.net/api/chatgpt/upload',
          mcpUrl: 'https://omnipdf-app.azurewebsites.net/mcp',
        });
      }
      if (url === '/api/chatgpt/upload' && init?.method === 'POST') {
        const auth = new Headers(init.headers).get('Authorization');
        expect(auth).toBe('Bearer mi-token-chatgpt');
        return jsonResponse(
          {
            document: { ...sampleDoc1, id: 'doc-auth' },
            documents: [{ ...sampleDoc1, id: 'doc-auth' }],
            readerUrl: 'https://omnipdf-app.azurewebsites.net/?doc=doc-auth',
            mobileReaderUrl: 'https://omnipdf-app.azurewebsites.net/?doc=doc-auth&mode=reflow',
          },
          201,
        );
      }
      return jsonResponse({});
    });

    const onCreated = vi.fn();
    render(
      <ChatGptConnectModal
        open
        onClose={vi.fn()}
        onDocumentCreated={onCreated}
        onNotify={vi.fn()}
      />,
    );

    const tokenInput = await screen.findByTestId('chatgpt-quick-token-input');
    await user.type(tokenInput, 'mi-token-chatgpt');
    await user.type(
      screen.getByPlaceholderText(/Pega aquí la respuesta de ChatGPT/i),
      '# Con auth',
    );
    await user.click(
      screen.getByRole('button', { name: /Guardar en OmniPDF para leer en celular/i }),
    );

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'doc-auth' }));
    });
  });

  it('ReaderTab cambia a modo Texto cómodo (reflow), ajusta tipografía, alterna ajuste ancho y modo inmersivo', async () => {
    const user = userEvent.setup();

    render(
      <ReaderTab
        document={sampleDoc1}
        fileUrl="/api/documents/doc-1/file"
        currentPage={1}
        onChangePage={vi.fn()}
        annotations={[sampleAnnotation]}
        onUpdateDocument={vi.fn().mockResolvedValue(undefined)}
        onCreateAnnotation={vi.fn().mockResolvedValue(undefined)}
        onUpdateAnnotation={vi.fn().mockResolvedValue(undefined)}
        onDeleteAnnotation={vi.fn().mockResolvedValue(undefined)}
        onBurnAnnotations={vi.fn().mockResolvedValue(undefined)}
        onNotify={vi.fn()}
      />,
    );

    // Fit width toggle lives in Ajustes de lectura
    await user.click(screen.getByTestId('reader-typography-toggle'));
    const fitBtn = screen.getByTestId('fit-width-toggle');
    await user.click(fitBtn);
    await user.click(screen.getByTestId('reader-typography-toggle'));
    expect(screen.getByTestId('reader-canvas-stage')).toHaveAttribute('data-fit-width');

    // Switch to Texto cómodo (reflow)
    await user.click(screen.getByTestId('reader-mode-reflow'));
    expect(await screen.findByTestId('reader-reflow-stage')).toBeInTheDocument();
    expect(await screen.findByText('Primer párrafo cómodo desde ChatGPT.')).toBeInTheDocument();

    // Font size A+ / A-
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('18px');
    await user.click(screen.getByTestId('reflow-font-increase'));
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('20px');
    await user.click(screen.getByTestId('reflow-font-decrease'));
    expect(screen.getByTestId('reflow-font-size')).toHaveTextContent('18px');

    // Zen mode
    await user.click(screen.getByTestId('zen-reader-toggle'));
    expect(screen.getByTestId('zen-reader-overlay')).toBeInTheDocument();
    await user.click(screen.getByTestId('zen-reader-toggle'));
    expect(screen.queryByTestId('zen-reader-overlay')).not.toBeInTheDocument();
  });

  it('App abre enlaces profundos /?doc=doc-2&mode=reflow directamente en Texto cómodo y abre modal ChatGPT', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/?doc=doc-2&mode=reflow');

    render(<App />);

    expect(await screen.findByTestId('reader-reflow-stage')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Informe Seguridad 2026' })).toBeInTheDocument();
    expect(await screen.findByText('Segundo párrafo legible en celular.')).toBeInTheDocument();

    await user.click(screen.getByTestId('app-more-menu-toggle'));
    await user.click(screen.getByTestId('open-chatgpt-modal-btn'));
    expect(await screen.findByTestId('chatgpt-connect-modal')).toBeInTheDocument();
  });
});
