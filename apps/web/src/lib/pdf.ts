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

export async function getPdfPageBaseWidth(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
): Promise<number> {
  const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clampedPage);
  const viewport = page.getViewport({ scale: 1 });
  return Math.max(1, viewport.width);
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

  const cssWidth = Math.max(1, Math.floor(viewport.width));
  const cssHeight = Math.max(1, Math.floor(viewport.height));
  const dpr =
    typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
      ? Math.min(Math.max(window.devicePixelRatio, 1), 2.5)
      : 1;

  canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
  canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const context = canvas.getContext('2d');
  if (!context) {
    return { width: cssWidth, height: cssHeight, rendered: false };
  }

  const renderTask = page.render({
    canvasContext: context,
    viewport,
    ...(dpr !== 1 ? { transform: [dpr, 0, 0, dpr, 0, 0] } : {}),
  });
  await renderTask.promise;

  return { width: cssWidth, height: cssHeight, rendered: true };
}
