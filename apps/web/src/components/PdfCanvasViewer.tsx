import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, TouchEvent as ReactTouchEvent } from 'react';
import type {
  Annotation,
  AnnotationPoint,
  AnnotationRect,
  AnnotationType,
  CreateAnnotationInput,
  ReaderTheme,
} from '@omnipdf/shared';
import { ANNOTATION_COLORS } from '@omnipdf/shared';
import {
  computeFitWidthScale,
  copyBitmapToCanvas,
  isPdfRenderCancelled,
  loadPdfDocument,
  startPdfPageBitmapRender,
} from '../lib/pdf';
import type { PdfDocumentProxy, PdfPageRenderTask, PdfPageBitmapResult } from '../lib/pdf';
import { getReaderThemePresentation } from '../lib/format';

export interface PdfCanvasViewerProps {
  fileUrl: string;
  pageNumber: number;
  totalPages: number;
  zoom: number;
  theme: ReaderTheme;
  protectImages: boolean;
  annotations: Array<
    Pick<Annotation, 'id' | 'pageNumber' | 'type' | 'color'> &
      Partial<Pick<Annotation, 'rect' | 'points' | 'content'>>
  >;
  activeTool?: AnnotationType | 'select';
  activeColor?: string;
  annotationText?: string;
  readOnly?: boolean;
  compact?: boolean;
  fitWidth?: boolean;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  onCreateAnnotation?: (input: CreateAnnotationInput) => void | Promise<void>;
  onPdfPageCount?: (numPages: number) => void;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function PdfCanvasViewer({
  fileUrl,
  pageNumber,
  totalPages,
  zoom,
  theme,
  protectImages,
  annotations,
  activeTool = 'select',
  activeColor = ANNOTATION_COLORS[0],
  annotationText = '',
  readOnly = false,
  compact = false,
  fitWidth = false,
  onSwipePrev,
  onSwipeNext,
  onCreateAnnotation,
  onPdfPageCount,
}: PdfCanvasViewerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; scrollLeft: number } | null>(null);
  const renderGenerationRef = useRef(0);
  const activeRenderRef = useRef<PdfPageRenderTask<PdfPageBitmapResult> | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [hasRenderedPage, setHasRenderedPage] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [loadNonce, setLoadNonce] = useState(0);
  const [stageWidth, setStageWidth] = useState(0);
  const [stageInnerWidth, setStageInnerWidth] = useState(0);
  const [pageCssSize, setPageCssSize] = useState<{ width: number; height: number } | null>(null);
  const [drawnPage, setDrawnPage] = useState<number | null>(null);

  const [dragStart, setDragStart] = useState<AnnotationPoint | null>(null);
  const [draftRect, setDraftRect] = useState<AnnotationRect | null>(null);
  const [draftPoints, setDraftPoints] = useState<AnnotationPoint[]>([]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) {
      return;
    }

    const updateWidth = () => {
      const next = el.clientWidth || Math.round(el.getBoundingClientRect().width);
      if (next > 0) {
        setStageWidth(next);
        const style = window.getComputedStyle(el);
        const pad =
          (Number.parseFloat(style.paddingLeft) || 0) +
          (Number.parseFloat(style.paddingRight) || 0);
        setStageInnerWidth(Math.max(0, next - pad));
      }
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }

    const observer = new ResizeObserver(() => {
      updateWidth();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: PdfDocumentProxy | null = null;
    setDocLoading(true);
    setRenderError(null);
    setHasRenderedPage(false);
    setPageCssSize(null);
    setDrawnPage(null);
    setPdfDoc(null);

    loadPdfDocument(fileUrl)
      .then((doc) => {
        if (cancelled) {
          void doc.destroy?.();
          return;
        }
        loadedDoc = doc;
        setPdfDoc(doc);
        onPdfPageCount?.(doc.numPages);
      })
      .catch(() => {
        if (!cancelled) {
          setPdfDoc(null);
          setRenderError('No se pudo mostrar esta página');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDocLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (loadedDoc) {
        void loadedDoc.destroy?.();
      }
    };
  }, [fileUrl, onPdfPageCount, loadNonce]);

  useEffect(() => {
    if (!pdfDoc) {
      return;
    }
    if (fitWidth && stageWidth <= 0) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const generation = ++renderGenerationRef.current;
    let cancelled = false;
    setPageLoading(true);
    setRenderError(null);

    const run = async () => {
      const clampedPage = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
      const page = await pdfDoc.getPage(clampedPage);
      if (cancelled || generation !== renderGenerationRef.current) {
        return;
      }
      const pageBaseWidth = Math.max(1, page.getViewport({ scale: 1 }).width);
      const scale = fitWidth
        ? computeFitWidthScale(stageWidth, pageBaseWidth, zoom)
        : Math.max(0.25, Math.min(5, zoom));

      const task = startPdfPageBitmapRender(pdfDoc, pageNumber, scale);
      activeRenderRef.current = task;
      const result = await task.promise;
      if (cancelled || generation !== renderGenerationRef.current) {
        return;
      }
      if (!result.rendered) {
        setHasRenderedPage(false);
        setDrawnPage(null);
        setPageCssSize(null);
        setRenderError('No se pudo mostrar esta página');
        setPageLoading(false);
        return;
      }
      const visible = canvasRef.current;
      if (!visible) {
        return;
      }
      if (cancelled || generation !== renderGenerationRef.current) {
        return;
      }
      const copied = copyBitmapToCanvas(visible, result.bitmap, result.width, result.height);
      if (!copied) {
        setHasRenderedPage(false);
        setDrawnPage(null);
        setPageCssSize(null);
        setRenderError('No se pudo mostrar esta página');
        setPageLoading(false);
        return;
      }
      setPageCssSize({ width: result.width, height: result.height });
      setDrawnPage(pageNumber);
      setHasRenderedPage(true);
      setPageLoading(false);
    };

    void run().catch((error: unknown) => {
      if (cancelled || generation !== renderGenerationRef.current || isPdfRenderCancelled(error)) {
        return;
      }
      setHasRenderedPage(false);
      setDrawnPage(null);
      setPageCssSize(null);
      setRenderError('No se pudo mostrar esta página');
      setPageLoading(false);
    });

    return () => {
      cancelled = true;
      activeRenderRef.current?.cancel();
      activeRenderRef.current = null;
    };
  }, [pdfDoc, pageNumber, zoom, fitWidth, stageWidth, retryNonce]);

  const presentation = getReaderThemePresentation(theme, protectImages);
  const pageReady = drawnPage === pageNumber && hasRenderedPage && !renderError;
  const pageAnnotations = annotations.filter((ann) => ann.pageNumber === drawnPage);
  const showLoading =
    !renderError && (docLoading || (!hasRenderedPage && (pageLoading || !pdfDoc)));
  const overflowing = Boolean(
    pageCssSize && stageInnerWidth > 0 && pageCssSize.width > stageInnerWidth,
  );
  const canCreateAnnotation = pageReady && !readOnly && activeTool !== 'select';

  const getNormalizedPoint = (e: ReactPointerEvent<HTMLDivElement>): AnnotationPoint => {
    const el = overlayRef.current;
    if (!el) {
      return { x: 0.1, y: 0.1 };
    }
    const bounds = el.getBoundingClientRect();
    const width = Math.max(1, bounds.width);
    const height = Math.max(1, bounds.height);
    return {
      x: clamp01((e.clientX - bounds.left) / width),
      y: clamp01((e.clientY - bounds.top) / height),
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canCreateAnnotation || !onCreateAnnotation) {
      return;
    }
    const pt = getNormalizedPoint(e);
    if (activeTool === 'highlight' || activeTool === 'area') {
      setDragStart(pt);
      setDraftRect({ x: pt.x, y: pt.y, width: 0.01, height: 0.01 });
    } else if (activeTool === 'freehand' || activeTool === 'signature') {
      setDraftPoints([pt]);
    } else if (activeTool === 'sticky' || activeTool === 'text') {
      const content =
        annotationText.trim() ||
        (activeTool === 'sticky' ? `Nota en página ${pageNumber}` : `Texto página ${pageNumber}`);
      void onCreateAnnotation({
        pageNumber,
        type: activeTool,
        color: activeColor,
        rect: {
          x: clamp01(pt.x),
          y: clamp01(pt.y),
          width: 0.24,
          height: activeTool === 'sticky' ? 0.12 : 0.06,
        },
        content,
      });
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (readOnly || activeTool === 'select') {
      return;
    }
    const pt = getNormalizedPoint(e);
    if ((activeTool === 'highlight' || activeTool === 'area') && dragStart) {
      const x = Math.min(dragStart.x, pt.x);
      const y = Math.min(dragStart.y, pt.y);
      const width = Math.max(0.01, Math.abs(pt.x - dragStart.x));
      const height = Math.max(0.01, Math.abs(pt.y - dragStart.y));
      setDraftRect({ x, y, width, height });
    } else if (
      (activeTool === 'freehand' || activeTool === 'signature') &&
      draftPoints.length > 0
    ) {
      setDraftPoints((prev) => [...prev, pt]);
    }
  };

  const handlePointerUp = () => {
    if (!canCreateAnnotation || !onCreateAnnotation) {
      return;
    }
    if ((activeTool === 'highlight' || activeTool === 'area') && draftRect) {
      const finalRect: AnnotationRect = {
        x: draftRect.x,
        y: draftRect.y,
        width: Math.max(0.08, draftRect.width),
        height: Math.max(0.03, draftRect.height),
      };
      void onCreateAnnotation({
        pageNumber,
        type: activeTool,
        color: activeColor,
        rect: finalRect,
        ...(annotationText.trim() ? { content: annotationText.trim() } : {}),
      });
      setDragStart(null);
      setDraftRect(null);
    } else if (
      (activeTool === 'freehand' || activeTool === 'signature') &&
      draftPoints.length > 0
    ) {
      const first = draftPoints[0] ?? { x: 0.2, y: 0.2 };
      const points =
        draftPoints.length >= 2
          ? draftPoints
          : [first, { x: clamp01(first.x + 0.08), y: clamp01(first.y + 0.02) }];
      void onCreateAnnotation({
        pageNumber,
        type: activeTool,
        color: activeColor,
        points,
        ...(activeTool === 'signature'
          ? { content: annotationText.trim() || 'Firma manuscrita' }
          : {}),
      });
      setDraftPoints([]);
    }
  };

  const isInteractive = canCreateAnnotation;

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (isInteractive || e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    if (touch) {
      touchStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        scrollLeft: stageRef.current?.scrollLeft ?? 0,
      };
    }
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (isInteractive || !touchStartRef.current) {
      return;
    }
    const touch = e.changedTouches[0];
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!touch) {
      return;
    }
    const stage = stageRef.current;
    const canPan = Boolean(stage && stage.scrollWidth > stage.clientWidth + 2);
    const scrolled = Boolean(stage && Math.abs(stage.scrollLeft - start.scrollLeft) > 4);
    if (canPan || scrolled) {
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dy) <= 45) {
      if (dx < 0) {
        onSwipeNext?.();
      } else {
        onSwipePrev?.();
      }
    }
  };

  const handleRetry = () => {
    setRenderError(null);
    setHasRenderedPage(false);
    setDrawnPage(null);
    setPageCssSize(null);
    if (!pdfDoc) {
      setLoadNonce((n) => n + 1);
      return;
    }
    setRetryNonce((n) => n + 1);
  };

  return (
    <div
      ref={stageRef}
      data-testid="reader-canvas-stage"
      data-theme={theme}
      data-protect-images={String(protectImages)}
      data-fit-width={String(fitWidth)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`relative overflow-x-auto overflow-y-auto rounded-xl border border-slate-800 p-2 transition-colors sm:p-4 ${
        compact ? 'min-h-[360px]' : 'min-h-[460px] sm:min-h-[560px]'
      } ${presentation.stageClass}`}
      style={{
        touchAction: isInteractive ? 'none' : 'pan-x pan-y pinch-zoom',
      }}
    >
      {protectImages && (theme === 'dark' || theme === 'inverted') && (
        <div className="mb-2 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          Protección de imágenes activa (inversión suave sin negativos)
        </div>
      )}

      <div className={overflowing ? 'w-max' : 'mx-auto w-fit max-w-full'}>
        <div
          ref={overlayRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`relative inline-block rounded-md shadow-2xl ring-1 select-none ${presentation.surfaceClass} ${
            isInteractive ? 'cursor-crosshair' : 'cursor-default'
          } ${!hasRenderedPage ? 'w-full max-w-[460px]' : ''}`}
          style={
            hasRenderedPage && pageCssSize
              ? { width: pageCssSize.width, height: pageCssSize.height }
              : { minHeight: compact ? 320 : 420 }
          }
        >
          <div
            data-testid="reader-canvas-filter-layer"
            style={{ filter: presentation.pageFilter }}
            className="relative"
          >
            <canvas
              ref={canvasRef}
              aria-label={`Lienzo PDF página ${pageNumber} de ${totalPages}`}
              className="block rounded-md"
            />
          </div>

          {showLoading && (
            <div
              data-testid="pdf-loading"
              className={`absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center ${presentation.surfaceClass}`}
            >
              <div
                className={`rounded-lg border px-4 py-3 ${presentation.popoverClass} ${presentation.chromeClass}`}
              >
                <p className="text-sm font-semibold">Cargando página…</p>
              </div>
            </div>
          )}

          {renderError && (
            <div
              data-testid="pdf-render-error"
              className={`absolute inset-0 z-10 flex flex-col items-center justify-center p-6 text-center ${presentation.surfaceClass}`}
            >
              <div
                className={`rounded-lg border px-4 py-3 ${presentation.popoverClass} ${presentation.noticeErrorClass}`}
              >
                <p className="text-sm font-semibold">No se pudo mostrar esta página</p>
                <button
                  type="button"
                  onClick={handleRetry}
                  className={`mt-3 inline-flex min-h-[40px] min-w-[40px] items-center rounded-lg border px-3 py-1.5 text-xs font-semibold ${presentation.controlClass}`}
                >
                  Reintentar
                </button>
              </div>
            </div>
          )}

          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-md">
            {pageAnnotations.map((ann) => {
              if (ann.type === 'highlight' && ann.rect) {
                return (
                  <div
                    key={ann.id}
                    data-testid={`annotation-overlay-${ann.id}`}
                    title={ann.content ?? 'Subrayado'}
                    style={{
                      left: `${ann.rect.x * 100}%`,
                      top: `${ann.rect.y * 100}%`,
                      width: `${ann.rect.width * 100}%`,
                      height: `${ann.rect.height * 100}%`,
                      backgroundColor: ann.color,
                    }}
                    className="absolute rounded-xs opacity-45"
                  />
                );
              }

              if (ann.type === 'area' && ann.rect) {
                return (
                  <div
                    key={ann.id}
                    data-testid={`annotation-overlay-${ann.id}`}
                    title={ann.content ?? 'Área'}
                    style={{
                      left: `${ann.rect.x * 100}%`,
                      top: `${ann.rect.y * 100}%`,
                      width: `${ann.rect.width * 100}%`,
                      height: `${ann.rect.height * 100}%`,
                      borderColor: ann.color,
                      backgroundColor: `${ann.color}26`,
                    }}
                    className="absolute rounded-xs border-2"
                  />
                );
              }

              if (ann.type === 'sticky') {
                const rect = ann.rect ?? { x: 0.72, y: 0.08, width: 0.24, height: 0.12 };
                return (
                  <div
                    key={ann.id}
                    data-testid={`annotation-overlay-${ann.id}`}
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${Math.max(18, rect.width * 100)}%`,
                      backgroundColor: ann.color,
                    }}
                    className="absolute rounded border border-slate-700/40 p-1.5 text-[11px] font-medium text-slate-900 shadow-md"
                  >
                    {ann.content ?? 'Nota adhesiva'}
                  </div>
                );
              }

              if (ann.type === 'text') {
                const rect = ann.rect ?? { x: 0.1, y: 0.1, width: 0.3, height: 0.06 };
                return (
                  <div
                    key={ann.id}
                    data-testid={`annotation-overlay-${ann.id}`}
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      color: ann.color,
                    }}
                    className="absolute rounded bg-slate-950/75 px-1.5 py-0.5 text-xs font-medium shadow"
                  >
                    {ann.content ?? 'Texto'}
                  </div>
                );
              }

              if ((ann.type === 'freehand' || ann.type === 'signature') && ann.points?.length) {
                const pointsAttr = ann.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
                return (
                  <svg
                    key={ann.id}
                    data-testid={`annotation-overlay-${ann.id}`}
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 h-full w-full"
                  >
                    <polyline
                      fill="none"
                      stroke={ann.color}
                      strokeWidth="0.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={pointsAttr}
                    />
                  </svg>
                );
              }

              return null;
            })}

            {draftRect && (
              <div
                style={{
                  left: `${draftRect.x * 100}%`,
                  top: `${draftRect.y * 100}%`,
                  width: `${draftRect.width * 100}%`,
                  height: `${draftRect.height * 100}%`,
                  borderColor: activeColor,
                  backgroundColor: `${activeColor}40`,
                }}
                className="absolute border-2 border-dashed"
              />
            )}

            {draftPoints.length > 1 && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
              >
                <polyline
                  fill="none"
                  stroke={activeColor}
                  strokeWidth="0.9"
                  points={draftPoints.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                />
              </svg>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
