import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loadPdfDocument = vi.fn();
const startPdfPageBitmapRender = vi.fn();
const copyBitmapToCanvas = vi.fn();

vi.mock('../../src/lib/pdf', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    loadPdfDocument: (...args: unknown[]) => loadPdfDocument(...args),
    startPdfPageBitmapRender: (...args: unknown[]) => startPdfPageBitmapRender(...args),
    copyBitmapToCanvas: (...args: unknown[]) => copyBitmapToCanvas(...args),
  };
});

import { PdfCanvasViewer } from '../../src/components/PdfCanvasViewer';

interface DeferredRender {
  resolve: (value: {
    width: number;
    height: number;
    rendered: boolean;
    bitmap: HTMLCanvasElement;
  }) => void;
  reject: (error: unknown) => void;
  cancel: ReturnType<typeof vi.fn>;
}

function createDoc() {
  return {
    numPages: 4,
    destroy: vi.fn().mockResolvedValue(undefined),
    getPage: vi.fn().mockResolvedValue({
      getViewport: vi.fn(({ scale = 1 }: { scale?: number }) => ({
        width: Math.round(600 * scale),
        height: Math.round(800 * scale),
      })),
    }),
  };
}

describe('PdfCanvasViewer — render vigente, cancelación y error real', () => {
  const pending: DeferredRender[] = [];

  beforeEach(() => {
    pending.length = 0;
    loadPdfDocument.mockReset();
    startPdfPageBitmapRender.mockReset();
    copyBitmapToCanvas.mockReset();
    copyBitmapToCanvas.mockReturnValue(true);

    loadPdfDocument.mockResolvedValue(createDoc());
    startPdfPageBitmapRender.mockImplementation(() => {
      let resolve!: DeferredRender['resolve'];
      let reject!: DeferredRender['reject'];
      const promise = new Promise<{
        width: number;
        height: number;
        rendered: boolean;
        bitmap: HTMLCanvasElement;
      }>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const cancel = vi.fn(() => {
        const error = new Error('Rendering cancelled');
        error.name = 'RenderingCancelledException';
        reject(error);
      });
      pending.push({ resolve, reject, cancel });
      return { promise, cancel };
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  const baseProps = {
    fileUrl: '/api/documents/doc-1/file',
    pageNumber: 1,
    totalPages: 4,
    zoom: 1,
    theme: 'light' as const,
    protectImages: false,
    annotations: [],
  };

  it('un render obsoleto que termina tarde no pisa al más nuevo', async () => {
    const { rerender } = render(<PdfCanvasViewer {...baseProps} />);
    await waitFor(() => expect(pending.length).toBe(1));

    rerender(<PdfCanvasViewer {...baseProps} pageNumber={2} />);
    await waitFor(() => expect(pending.length).toBe(2));
    expect(pending[0]?.cancel).toHaveBeenCalled();

    const firstBitmap = document.createElement('canvas');
    pending[0]?.resolve({ width: 100, height: 120, rendered: true, bitmap: firstBitmap });

    const secondBitmap = document.createElement('canvas');
    pending[1]?.resolve({ width: 300, height: 400, rendered: true, bitmap: secondBitmap });

    await waitFor(() => {
      expect(copyBitmapToCanvas).toHaveBeenCalledTimes(1);
    });
    expect(copyBitmapToCanvas.mock.calls[0]?.[2]).toBe(300);
    expect(copyBitmapToCanvas.mock.calls[0]?.[3]).toBe(400);
    expect(screen.queryByText(/Zoom/)).not.toBeInTheDocument();
  });

  it('la cancelación no se muestra como error', async () => {
    const { rerender } = render(<PdfCanvasViewer {...baseProps} />);
    await waitFor(() => expect(pending.length).toBe(1));
    rerender(<PdfCanvasViewer {...baseProps} zoom={1.3} />);
    await waitFor(() => expect(pending[0]?.cancel).toHaveBeenCalled());
    expect(screen.queryByTestId('pdf-render-error')).not.toBeInTheDocument();
  });

  it('un error real muestra Reintentar y vuelve a dibujar', async () => {
    const user = userEvent.setup();
    render(<PdfCanvasViewer {...baseProps} />);
    await waitFor(() => expect(pending.length).toBe(1));
    pending[0]?.reject(new Error('fallo de render'));

    expect(await screen.findByTestId('pdf-render-error')).toHaveTextContent(
      'No se pudo mostrar esta página',
    );
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(pending.length).toBe(2));

    pending[1]?.resolve({
      width: 220,
      height: 280,
      rendered: true,
      bitmap: document.createElement('canvas'),
    });
    await waitFor(() => {
      expect(screen.queryByTestId('pdf-render-error')).not.toBeInTheDocument();
    });
    expect(copyBitmapToCanvas).toHaveBeenCalled();
  });

  it('el reintento de carga se cancela al cambiar de documento', async () => {
    const user = userEvent.setup();
    let rejectRetry!: (error: unknown) => void;
    loadPdfDocument
      .mockRejectedValueOnce(new Error('fallo inicial'))
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRetry = reject;
          }),
      )
      .mockResolvedValueOnce(createDoc());

    const { rerender } = render(<PdfCanvasViewer {...baseProps} />);
    expect(await screen.findByTestId('pdf-render-error')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    rerender(<PdfCanvasViewer {...baseProps} fileUrl="/api/documents/doc-2/file" />);
    await waitFor(() => expect(loadPdfDocument).toHaveBeenCalledTimes(3));

    rejectRetry(new Error('fallo tardío'));
    await waitFor(() => expect(pending.length).toBe(1));
    pending[0]?.resolve({
      width: 220,
      height: 280,
      rendered: true,
      bitmap: document.createElement('canvas'),
    });
    await waitFor(() => {
      expect(screen.queryByTestId('pdf-render-error')).not.toBeInTheDocument();
    });
  });

  it('no muestra anotaciones de la página nueva hasta copiar su bitmap', async () => {
    const annotations = [
      {
        id: 'ann-p1',
        pageNumber: 1,
        type: 'highlight' as const,
        color: '#facc15',
        rect: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
      },
      {
        id: 'ann-p2',
        pageNumber: 2,
        type: 'highlight' as const,
        color: '#38bdf8',
        rect: { x: 0.1, y: 0.5, width: 0.5, height: 0.15 },
      },
    ];
    const { rerender } = render(<PdfCanvasViewer {...baseProps} annotations={annotations} />);
    await waitFor(() => expect(pending.length).toBe(1));
    pending[0]?.resolve({
      width: 200,
      height: 280,
      rendered: true,
      bitmap: document.createElement('canvas'),
    });
    expect(await screen.findByTestId('annotation-overlay-ann-p1')).toBeInTheDocument();

    rerender(<PdfCanvasViewer {...baseProps} pageNumber={2} annotations={annotations} />);
    await waitFor(() => expect(pending.length).toBe(2));
    expect(screen.queryByTestId('annotation-overlay-ann-p2')).not.toBeInTheDocument();
    expect(screen.getByTestId('annotation-overlay-ann-p1')).toBeInTheDocument();

    pending[1]?.resolve({
      width: 320,
      height: 180,
      rendered: true,
      bitmap: document.createElement('canvas'),
    });
    expect(await screen.findByTestId('annotation-overlay-ann-p2')).toBeInTheDocument();
    expect(screen.queryByTestId('annotation-overlay-ann-p1')).not.toBeInTheDocument();
  });

  it('si el dibujo de la página nueva falla no deja visible la página anterior', async () => {
    const { rerender } = render(<PdfCanvasViewer {...baseProps} />);
    await waitFor(() => expect(pending.length).toBe(1));
    pending[0]?.resolve({
      width: 200,
      height: 280,
      rendered: true,
      bitmap: document.createElement('canvas'),
    });
    await waitFor(() => expect(copyBitmapToCanvas).toHaveBeenCalled());

    rerender(<PdfCanvasViewer {...baseProps} pageNumber={2} />);
    await waitFor(() => expect(pending.length).toBe(2));
    pending[1]?.reject(new Error('fallo p2'));
    expect(await screen.findByTestId('pdf-render-error')).toBeInTheDocument();
  });
});
