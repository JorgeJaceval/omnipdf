import { describe, expect, it, vi } from 'vitest';
import { createPdfJsMock } from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { startPdfPageRenderToCanvas } from '../../src/lib/pdf';
import type { PdfDocumentProxy } from '../../src/lib/pdf';

describe('startPdfPageRenderToCanvas — cancelación antes de copiar', () => {
  it('no copia al canvas visible si se cancela después del render interno', async () => {
    const drawImage = vi.fn();
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);

    let resolveRender!: () => void;
    const pdfDoc = {
      numPages: 1,
      getPage: vi.fn().mockResolvedValue({
        rotate: 0,
        getViewport: vi.fn(({ scale = 1 }: { scale?: number }) => ({
          width: Math.round(600 * scale),
          height: Math.round(800 * scale),
        })),
        render: vi.fn(() => ({
          promise: new Promise<void>((resolve) => {
            resolveRender = resolve;
          }),
          cancel: vi.fn(),
        })),
      }),
    } as unknown as PdfDocumentProxy;

    const task = startPdfPageRenderToCanvas(pdfDoc, 1, canvas, 1);
    await vi.waitFor(() => {
      expect(resolveRender).toEqual(expect.any(Function));
    });
    task.cancel();
    resolveRender();
    await task.promise.catch(() => undefined);

    await expect(task.promise).rejects.toMatchObject({ name: 'RenderingCancelledException' });
    expect(drawImage).not.toHaveBeenCalled();
  });
});
