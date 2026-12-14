import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfDocumentProxy = pdfjsLib.PDFDocumentProxy;

export async function loadPdfDocument(url: string): Promise<PdfDocumentProxy> {
  const loadingTask = pdfjsLib.getDocument({
    url,
    isEvalSupported: false,
  });
  return loadingTask.promise;
}

export interface RenderPdfPageResult {
  width: number;
  height: number;
  rendered: boolean;
}

export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation?: number,
): Promise<RenderPdfPageResult> {
  const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clampedPage);
  const viewport = page.getViewport({
    scale,
    ...(rotation !== undefined ? { rotation } : {}),
  });

  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) {
    return { width, height, rendered: false };
  }

  const renderTask = page.render({
    canvasContext: context,
    viewport,
  });
  await renderTask.promise;

  return { width, height, rendered: true };
}
