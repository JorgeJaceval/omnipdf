import { useEffect, useRef, useState } from 'react';
import type { FormEvent, TouchEvent as ReactTouchEvent } from 'react';
import {
  AlignLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  Flame,
  Highlighter,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenTool,
  Plus,
  Shield,
  SlidersHorizontal,
  Square,
  StickyNote,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ANNOTATION_COLORS, ANNOTATION_TYPES, READER_THEMES } from '@omnipdf/shared';
import type {
  Annotation,
  AnnotationType,
  CreateAnnotationInput,
  Document,
  ReaderTheme,
  UpdateAnnotationInput,
  UpdateDocumentInput,
} from '@omnipdf/shared';
import { api, type ExtractedPageText } from '../lib/api';
import {
  ANNOTATION_TYPE_LABELS,
  getReaderThemePresentation,
  triggerTextDownload,
} from '../lib/format';
import { PdfCanvasViewer } from './PdfCanvasViewer';

export type ReadingMode = 'pdf' | 'reflow';

export interface ReaderTabProps {
  document: Document;
  fileUrl: string;
  currentPage: number;
  onChangePage: (page: number) => void;
  annotations: Annotation[];
  initialReadingMode?: ReadingMode;
  onUpdateDocument: (patch: UpdateDocumentInput) => Promise<void>;
  onCreateAnnotation: (input: CreateAnnotationInput) => Promise<void>;
  onUpdateAnnotation: (annotationId: string, input: UpdateAnnotationInput) => Promise<void>;
  onDeleteAnnotation: (annotationId: string) => Promise<void>;
  onBurnAnnotations: () => Promise<void>;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
}

const THEME_LABELS: Record<ReaderTheme, string> = {
  light: 'Claro',
  sepia: 'Sepia',
  dark: 'Oscuro',
  inverted: 'Invertido',
};

const TOOL_ICONS: Record<AnnotationType, typeof Highlighter> = {
  highlight: Highlighter,
  sticky: StickyNote,
  area: Square,
  freehand: PenTool,
  text: Type,
  signature: PenTool,
};

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function ReaderTab({
  document: doc,
  fileUrl,
  currentPage,
  onChangePage,
  annotations,
  initialReadingMode = 'pdf',
  onUpdateDocument,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onBurnAnnotations,
  onNotify,
}: ReaderTabProps) {
  const [jumpValue, setJumpValue] = useState(String(currentPage));
  const [activeTool, setActiveTool] = useState<AnnotationType | 'select'>('select');
  const [activeColor, setActiveColor] = useState<string>(ANNOTATION_COLORS[0]);
  const [annotationText, setAnnotationText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [burning, setBurning] = useState(false);

  // Comfortable mobile reading state
  const [readingMode, setReadingMode] = useState<ReadingMode>(initialReadingMode);
  const [fitWidth, setFitWidth] = useState<boolean>(() => isNarrowViewport());
  const [reflowFontSize, setReflowFontSize] = useState<number>(18);
  const [zenMode, setZenMode] = useState(false);
  const [mobileAnnotationsOpen, setMobileAnnotationsOpen] = useState(false);
  const [textPages, setTextPages] = useState<ExtractedPageText[] | null>(null);
  const [textCacheKey, setTextCacheKey] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const reflowTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setReadingMode(initialReadingMode);
  }, [initialReadingMode, doc.id]);

  useEffect(() => {
    setJumpValue(String(currentPage));
  }, [currentPage]);

  const currentCacheKey = `${doc.id}:${fileUrl}`;

  useEffect(() => {
    if (readingMode !== 'reflow') {
      return;
    }
    if (textCacheKey === currentCacheKey && textPages !== null) {
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    setTextError(null);

    api
      .getDocumentText(doc.id)
      .then((res) => {
        if (!cancelled) {
          setTextPages(res.pages);
          setTextCacheKey(currentCacheKey);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setTextError(
            err instanceof Error ? err.message : 'No se pudo extraer texto para lectura fluida.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTextLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [readingMode, doc.id, currentCacheKey, textCacheKey, textPages]);

  const progressPct = Math.round((currentPage / Math.max(1, doc.pageCount)) * 100);
  const presentation = getReaderThemePresentation(doc.readerTheme, doc.protectImages);

  const handleStepPage = (delta: number) => {
    const next = Math.max(1, Math.min(doc.pageCount, currentPage + delta));
    if (next !== currentPage) {
      onChangePage(next);
    }
  };

  const handleJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpValue, 10);
    if (Number.isInteger(parsed)) {
      const clamped = Math.max(1, Math.min(doc.pageCount, parsed));
      onChangePage(clamped);
    }
  };

  const handleZoomChange = (nextZoom: number) => {
    const clamped = Math.round(Math.max(0.25, Math.min(5, nextZoom)) * 100) / 100;
    void onUpdateDocument({ zoom: clamped });
  };

  const handleThemeSelect = (theme: ReaderTheme) => {
    void onUpdateDocument({ readerTheme: theme });
  };

  const handleProtectImagesToggle = (checked: boolean) => {
    void onUpdateDocument({ protectImages: checked });
  };

  const handleQuickAddAnnotation = async (e: FormEvent) => {
    e.preventDefault();
    const type: AnnotationType = activeTool === 'select' ? 'sticky' : activeTool;
    const content = annotationText.trim() || `${ANNOTATION_TYPE_LABELS[type]} p.${currentPage}`;
    const payload: CreateAnnotationInput =
      type === 'freehand' || type === 'signature'
        ? {
            pageNumber: currentPage,
            type,
            color: activeColor,
            points: [
              { x: 0.15, y: 0.2 },
              { x: 0.35, y: 0.25 },
              { x: 0.45, y: 0.22 },
            ],
            content,
          }
        : {
            pageNumber: currentPage,
            type,
            color: activeColor,
            rect: { x: 0.12, y: 0.16, width: 0.32, height: 0.08 },
            content,
          };
    await onCreateAnnotation(payload);
    setAnnotationText('');
  };

  const handleExport = async (format: 'json' | 'markdown') => {
    try {
      const data = await api.exportAnnotations(doc.id, format);
      const ext = format === 'json' ? 'json' : 'md';
      const mime =
        format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';
      triggerTextDownload(`${doc.title}-anotaciones.${ext}`, data, mime);
      onNotify(`Anotaciones exportadas en formato ${format.toUpperCase()}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al exportar anotaciones', 'error');
    }
  };

  const handleBurn = async () => {
    setBurning(true);
    try {
      await onBurnAnnotations();
    } finally {
      setBurning(false);
    }
  };

  const handleSaveEdit = async (annId: string) => {
    await onUpdateAnnotation(annId, { content: editingText });
    setEditingId(null);
    setEditingText('');
  };

  const handleReflowTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      reflowTouchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (t) {
      reflowTouchStartRef.current = { x: t.clientX, y: t.clientY };
    }
  };

  const handleReflowTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!reflowTouchStartRef.current) return;
    const t = e.changedTouches[0];
    const start = reflowTouchStartRef.current;
    reflowTouchStartRef.current = null;
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dy) <= 45) {
      if (dx < 0) {
        handleStepPage(1);
      } else {
        handleStepPage(-1);
      }
    }
  };

  const activePageText =
    textCacheKey === currentCacheKey
      ? (textPages?.find((p) => p.pageNumber === currentPage)?.text ?? '')
      : currentPage === 1
        ? (doc.extractedText ?? '')
        : '';
  const paragraphs = activePageText
    .split(/\n{2,}|\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const renderReaderStage = () => {
    if (readingMode === 'reflow') {
      return (
        <div
          data-testid="reader-reflow-stage"
          data-theme={doc.readerTheme}
          onTouchStart={handleReflowTouchStart}
          onTouchEnd={handleReflowTouchEnd}
          className={`min-h-[460px] rounded-xl border border-slate-800 p-3 transition-colors sm:min-h-[560px] sm:p-6 ${presentation.stageClass}`}
        >
          <div
            className={`mx-auto max-w-2xl rounded-2xl p-5 shadow-xl ring-1 sm:p-8 ${presentation.reflowSurfaceClass}`}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-current/15 pb-3">
              <span className="text-xs font-semibold opacity-75">
                {doc.title} · Pág. {currentPage} / {doc.pageCount}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="reflow-font-decrease"
                  aria-label="Reducir tamaño de letra"
                  onClick={() => setReflowFontSize((s) => Math.max(14, s - 2))}
                  className="rounded-md border border-current/20 px-2 py-0.5 text-xs font-semibold hover:bg-current/10"
                >
                  A-
                </button>
                <span
                  data-testid="reflow-font-size"
                  className="min-w-[36px] text-center text-xs opacity-80"
                >
                  {reflowFontSize}px
                </span>
                <button
                  type="button"
                  data-testid="reflow-font-increase"
                  aria-label="Aumentar tamaño de letra"
                  onClick={() => setReflowFontSize((s) => Math.min(28, s + 2))}
                  className="rounded-md border border-current/20 px-2 py-0.5 text-xs font-semibold hover:bg-current/10"
                >
                  A+
                </button>
              </div>
            </div>

            {textLoading ? (
              <p className="py-12 text-center text-sm opacity-75">
                Preparando texto cómodo para pantalla móvil...
              </p>
            ) : textError ? (
              <div className="space-y-3 py-8 text-center">
                <p className="text-sm text-rose-500">{textError}</p>
                <button
                  type="button"
                  onClick={() => setReadingMode('pdf')}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Volver a Vista PDF
                </button>
              </div>
            ) : paragraphs.length === 0 ? (
              <div className="space-y-3 py-10 text-center">
                <p className="text-sm opacity-80">
                  Esta página no contiene texto seleccionable (puede ser una imagen escaneada).
                </p>
                <button
                  type="button"
                  onClick={() => setReadingMode('pdf')}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Ver página en Vista PDF
                </button>
              </div>
            ) : (
              <article
                className="space-y-4 leading-relaxed tracking-normal break-words"
                style={{ fontSize: `${reflowFontSize}px`, lineHeight: 1.72 }}
              >
                {paragraphs.map((para, idx) => (
                  <p key={`${currentPage}-${idx}`}>{para}</p>
                ))}
              </article>
            )}
          </div>
        </div>
      );
    }

    return (
      <PdfCanvasViewer
        fileUrl={fileUrl}
        pageNumber={currentPage}
        totalPages={doc.pageCount}
        zoom={doc.zoom}
        theme={doc.readerTheme}
        protectImages={doc.protectImages}
        annotations={annotations}
        activeTool={activeTool}
        activeColor={activeColor}
        annotationText={annotationText}
        fitWidth={fitWidth}
        onSwipePrev={() => handleStepPage(-1)}
        onSwipeNext={() => handleStepPage(1)}
        onCreateAnnotation={onCreateAnnotation}
      />
    );
  };

  if (zenMode) {
    return (
      <div
        data-testid="zen-reader-overlay"
        className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-slate-100"
      >
        <div className="flex-1 overflow-y-auto p-2 sm:p-4">{renderReaderStage()}</div>

        <div className="border-t border-slate-800 bg-slate-900/95 px-3 py-2.5 backdrop-blur-sm">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={currentPage <= 1}
                onClick={() => handleStepPage(-1)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span
                data-testid="reader-page-indicator"
                className="min-w-[92px] text-center text-xs font-semibold text-white"
              >
                Página {currentPage} / {doc.pageCount}
              </span>
              <button
                type="button"
                aria-label="Página siguiente"
                disabled={currentPage >= doc.pageCount}
                onClick={() => handleStepPage(1)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'))}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-100"
              >
                {readingMode === 'pdf' ? (
                  <>
                    <AlignLeft className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Texto</span>
                  </>
                ) : (
                  <>
                    <FileImage className="h-3.5 w-3.5 text-indigo-400" />
                    <span>PDF</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const idx = READER_THEMES.indexOf(doc.readerTheme);
                  const next = READER_THEMES[(idx + 1) % READER_THEMES.length] ?? 'light';
                  handleThemeSelect(next);
                }}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-100"
              >
                {THEME_LABELS[doc.readerTheme]}
              </button>

              <button
                type="button"
                data-testid="zen-reader-toggle"
                onClick={() => setZenMode(false)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Salir</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-16 md:space-y-4 md:pb-0">
      {/* Reader Navigation, Mode, Zoom & Themes Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-2.5 sm:p-3">
        {/* Page controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            aria-label="Página anterior"
            disabled={currentPage <= 1}
            onClick={() => handleStepPage(-1)}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span
            data-testid="reader-page-indicator"
            className="min-w-[96px] text-center text-xs font-semibold text-white sm:min-w-[104px]"
          >
            Página {currentPage} / {doc.pageCount}
          </span>

          <button
            type="button"
            aria-label="Página siguiente"
            disabled={currentPage >= doc.pageCount}
            onClick={() => handleStepPage(1)}
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 transition hover:bg-slate-700 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
            <input
              type="number"
              min={1}
              max={doc.pageCount}
              aria-label="Ir a página"
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              className="w-12 rounded-md border border-slate-700 bg-slate-950 px-1.5 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none sm:w-14 sm:px-2"
            />
            <button
              type="submit"
              className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              Ir
            </button>
          </form>
        </div>

        {/* Reading Mode (PDF vs Texto cómodo) + Fit-Width + Zoom + Immersive */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            <button
              type="button"
              data-testid="reader-mode-pdf"
              aria-pressed={readingMode === 'pdf'}
              onClick={() => setReadingMode('pdf')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                readingMode === 'pdf'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <FileImage className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              data-testid="reader-mode-reflow"
              aria-pressed={readingMode === 'reflow'}
              onClick={() => setReadingMode('reflow')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                readingMode === 'reflow'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <AlignLeft className="h-3.5 w-3.5" />
              <span>Texto cómodo</span>
            </button>
          </div>

          {readingMode === 'pdf' && (
            <>
              <button
                type="button"
                data-testid="fit-width-toggle"
                aria-pressed={fitWidth}
                onClick={() => setFitWidth((v) => !v)}
                className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                  fitWidth
                    ? 'border-indigo-500 bg-indigo-600/25 text-indigo-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Ajustar ancho
              </button>

              <button
                type="button"
                aria-label="Alejar zoom"
                onClick={() => handleZoomChange(doc.zoom - 0.15)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomChange(1)}
                className="min-w-[48px] rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500"
              >
                {Math.round(doc.zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Acercar zoom"
                onClick={() => handleZoomChange(doc.zoom + 0.15)}
                className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="zen-reader-toggle"
            onClick={() => setZenMode(true)}
            title="Lectura inmersiva a pantalla completa"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Inmersivo</span>
          </button>
        </div>

        {/* Reading Themes + Protect Images */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
            {READER_THEMES.map((theme) => {
              const active = doc.readerTheme === theme;
              return (
                <button
                  key={theme}
                  type="button"
                  data-testid={`theme-${theme}`}
                  aria-pressed={active}
                  onClick={() => handleThemeSelect(theme)}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition sm:px-2.5 ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {THEME_LABELS[theme]}
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
            <input
              type="checkbox"
              data-testid="protect-images-toggle"
              checked={doc.protectImages}
              onChange={(e) => handleProtectImagesToggle(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-800 text-indigo-500 focus:ring-indigo-500"
            />
            <Shield className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Proteger imágenes</span>
          </label>

          <button
            type="button"
            onClick={() => setMobileAnnotationsOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 md:hidden"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-400" />
            <span>Anotar ({annotations.length})</span>
          </button>
        </div>
      </div>

      {/* Auto-saved reading progress bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Progreso de lectura guardado automáticamente</span>
          <span className="font-medium text-indigo-300">{progressPct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-sky-400 transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Annotation Tools Bar (always visible on md+, collapsible on mobile) */}
      <div
        className={`${
          mobileAnnotationsOpen ? 'flex' : 'hidden md:flex'
        } flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTool('select')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              activeTool === 'select'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>Navegar</span>
          </button>
          {ANNOTATION_TYPES.map((type) => {
            const Icon = TOOL_ICONS[type];
            const active = activeTool === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  setActiveTool(type);
                  setReadingMode('pdf');
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{ANNOTATION_TYPE_LABELS[type]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-400">Color:</span>
          {ANNOTATION_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Color de anotación ${color}`}
              onClick={() => setActiveColor(color)}
              style={{ backgroundColor: color }}
              className={`h-5 w-5 rounded-full border transition ${
                activeColor === color
                  ? 'scale-110 border-white ring-2 ring-indigo-400'
                  : 'border-slate-700'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Viewer + Annotations Sidebar */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">{renderReaderStage()}</div>

        {/* Annotations Side Panel (collapsible on mobile) */}
        <aside
          className={`${
            mobileAnnotationsOpen ? 'flex' : 'hidden md:flex'
          } flex-col space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 xl:col-span-4`}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Anotaciones ({annotations.length})</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="export-annotations-json-btn"
                onClick={() => void handleExport('json')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3 w-3" />
                JSON
              </button>
              <button
                type="button"
                data-testid="export-annotations-md-btn"
                onClick={() => void handleExport('markdown')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3 w-3" />
                MD
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleQuickAddAnnotation(e)} className="space-y-2">
            <input
              type="text"
              value={annotationText}
              onChange={(e) => setAnnotationText(e.target.value)}
              placeholder="Texto de la anotación (o dibuja en el PDF)..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                Añadir {ANNOTATION_TYPE_LABELS[activeTool === 'select' ? 'sticky' : activeTool]} en
                p.
                {currentPage}
              </span>
            </button>
          </form>

          <div className="max-h-[380px] flex-1 space-y-2 overflow-y-auto pr-1">
            {annotations.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-800 p-3 text-center text-xs text-slate-500">
                Sin anotaciones aún. Selecciona una herramienta y haz clic o arrastra sobre la
                página.
              </p>
            ) : (
              annotations.map((ann) => (
                <div
                  key={ann.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-slate-600"
                        style={{ backgroundColor: ann.color }}
                      />
                      <span className="font-medium text-slate-200">
                        {ANNOTATION_TYPE_LABELS[ann.type]}
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangePage(ann.pageNumber)}
                        className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300 hover:bg-indigo-500/30"
                      >
                        p.{ann.pageNumber}
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label="Eliminar anotación"
                      onClick={() => void onDeleteAnnotation(ann.id)}
                      className="text-slate-500 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {editingId === ann.id ? (
                    <div className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(ann.id)}
                        className="rounded bg-indigo-600 px-2 py-1 text-[11px] text-white"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1.5 flex items-start justify-between gap-2">
                      <p className="text-slate-300">{ann.content ?? '(Sin texto)'}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(ann.id);
                          setEditingText(ann.content ?? '');
                        }}
                        className="shrink-0 text-[11px] text-slate-400 hover:text-indigo-300"
                      >
                        Editar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <button
            type="button"
            data-testid="burn-annotations-btn"
            disabled={burning || annotations.length === 0}
            onClick={() => void handleBurn()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
          >
            <Flame className="h-3.5 w-3.5" />
            <span>{burning ? 'Quemando anotaciones...' : 'Quemar anotaciones en PDF'}</span>
          </button>
        </aside>
      </div>

      {/* Ergonomic sticky mobile bottom controls */}
      <div className="fixed right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2 rounded-2xl border border-slate-700/90 bg-slate-900/95 px-3 py-2 shadow-2xl backdrop-blur-md md:hidden">
        <button
          type="button"
          aria-label="Página anterior móvil"
          disabled={currentPage <= 1}
          onClick={() => handleStepPage(-1)}
          className="inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-white disabled:opacity-40"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <span className="text-xs font-semibold text-slate-100">
          {currentPage} / {doc.pageCount}
        </span>

        <button
          type="button"
          aria-label="Página siguiente móvil"
          disabled={currentPage >= doc.pageCount}
          onClick={() => handleStepPage(1)}
          className="inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-white disabled:opacity-40"
        >
          <ChevronRight className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'))}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-indigo-500/40 bg-indigo-500/20 px-2.5 text-xs font-semibold text-indigo-100"
        >
          {readingMode === 'pdf' ? (
            <>
              <AlignLeft className="h-3.5 w-3.5" />
              <span>Texto</span>
            </>
          ) : (
            <>
              <FileImage className="h-3.5 w-3.5" />
              <span>PDF</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setZenMode(true)}
          aria-label="Abrir lectura inmersiva móvil"
          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-indigo-600 text-white"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
