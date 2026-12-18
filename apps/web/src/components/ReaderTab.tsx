import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, TouchEvent as ReactTouchEvent } from 'react';
import {
  AlignLeft,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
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
import { extractDocumentContext } from '../lib/glossary';
import {
  countWords,
  DEFAULT_READER_PREFERENCES,
  estimateReadingMinutes,
  isEditableEventTarget,
  loadReaderPreferences,
  MAX_REFLOW_FONT_SIZE,
  MIN_REFLOW_FONT_SIZE,
  saveReaderPreferences,
  type ReaderPreferences,
} from '../lib/reader';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { ReaderContextDrawer } from './ReaderContextDrawer';
import { ReaderTypographyPopover } from './ReaderTypographyPopover';
import { ReflowArticleStage } from './ReflowArticleStage';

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

  // Minimalist & comfortable reading state
  const [readingMode, setReadingMode] = useState<ReadingMode>(initialReadingMode);
  const [fitWidth, setFitWidth] = useState<boolean>(() => isNarrowViewport());
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [typographyOpen, setTypographyOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextQuery, setContextQuery] = useState('');
  const [zenMode, setZenMode] = useState(false);
  const [zenControlsVisible, setZenControlsVisible] = useState(true);
  // null = auto (open below canvas on md+ in PDF mode; hidden on mobile & reflow)
  const [annotationsOverride, setAnnotationsOverride] = useState<boolean | null>(null);

  const [textPages, setTextPages] = useState<ExtractedPageText[] | null>(null);
  const [textCacheKey, setTextCacheKey] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const reflowTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setReadingMode(initialReadingMode);
    setAnnotationsOverride(null);
    setActiveTool('select');
    setZenMode(false);
    setZenControlsVisible(true);
    setTypographyOpen(false);
    setContextOpen(false);
    setContextQuery('');
  }, [initialReadingMode, doc.id]);

  useEffect(() => {
    setJumpValue(String(currentPage));
  }, [currentPage]);

  const currentCacheKey = `${doc.id}:${fileUrl}`;
  const needsTextData = readingMode === 'reflow' || contextOpen;

  useEffect(() => {
    if (!needsTextData) {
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
          setTextPages(Array.isArray(res?.pages) ? res.pages : []);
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
  }, [needsTextData, doc.id, currentCacheKey, textCacheKey, textPages]);

  const updatePrefs = useCallback((patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPreferences(next);
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    const next = { ...DEFAULT_READER_PREFERENCES };
    saveReaderPreferences(next);
    setPrefs(next);
  }, []);

  const progressPct = Math.round((currentPage / Math.max(1, doc.pageCount)) * 100);
  const presentation = getReaderThemePresentation(doc.readerTheme, doc.protectImages);

  const handleStepPage = useCallback(
    (delta: number) => {
      const next = Math.max(1, Math.min(doc.pageCount, currentPage + delta));
      if (next !== currentPage) {
        onChangePage(next);
      }
    },
    [currentPage, doc.pageCount, onChangePage],
  );

  const handleZoomChange = useCallback(
    (nextZoom: number) => {
      const clamped = Math.round(Math.max(0.25, Math.min(5, nextZoom)) * 100) / 100;
      void onUpdateDocument({ zoom: clamped });
    },
    [onUpdateDocument],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isEditableEventTarget(e.target)) {
        return;
      }

      // PageUp/PageDown retain their native scrolling behavior in both reading modes.
      if (e.key === 'ArrowRight' || (prefs.keyboardShortcuts && e.key.toLowerCase() === 'j')) {
        e.preventDefault();
        handleStepPage(1);
        return;
      }
      if (e.key === 'ArrowLeft' || (prefs.keyboardShortcuts && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        handleStepPage(-1);
        return;
      }
      if (prefs.keyboardShortcuts && e.key === 'f') {
        e.preventDefault();
        setZenMode((prev) => {
          if (!prev) {
            setZenControlsVisible(true);
          }
          return !prev;
        });
        return;
      }
      if (prefs.keyboardShortcuts && e.key === 'r') {
        e.preventDefault();
        setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'));
        return;
      }
      if (prefs.keyboardShortcuts && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        if (readingMode === 'reflow') {
          updatePrefs({ fontSize: Math.min(MAX_REFLOW_FONT_SIZE, prefs.fontSize + 2) });
        } else {
          handleZoomChange(doc.zoom + 0.15);
        }
        return;
      }
      if (prefs.keyboardShortcuts && e.key === '-') {
        e.preventDefault();
        if (readingMode === 'reflow') {
          updatePrefs({ fontSize: Math.max(MIN_REFLOW_FONT_SIZE, prefs.fontSize - 2) });
        } else {
          handleZoomChange(doc.zoom - 0.15);
        }
        return;
      }
      if (prefs.keyboardShortcuts && e.key === 'h' && zenMode) {
        e.preventDefault();
        setZenControlsVisible((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (typographyOpen) {
          setTypographyOpen(false);
        } else if (contextOpen) {
          setContextOpen(false);
        } else if (zenMode) {
          setZenMode(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    contextOpen,
    doc.zoom,
    handleStepPage,
    handleZoomChange,
    prefs.fontSize,
    prefs.keyboardShortcuts,
    readingMode,
    typographyOpen,
    updatePrefs,
    zenMode,
  ]);

  const handleJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(jumpValue, 10);
    if (Number.isInteger(parsed)) {
      const clamped = Math.max(1, Math.min(doc.pageCount, parsed));
      onChangePage(clamped);
    }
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

  const hasFreshText = textCacheKey === currentCacheKey && textPages !== null;
  const resolvedPages: ExtractedPageText[] = useMemo(() => {
    if (hasFreshText && textPages) {
      return textPages;
    }
    return doc.extractedText ? [{ pageNumber: 1, text: doc.extractedText }] : [];
  }, [hasFreshText, textPages, doc.extractedText]);

  const activePageText = hasFreshText
    ? (textPages?.find((p) => p.pageNumber === currentPage)?.text ?? '')
    : currentPage === 1
      ? (doc.extractedText ?? '')
      : '';

  const fullDocumentText = useMemo(() => {
    if (hasFreshText && textPages) {
      return textPages.map((p) => p.text).join('\n\n');
    }
    return doc.extractedText ?? '';
  }, [hasFreshText, textPages, doc.extractedText]);

  const remainingMinutes = useMemo(() => {
    if (hasFreshText && textPages && textPages.length > 0) {
      const remWords = textPages
        .filter((p) => p.pageNumber >= currentPage)
        .reduce((acc, p) => acc + countWords(p.text), 0);
      if (remWords > 0) {
        return estimateReadingMinutes(remWords);
      }
    }
    const fallbackWords = countWords(doc.extractedText ?? '');
    if (fallbackWords <= 0) {
      return 0;
    }
    const ratio = (doc.pageCount - currentPage + 1) / Math.max(1, doc.pageCount);
    return estimateReadingMinutes(Math.max(1, Math.round(fallbackWords * ratio)));
  }, [hasFreshText, textPages, currentPage, doc.extractedText, doc.pageCount]);

  const etaLabel =
    remainingMinutes > 0 ? `~${remainingMinutes} min · ${progressPct}%` : `${progressPct}%`;

  const documentContext = useMemo(
    () => extractDocumentContext(activePageText, fullDocumentText),
    [activePageText, fullDocumentText],
  );

  const handleOpenContextLookup = (term: string) => {
    setContextQuery(term);
    setContextOpen(true);
    setTypographyOpen(false);
  };

  const handleToggleAnnotationsDock = () => {
    setAnnotationsOverride((prev) => {
      if (prev === null) {
        const autoVisibleNow = !isNarrowViewport() && readingMode === 'pdf';
        return !autoVisibleNow;
      }
      return !prev;
    });
  };

  const annotationsClass =
    annotationsOverride === true
      ? 'block'
      : annotationsOverride === false
        ? 'hidden'
        : readingMode === 'pdf'
          ? 'hidden md:block'
          : 'hidden';

  const renderReaderStage = (inZen = false) => {
    if (readingMode === 'reflow') {
      return (
        <ReflowArticleStage
          title={doc.title}
          currentPage={currentPage}
          pageCount={doc.pageCount}
          theme={doc.readerTheme}
          presentation={presentation}
          prefs={prefs}
          pageText={activePageText}
          glossaryEntries={documentContext.documentTerms}
          etaLabel={etaLabel}
          loading={textLoading}
          error={textError}
          onChangeFontSize={(nextSize) => updatePrefs({ fontSize: nextSize })}
          onSwitchToPdf={() => setReadingMode('pdf')}
          onTouchStart={handleReflowTouchStart}
          onTouchEnd={handleReflowTouchEnd}
          onLookupTerm={handleOpenContextLookup}
          onStageClick={inZen ? () => setZenControlsVisible((v) => !v) : undefined}
        />
      );
    }

    return (
      <div
        onClick={(e) => {
          if (!inZen) return;
          const target = e.target as HTMLElement | null;
          if (target?.closest('button, a, input, select, textarea, label')) {
            return;
          }
          setZenControlsVisible((v) => !v);
        }}
      >
        <PdfCanvasViewer
          fileUrl={fileUrl}
          pageNumber={currentPage}
          totalPages={doc.pageCount}
          zoom={doc.zoom}
          theme={doc.readerTheme}
          protectImages={doc.protectImages}
          annotations={annotations}
          key={fileUrl}
          activeTool={inZen ? 'select' : activeTool}
          readOnly={inZen}
          activeColor={activeColor}
          annotationText={annotationText}
          fitWidth={fitWidth}
          onSwipePrev={() => handleStepPage(-1)}
          onSwipeNext={() => handleStepPage(1)}
          onCreateAnnotation={onCreateAnnotation}
        />
      </div>
    );
  };

  if (zenMode) {
    return (
      <div
        data-testid="zen-reader-overlay"
        data-theme={doc.readerTheme}
        className={`fixed inset-0 z-50 flex flex-col transition-colors ${presentation.zenBackdropClass}`}
      >
        {/* Ultra-thin top progress line */}
        <div className={`h-0.5 w-full shrink-0 ${presentation.progressTrackClass}`}>
          <div
            className={`h-full transition-all duration-300 ${presentation.progressFillClass}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-4 sm:px-6">
          <div className="mx-auto max-w-4xl space-y-3">
            {typographyOpen && (
              <ReaderTypographyPopover
                open={typographyOpen}
                prefs={prefs}
                presentation={presentation}
                onUpdatePrefs={updatePrefs}
                onResetPrefs={resetPrefs}
                onClose={() => setTypographyOpen(false)}
              />
            )}

            {contextOpen && (
              <ReaderContextDrawer
                open={contextOpen}
                pageNumber={currentPage}
                pageText={activePageText}
                fullText={fullDocumentText}
                pages={resolvedPages}
                searchQuery={contextQuery}
                onSearchQueryChange={setContextQuery}
                onJumpToPage={onChangePage}
                onClose={() => setContextOpen(false)}
                presentation={presentation}
              />
            )}

            {renderReaderStage(true)}
          </div>
        </div>

        {zenControlsVisible ? (
          <div className={`border-t px-3 py-2.5 backdrop-blur-md ${presentation.chromeClass}`}>
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Página anterior en modo inmersivo"
                  disabled={currentPage <= 1}
                  onClick={() => handleStepPage(-1)}
                  className={`inline-flex min-h-[38px] items-center justify-center rounded-lg border px-2.5 disabled:opacity-40 ${presentation.controlClass}`}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span
                  data-testid="reader-page-indicator"
                  className="min-w-[92px] text-center text-xs font-semibold"
                >
                  Página {currentPage} / {doc.pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Página siguiente en modo inmersivo"
                  disabled={currentPage >= doc.pageCount}
                  onClick={() => handleStepPage(1)}
                  className={`inline-flex min-h-[38px] items-center justify-center rounded-lg border px-2.5 disabled:opacity-40 ${presentation.controlClass}`}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'))}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-medium ${presentation.controlClass}`}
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
                  onClick={() => {
                    const idx = READER_THEMES.indexOf(doc.readerTheme);
                    const next = READER_THEMES[(idx + 1) % READER_THEMES.length] ?? 'light';
                    handleThemeSelect(next);
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium ${presentation.controlClass}`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full border ${presentation.swatchClass}`} />
                  <span>{THEME_LABELS[doc.readerTheme]}</span>
                </button>

                <button
                  type="button"
                  data-testid="reader-typography-toggle"
                  onClick={() => {
                    setTypographyOpen((v) => !v);
                    setContextOpen(false);
                  }}
                  className={`inline-flex min-h-[36px] items-center rounded-lg border px-2.5 text-xs font-semibold ${
                    typographyOpen ? presentation.accentClass : presentation.controlClass
                  }`}
                >
                  Aa
                </button>

                <button
                  type="button"
                  data-testid="reader-context-toggle"
                  onClick={() => {
                    setContextOpen((v) => !v);
                    setTypographyOpen(false);
                  }}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-medium ${
                    contextOpen ? presentation.accentClass : presentation.controlClass
                  }`}
                >
                  <BookOpenCheck className="h-3.5 w-3.5" />
                  <span>Contexto</span>
                </button>

                <button
                  type="button"
                  data-testid="zen-reader-toggle"
                  onClick={() => setZenMode(false)}
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs font-semibold ${presentation.accentClass}`}
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Salir</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="fixed right-3 bottom-3 z-50">
            <button
              type="button"
              data-testid="zen-show-controls-btn"
              onClick={() => setZenControlsVisible(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium opacity-85 shadow-lg backdrop-blur-md transition hover:opacity-100 ${presentation.popoverClass}`}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Controles (h)</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-3 pb-16 md:space-y-4 md:pb-6">
      {/* Ultra-thin calm top reading progress bar */}
      <div
        aria-label={`Progreso de lectura ${progressPct}%`}
        className={`h-0.5 w-full overflow-hidden rounded-full ${presentation.progressTrackClass}`}
      >
        <div
          className={`h-full transition-all duration-300 ${presentation.progressFillClass}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Minimalist Single-Level Reader Control Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 transition-colors sm:px-3.5 sm:py-2.5 ${presentation.chromeClass}`}
      >
        {/* Page controls + ETA */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Página anterior"
            disabled={currentPage <= 1}
            onClick={() => handleStepPage(-1)}
            className={`rounded-lg border p-1.5 transition disabled:opacity-40 ${presentation.controlClass}`}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span
            data-testid="reader-page-indicator"
            className="min-w-[92px] text-center text-xs font-semibold sm:min-w-[100px]"
          >
            Página {currentPage} / {doc.pageCount}
          </span>

          <button
            type="button"
            aria-label="Página siguiente"
            disabled={currentPage >= doc.pageCount}
            onClick={() => handleStepPage(1)}
            className={`rounded-lg border p-1.5 transition disabled:opacity-40 ${presentation.controlClass}`}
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
              className={`w-12 rounded-md border px-1.5 py-1 text-center text-xs focus:outline-none sm:w-14 ${presentation.inputClass}`}
            />
            <button
              type="submit"
              className={`rounded-md border px-2 py-1 text-xs font-medium transition ${presentation.controlClass}`}
            >
              Ir
            </button>
          </form>

          <span
            data-testid="reader-eta"
            className={`hidden px-1.5 text-[11px] font-medium sm:inline ${presentation.mutedTextClass}`}
          >
            {etaLabel}
          </span>
        </div>

        {/* Reading Mode (PDF vs Texto cómodo) + Fit-Width/Zoom + Aa + Contexto + Zen */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className={`inline-flex rounded-lg border p-0.5 ${presentation.borderClass}`}>
            <button
              type="button"
              data-testid="reader-mode-pdf"
              aria-pressed={readingMode === 'pdf'}
              onClick={() => setReadingMode('pdf')}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                readingMode === 'pdf' ? presentation.accentClass : 'hover:bg-current/10'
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
                readingMode === 'reflow' ? presentation.accentClass : 'hover:bg-current/10'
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
                  fitWidth ? presentation.accentClass : presentation.controlClass
                }`}
              >
                Ajustar ancho
              </button>

              <button
                type="button"
                aria-label="Alejar zoom"
                onClick={() => handleZoomChange(doc.zoom - 0.15)}
                className={`rounded-lg border p-1.5 transition ${presentation.controlClass}`}
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleZoomChange(1)}
                className={`min-w-[46px] rounded-lg border px-1.5 py-1 text-xs font-medium transition ${presentation.controlClass}`}
              >
                {Math.round(doc.zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Acercar zoom"
                onClick={() => handleZoomChange(doc.zoom + 0.15)}
                className={`rounded-lg border p-1.5 transition ${presentation.controlClass}`}
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="reader-typography-toggle"
            aria-expanded={typographyOpen}
            onClick={() => {
              setTypographyOpen((v) => !v);
              setContextOpen(false);
            }}
            title="Tipografía, interlineado y ancho de lectura"
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              typographyOpen ? presentation.accentClass : presentation.controlClass
            }`}
          >
            Aa
          </button>

          <button
            type="button"
            data-testid="reader-context-toggle"
            aria-expanded={contextOpen}
            onClick={() => {
              setContextOpen((v) => !v);
              setTypographyOpen(false);
            }}
            title="Explicar términos técnicos y contexto en lenguaje claro"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              contextOpen ? presentation.accentClass : presentation.controlClass
            }`}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            <span>Contexto</span>
          </button>

          <button
            type="button"
            data-testid="zen-reader-toggle"
            onClick={() => {
              setZenControlsVisible(true);
              setZenMode(true);
            }}
            title="Lectura inmersiva a pantalla completa (f)"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${presentation.controlClass}`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Inmersivo</span>
          </button>
        </div>

        {/* Themes + Protect Images + Collapsible Annotations Trigger */}
        <div className="flex flex-wrap items-center gap-2">
          <div className={`inline-flex rounded-lg border p-0.5 ${presentation.borderClass}`}>
            {READER_THEMES.map((theme) => {
              const active = doc.readerTheme === theme;
              const swatch = getReaderThemePresentation(theme, doc.protectImages).swatchClass;
              return (
                <button
                  key={theme}
                  type="button"
                  data-testid={`theme-${theme}`}
                  aria-pressed={active}
                  onClick={() => handleThemeSelect(theme)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition sm:px-2.5 ${
                    active ? presentation.accentClass : 'hover:bg-current/10'
                  }`}
                >
                  <span
                    className={`hidden h-2 w-2 rounded-full border sm:inline-block ${swatch}`}
                  />
                  <span>{THEME_LABELS[theme]}</span>
                </button>
              );
            })}
          </div>

          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${presentation.controlClass}`}
          >
            <input
              type="checkbox"
              data-testid="protect-images-toggle"
              checked={doc.protectImages}
              onChange={(e) => handleProtectImagesToggle(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-emerald-600"
            />
            <Shield className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            <span>Proteger imágenes</span>
          </label>

          <button
            type="button"
            data-testid="annotations-drawer-toggle"
            onClick={handleToggleAnnotationsDock}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${presentation.controlClass}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 opacity-80" />
            <span>Anotar ({annotations.length})</span>
          </button>
        </div>
      </div>

      {/* Typography Popover ("Aa") */}
      {typographyOpen && (
        <div className="mx-auto max-w-4xl">
          <ReaderTypographyPopover
            open={typographyOpen}
            prefs={prefs}
            presentation={presentation}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={resetPrefs}
            onClose={() => setTypographyOpen(false)}
          />
        </div>
      )}

      {/* Local Context & Glossary Drawer */}
      <ReaderContextDrawer
        open={contextOpen}
        pageNumber={currentPage}
        pageText={activePageText}
        fullText={fullDocumentText}
        pages={resolvedPages}
        searchQuery={contextQuery}
        onSearchQueryChange={setContextQuery}
        onJumpToPage={onChangePage}
        onClose={() => setContextOpen(false)}
        presentation={presentation}
      />

      {/* Centered Full-Width Protagonist Reading Surface */}
      <div className="mx-auto w-full max-w-4xl space-y-3">
        {renderReaderStage(false)}

        {/* Quiet Bottom Scrubber Footer */}
        <div
          className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-xs ${presentation.chromeClass}`}
        >
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => handleStepPage(-1)}
            className={`rounded-md border px-2.5 py-1 font-medium transition disabled:opacity-40 ${presentation.controlClass}`}
          >
            ← Anterior
          </button>

          <input
            type="range"
            aria-label="Progreso de página"
            min={1}
            max={Math.max(1, doc.pageCount)}
            value={currentPage}
            onChange={(e) => onChangePage(Number.parseInt(e.target.value, 10))}
            className="h-1.5 flex-1 cursor-pointer accent-emerald-600"
          />

          <span className={`min-w-[56px] text-center font-medium ${presentation.mutedTextClass}`}>
            {currentPage} / {doc.pageCount}
          </span>

          <button
            type="button"
            disabled={currentPage >= doc.pageCount}
            onClick={() => handleStepPage(1)}
            className={`rounded-md border px-2.5 py-1 font-medium transition disabled:opacity-40 ${presentation.controlClass}`}
          >
            Siguiente →
          </button>
        </div>
      </div>

      {/* Discreet Annotations Dock Below the Canvas */}
      <section
        data-testid="annotations-dock"
        aria-label="Anotaciones del documento"
        className={`${annotationsClass} mx-auto w-full max-w-4xl space-y-3 rounded-xl border p-3.5 ${presentation.chromeClass}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 pb-2.5">
          <h2 className="text-sm font-semibold">Anotaciones ({annotations.length})</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="export-annotations-json-btn"
              onClick={() => void handleExport('json')}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${presentation.controlClass}`}
            >
              <Download className="h-3 w-3" />
              JSON
            </button>
            <button
              type="button"
              data-testid="export-annotations-md-btn"
              onClick={() => void handleExport('markdown')}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${presentation.controlClass}`}
            >
              <Download className="h-3 w-3" />
              MD
            </button>
            <button
              type="button"
              data-testid="burn-annotations-btn"
              disabled={burning || annotations.length === 0}
              onClick={() => void handleBurn()}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-600 transition hover:bg-amber-500/25 disabled:opacity-40 dark:text-amber-300"
            >
              <Flame className="h-3 w-3" />
              <span>{burning ? 'Quemando anotaciones...' : 'Quemar anotaciones en PDF'}</span>
            </button>
          </div>
        </div>

        {/* Drawing tools + palette */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTool('select')}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                activeTool === 'select' ? presentation.accentClass : presentation.controlClass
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
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                    active ? presentation.accentClass : presentation.controlClass
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{ANNOTATION_TYPE_LABELS[type]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <span className={`text-[11px] ${presentation.mutedTextClass}`}>Color:</span>
            {ANNOTATION_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Color de anotación ${color}`}
                onClick={() => setActiveColor(color)}
                style={{ backgroundColor: color }}
                className={`h-5 w-5 rounded-full border transition ${
                  activeColor === color
                    ? 'scale-110 border-white ring-2 ring-emerald-500'
                    : 'border-slate-500/50'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Add form + list */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <form
            onSubmit={(e) => void handleQuickAddAnnotation(e)}
            className="space-y-2 md:col-span-5"
          >
            <input
              type="text"
              value={annotationText}
              onChange={(e) => setAnnotationText(e.target.value)}
              placeholder="Texto de la anotación (o dibuja en el PDF)..."
              className={`w-full rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none ${presentation.inputClass}`}
            />
            <button
              type="submit"
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${presentation.accentClass}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                Añadir {ANNOTATION_TYPE_LABELS[activeTool === 'select' ? 'sticky' : activeTool]} en
                p.
                {currentPage}
              </span>
            </button>
          </form>

          <div className="max-h-[240px] space-y-2 overflow-y-auto pr-1 md:col-span-7">
            {annotations.length === 0 ? (
              <p
                className={`rounded-lg border border-dashed p-3 text-center text-xs ${presentation.mutedTextClass} ${presentation.borderClass}`}
              >
                Sin anotaciones aún. Selecciona una herramienta y haz clic o arrastra sobre la
                página.
              </p>
            ) : (
              annotations.map((ann) => (
                <div
                  key={ann.id}
                  className={`rounded-lg border p-2.5 text-xs ${presentation.subtleSurfaceClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-slate-600"
                        style={{ backgroundColor: ann.color }}
                      />
                      <span className="font-medium">{ANNOTATION_TYPE_LABELS[ann.type]}</span>
                      <button
                        type="button"
                        onClick={() => onChangePage(ann.pageNumber)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${presentation.controlClass}`}
                      >
                        p.{ann.pageNumber}
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label="Eliminar anotación"
                      onClick={() => void onDeleteAnnotation(ann.id)}
                      className={`hover:text-rose-500 ${presentation.mutedTextClass}`}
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
                        className={`min-w-0 flex-1 rounded border px-2 py-1 text-xs focus:outline-none ${presentation.inputClass}`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(ann.id)}
                        className={`rounded px-2 py-1 text-[11px] font-semibold ${presentation.accentClass}`}
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1.5 flex items-start justify-between gap-2">
                      <p>{ann.content ?? '(Sin texto)'}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(ann.id);
                          setEditingText(ann.content ?? '');
                        }}
                        className={`shrink-0 text-[11px] underline-offset-2 hover:underline ${presentation.mutedTextClass}`}
                      >
                        Editar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Ergonomic sticky mobile bottom controls */}
      <div
        className={`fixed right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 shadow-2xl backdrop-blur-md md:hidden ${presentation.chromeClass}`}
      >
        <button
          type="button"
          aria-label="Página anterior móvil"
          disabled={currentPage <= 1}
          onClick={() => handleStepPage(-1)}
          className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl border disabled:opacity-40 ${presentation.controlClass}`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <span className="text-xs font-semibold">
          {currentPage} / {doc.pageCount}
        </span>

        <button
          type="button"
          aria-label="Página siguiente móvil"
          disabled={currentPage >= doc.pageCount}
          onClick={() => handleStepPage(1)}
          className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl border disabled:opacity-40 ${presentation.controlClass}`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'))}
          className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${presentation.controlClass}`}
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
          onClick={() => {
            setZenControlsVisible(true);
            setZenMode(true);
          }}
          aria-label="Abrir lectura inmersiva móvil"
          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl ${presentation.accentClass}`}
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
