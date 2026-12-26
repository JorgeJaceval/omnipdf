import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { ReaderTab } from '../../src/components/ReaderTab';

describe('Cabecera Más, ajustes de lectura y avisos', () => {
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
        return jsonResponse({ documents: [sampleDoc1], total: 1 });
      }
      if (/^\/api\/documents\/[^/]+$/.test(url) && method === 'GET') {
        return jsonResponse({
          document: sampleDoc1,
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

  it('el menú Más abre, Escape lo cierra y devuelve el foco al botón', async () => {
    const user = userEvent.setup();
    render(<App />);
    const toggle = await screen.findByTestId('app-more-menu-toggle');
    expect(toggle).toHaveAttribute('aria-haspopup', 'menu');
    await user.click(toggle);
    expect(screen.getByTestId('app-more-menu')).toBeInTheDocument();
    expect(screen.getByTestId('open-chatgpt-modal-btn')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('app-more-menu')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it('Aa abre Ajustes de lectura con tema, zoom e ir a página', async () => {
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

    const toggle = screen.getByTestId('reader-typography-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    const panel = screen.getByTestId('reader-settings-panel');
    expect(panel).toHaveTextContent('Ajustes de lectura');
    expect(screen.getByTestId('theme-dark')).toBeInTheDocument();
    expect(screen.getByTestId('fit-width-toggle')).toBeInTheDocument();
    expect(screen.getByLabelText('Ir a página')).toBeInTheDocument();
    expect(screen.getByTestId('reader-typography-popover')).toBeInTheDocument();
  });

  it('el clic afuera cierra Ajustes sin devolver el foco a Aa', async () => {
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

    const toggle = screen.getByTestId('reader-typography-toggle');
    await user.click(toggle);
    expect(screen.getByTestId('reader-settings-panel')).toBeInTheDocument();
    await user.click(screen.getByTestId('reader-canvas-stage'));
    expect(screen.queryByTestId('reader-settings-panel')).not.toBeInTheDocument();
    expect(toggle).not.toHaveFocus();
  });

  it('el aviso de éxito se oculta solo y uno nuevo reinicia el tiempo', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByTestId('app-more-menu-toggle'));
    await user.click(await screen.findByTestId('install-pwa-btn'));
    const toast = await screen.findByRole('status');
    expect(toast).toBeInTheDocument();
    expect(toast.closest('.fixed')).not.toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 2200));
    expect(screen.getByRole('status')).toBeInTheDocument();
    await user.click(screen.getByTestId('install-pwa-btn'));
    expect(screen.getByRole('status')).toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 2200));
    expect(screen.getByRole('status')).toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 2200));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  }, 12000);
});
