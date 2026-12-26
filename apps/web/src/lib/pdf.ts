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

export interface PdfPageBitmapResult extends RenderPdfPageResult {
  bitmap: HTMLCanvasElement;
}

export interface PdfPageRenderTask<T = RenderPdfPageResult> {
  promise: Promise<T>;
  cancel: () => void;
}

/** Tope de píxeles del bitmap para que zoom alto + DPR elevado no tumbe el canvas en móviles. */
export const MAX_CANVAS_PIXELS = 16_777_216;
const MAX_CANVAS_DIMENSION = 8192;
const MAX_DEVICE_PIXEL_RATIO = 2.5;

export async function getPdfPageBaseWidth(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
): Promise<number> {
  const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clampedPage);
  const viewport = page.getViewport({ scale: 1 });
  return Math.max(1, viewport.width);
}

export function computeFitWidthScale(
  stageWidth: number,
  pageBaseWidth: number,
  zoom: number,
): number {
  const padding = stageWidth < 640 ? 18 : 36;
  const available = Math.max(220, stageWidth - padding);
  return Math.max(0.25, Math.min(5, (available / Math.max(1, pageBaseWidth)) * zoom));
}

export function resolveCanvasOutputScale(cssWidth: number, cssHeight: number): number {
  const rawDpr =
    typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
      ? Math.max(window.devicePixelRatio, 1)
      : 1;
  let scale = Math.min(rawDpr, MAX_DEVICE_PIXEL_RATIO);
  const safeWidth = Math.max(1, cssWidth);
  const safeHeight = Math.max(1, cssHeight);
  const pixelCount = safeWidth * scale * safeHeight * scale;
  if (pixelCount > MAX_CANVAS_PIXELS) {
    scale = Math.sqrt(MAX_CANVAS_PIXELS / (safeWidth * safeHeight));
  }
  if (safeWidth * scale > MAX_CANVAS_DIMENSION || safeHeight * scale > MAX_CANVAS_DIMENSION) {
    scale = Math.min(scale, MAX_CANVAS_DIMENSION / safeWidth, MAX_CANVAS_DIMENSION / safeHeight);
  }
  return Math.max(0.1, scale);
}

export function isPdfRenderCancelled(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const name = 'name' in error ? String((error as { name: unknown }).name) : '';
  const message = 'message' in error ? String((error as { message: unknown }).message) : '';
  return (
    name === 'RenderingCancelledException' ||
    name === 'AbortError' ||
    /rendering cancelled/i.test(message)
  );
}

function createCancelledError(): Error {
  const error = new Error('Rendering cancelled');
  error.name = 'RenderingCancelledException';
  return error;
}

export function startPdfPageBitmapRender(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  scale: number,
  rotation?: number,
): PdfPageRenderTask<PdfPageBitmapResult> {
  let cancelled = false;
  let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
  const bitmap = document.createElement('canvas');

  const promise = (async (): Promise<PdfPageBitmapResult> => {
    const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
    const page = await pdfDoc.getPage(clampedPage);
    if (cancelled) {
      throw createCancelledError();
    }

    const viewport = page.getViewport({
      scale,
      ...(rotation !== undefined ? { rotation } : {}),
    });

    const cssWidth = Math.max(1, Math.floor(viewport.width));
    const cssHeight = Math.max(1, Math.floor(viewport.height));
    const outputScale = resolveCanvasOutputScale(cssWidth, cssHeight);

    bitmap.width = Math.max(1, Math.floor(cssWidth * outputScale));
    bitmap.height = Math.max(1, Math.floor(cssHeight * outputScale));

    const context = bitmap.getContext('2d');
    if (!context) {
      return { width: cssWidth, height: cssHeight, rendered: false, bitmap };
    }

    renderTask = page.render({
      canvasContext: context,
      viewport,
      ...(outputScale !== 1 ? { transform: [outputScale, 0, 0, outputScale, 0, 0] } : {}),
    });
    await renderTask.promise;

    if (cancelled) {
      throw createCancelledError();
    }

    return { width: cssWidth, height: cssHeight, rendered: true, bitmap };
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // pdf.js puede lanzar si el render ya terminó.
      }
    },
  };
}

export function copyBitmapToCanvas(
  target: HTMLCanvasElement,
  source: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): boolean {
  target.width = source.width;
  target.height = source.height;
  target.style.width = `${cssWidth}px`;
  target.style.height = `${cssHeight}px`;
  const context = target.getContext('2d');
  if (!context) {
    return false;
  }
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(source, 0, 0);
  return true;
}

export function startPdfPageRenderToCanvas(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation?: number,
): PdfPageRenderTask {
  let cancelled = false;
  const inner = startPdfPageBitmapRender(pdfDoc, pageNumber, scale, rotation);
  return {
    promise: inner.promise.then((result) => {
      if (cancelled) {
        throw createCancelledError();
      }
      if (!result.rendered) {
        return { width: result.width, height: result.height, rendered: false };
      }
      if (cancelled) {
        throw createCancelledError();
      }
      const copied = copyBitmapToCanvas(canvas, result.bitmap, result.width, result.height);
      return { width: result.width, height: result.height, rendered: copied };
    }),
    cancel: () => {
      cancelled = true;
      inner.cancel();
    },
  };
}

export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation?: number,
): Promise<RenderPdfPageResult> {
  const task = startPdfPageRenderToCanvas(pdfDoc, pageNumber, canvas, scale, rotation);
  return task.promise;
}
