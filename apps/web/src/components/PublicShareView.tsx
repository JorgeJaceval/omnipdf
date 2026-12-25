import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, TouchEvent as ReactTouchEvent } from 'react';
import {
  AlertCircle,
  AlignLeft,
  BookOpen,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  Lock,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { OMNIPDF_APP_NAME } from '@omnipdf/shared';
import type { ReaderTheme } from '@omnipdf/shared';
import { api, ApiError, type ExtractedPageText, type PublicShareResponse } from '../lib/api';
import { ANNOTATION_TYPE_LABELS, getReaderThemePresentation } from '../lib/format';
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
import { useIsDesktopLayout } from '../lib/layout';
import { useReaderToolbarFit } from '../lib/readerToolbarFit';
import { MobileReaderBottomBar } from './MobileReaderBottomBar';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { ReaderContextDrawer } from './ReaderContextDrawer';
import { ReaderSettingsPanel } from './ReaderSettingsPanel';
import { ReflowArticleStage } from './ReflowArticleStage';
import type { ReadingMode } from './ReaderTab';

export interface PublicShareViewProps {
  token: string;
}

function isNarrowViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function PublicShareView({ token }: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [share, setShare] = useState<PublicShareResponse['share'] | null>(null);
  const [doc, setDoc] = useState<PublicShareResponse['document'] | null>(null);
  const [annotations, setAnnotations] = useState<PublicShareResponse['annotations']>([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [theme, setTheme] = useState<ReaderTheme>('light');
  const [protectImages, setProtectImages] = useState(false);

  const [readingMode, setReadingMode] = useState<ReadingMode>('pdf');
  const [fitWidth, setFitWidth] = useState<boolean>(() => isNarrowViewport());
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [typographyOpen, setTypographyOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [contextQuery, setContextQuery] = useState('');
  const [zenMode, setZenMode] = useState(false);
  const [zenControlsVisible, setZenControlsVisible] = useState(true);

  const [sharePages, setSharePages] = useState<ExtractedPageText[] | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const reflowTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const settingsToggleRef = useRef<HTMLButtonElement | null>(null);
  const desktopLayout = useIsDesktopLayout();
  const { toolbarRef, leftClusterRef, rightClusterRef, shortModeLabel, iconActionLabels } =
    useReaderToolbarFit(
      desktopLayout && Boolean(doc),
      `${doc?.title ?? 'share'}:${doc?.pageCount ?? 0}`,
    );
  const [jumpValue, setJumpValue] = useState('1');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    setSharePages(null);
    setTextError(null);

    api
      .getPublicShare(token)
      .then((res) => {
        if (cancelled) return;
        setShare(res.share);
        setDoc(res.document);
        setAnnotations(res.annotations);
        setCurrentPage(1);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
          setErrorMessage(
            err.message || 'Este enlace compartido ha sido revocado, ha expirado o no existe.',
          );
        } else {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'No se pudo cargar el enlace compartido. Puede estar revocado o expirado.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const needsTextData = (readingMode === 'reflow' || contextOpen) && share !== null && doc !== null;

  useEffect(() => {
    if (!needsTextData || sharePages !== null) {
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    setTextError(null);

    api
      .getPublicShareText(token)
      .then((res) => {
        if (!cancelled) {
          setSharePages(Array.isArray(res?.pages) ? res.pages : []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
            setShare(null);
            setDoc(null);
            setAnnotations([]);
            setSharePages(null);
            setContextOpen(false);
            setErrorMessage('Este enlace compartido ha sido revocado, ha expirado o no existe.');
          } else {
            setTextError(
              err instanceof Error ? err.message : 'No se pudo cargar texto para lectura fluida.',
            );
          }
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
  }, [needsTextData, sharePages, token]);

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

  const handleStepPage = useCallback(
    (delta: number) => {
      if (!doc) return;
      setCurrentPage((p) => Math.max(1, Math.min(doc.pageCount, p + delta)));
    },
    [doc],
  );

  useEffect(() => {
    setJumpValue(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (typographyOpen) {
          e.preventDefault();
          setTypographyOpen(false);
          settingsToggleRef.current?.focus();
        } else if (contextOpen) {
          setContextOpen(false);
        } else if (zenMode) {
          setZenMode(false);
        }
        return;
      }
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        isEditableEventTarget(e.target) ||
        (!prefs.keyboardShortcuts && e.key.length === 1)
      ) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault();
        handleStepPage(1);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault();
        handleStepPage(-1);
        return;
      }
      if (e.key === 'f') {
        e.preventDefault();
        setZenMode((prev) => {
          if (!prev) {
            setZenControlsVisible(true);
          }
          return !prev;
        });
        return;
      }
      if (e.key === 'r') {
        e.preventDefault();
        setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'));
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        if (readingMode === 'reflow') {
          updatePrefs({ fontSize: Math.min(MAX_REFLOW_FONT_SIZE, prefs.fontSize + 2) });
        } else {
          setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100));
        }
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        if (readingMode === 'reflow') {
          updatePrefs({ fontSize: Math.max(MIN_REFLOW_FONT_SIZE, prefs.fontSize - 2) });
        } else {
          setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100));
        }
        return;
      }
      if (e.key === 'h' && zenMode) {
        e.preventDefault();
        setZenControlsVisible((v) => !v);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    contextOpen,
    doc,
    handleStepPage,
    prefs.keyboardShortcuts,
    prefs.fontSize,
    readingMode,
    typographyOpen,
    updatePrefs,
    zenMode,
  ]);

  const resolvedPages = useMemo(() => {
    if (sharePages) {
      return sharePages;
    }
    return [];
  }, [sharePages]);

  const activePageText = sharePages
    ? (sharePages.find((p) => p.pageNumber === currentPage)?.text ?? '')
    : '';

  const fullDocumentText = useMemo(() => {
    if (sharePages) {
      return sharePages.map((p) => p.text).join('\n\n');
    }
    return '';
  }, [sharePages]);

  const documentContext = useMemo(
    () => extractDocumentContext(activePageText, fullDocumentText),
    [activePageText, fullDocumentText],
  );

  if (loading) {
    return (
      <main
        data-testid="public-share-view"
        className="flex min-h-screen items-center justify-center bg-[#f5f2eb] p-6 text-stone-700"
      >
        <p className="text-sm">Cargando documento compartido...</p>
      </main>
    );
  }

  if (errorMessage || !share || !doc) {
    return (
      <main
        data-testid="public-share-view"
        className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100"
      >
        <div
          data-testid="public-share-error"
          className="max-w-md space-y-4 rounded-2xl border border-rose-500/40 bg-slate-900 p-6 text-center shadow-xl"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-white">Enlace compartido no disponible</h1>
          <p className="text-sm text-slate-300">
            Este enlace compartido ha sido revocado, ha expirado o no existe.
          </p>
          {errorMessage && <p className="text-xs text-rose-300">{errorMessage}</p>}
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Ir a {OMNIPDF_APP_NAME}
          </a>
        </div>
      </main>
    );
  }

  const presentation = getReaderThemePresentation(theme, protectImages);
  const progressPct = Math.round((currentPage / Math.max(1, doc.pageCount)) * 100);
  const wordsRemaining = sharePages
    ? sharePages
        .filter((p) => p.pageNumber >= currentPage)
        .reduce((acc, p) => acc + countWords(p.text), 0)
    : 0;
  const etaMinutes = estimateReadingMinutes(wordsRemaining);
  const etaLabel = etaMinutes > 0 ? `~${etaMinutes} min · ${progressPct}%` : `${progressPct}%`;

  const fileUrl = api.getPublicShareFileUrl(token);
  const downloadUrl = api.getPublicShareFileUrl(token, { download: true });

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      reflowTouchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (t) {
      reflowTouchStartRef.current = { x: t.clientX, y: t.clientY };
    }
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (!reflowTouchStartRef.current) return;
    const t = e.changedTouches[0];
    const start = reflowTouchStartRef.current;
    reflowTouchStartRef.current = null;
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 60 && Math.abs(dy) <= 45) {
      handleStepPage(dx < 0 ? 1 : -1);
    }
  };

  const handleOpenLookup = (term: string) => {
    setContextQuery(term);
    setContextOpen(true);
    setTypographyOpen(false);
  };

  const renderViewerStage = (inZen = false) =>
    readingMode === 'reflow' ? (
      <ReflowArticleStage
        title={share.title ?? doc.title}
        currentPage={currentPage}
        pageCount={doc.pageCount}
        theme={theme}
        presentation={presentation}
        prefs={prefs}
        pageText={activePageText}
        glossaryEntries={documentContext.documentTerms}
        etaLabel={etaLabel}
        loading={textLoading}
        error={textError}
        onChangeFontSize={(nextSize) => updatePrefs({ fontSize: nextSize })}
        onSwitchToPdf={() => setReadingMode('pdf')}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onLookupTerm={handleOpenLookup}
        onStageClick={inZen ? () => setZenControlsVisible((v) => !v) : undefined}
      />
    ) : (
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
          zoom={zoom}
          theme={theme}
          protectImages={protectImages}
          annotations={share.allowAnnotations ? annotations : []}
          fitWidth={fitWidth}
          onSwipePrev={() => handleStepPage(-1)}
          onSwipeNext={() => handleStepPage(1)}
          readOnly
        />
      </div>
    );

  if (zenMode) {
    return (
      <main
        data-testid="public-share-view"
        className={`fixed inset-0 z-50 flex flex-col transition-colors ${presentation.zenBackdropClass}`}
      >
        <div data-testid="zen-reader-overlay" data-theme={theme} className="flex h-full flex-col">
          <div className={`h-0.5 w-full shrink-0 ${presentation.progressTrackClass}`}>
            <div
              className={`h-full transition-all duration-300 ${presentation.progressFillClass}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-4 sm:px-6">
            <div className="mx-auto max-w-4xl space-y-3">
              {typographyOpen && (
                <ReaderSettingsPanel
                  open={typographyOpen}
                  presentation={presentation}
                  readingMode={readingMode}
                  theme={theme}
                  protectImages={protectImages}
                  fitWidth={fitWidth}
                  zoom={zoom}
                  zoomMin={0.5}
                  zoomMax={3}
                  currentPage={currentPage}
                  pageCount={doc.pageCount}
                  jumpValue={jumpValue}
                  prefs={prefs}
                  onThemeSelect={setTheme}
                  onProtectImagesToggle={setProtectImages}
                  onFitWidthToggle={() => setFitWidth((v) => !v)}
                  onZoomChange={setZoom}
                  onJumpValueChange={setJumpValue}
                  onJumpSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    const parsed = Number.parseInt(jumpValue, 10);
                    if (Number.isInteger(parsed)) {
                      setCurrentPage(Math.max(1, Math.min(doc.pageCount, parsed)));
                    }
                  }}
                  onChangeFontSize={(nextSize) => updatePrefs({ fontSize: nextSize })}
                  onUpdatePrefs={updatePrefs}
                  onResetPrefs={resetPrefs}
                  onClose={() => {
                    setTypographyOpen(false);
                    settingsToggleRef.current?.focus();
                  }}
                  onDismiss={() => setTypographyOpen(false)}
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
                  onJumpToPage={(p) => setCurrentPage(p)}
                  onClose={() => setContextOpen(false)}
                  presentation={presentation}
                />
              )}

              {renderViewerStage(true)}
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
                    ref={settingsToggleRef}
                    type="button"
                    data-testid="reader-typography-toggle"
                    aria-haspopup="dialog"
                    aria-expanded={typographyOpen}
                    aria-label="Ajustes de lectura"
                    onClick={() => {
                      setTypographyOpen((v) => !v);
                      setContextOpen(false);
                    }}
                    className={`inline-flex min-h-[40px] items-center rounded-lg border px-2.5 text-xs font-semibold ${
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
                onClick={() => setZenControlsVisible(true)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium shadow-lg ${presentation.popoverClass}`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Controles (h)</span>
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      data-testid="public-share-view"
      className={`min-h-screen transition-colors ${presentation.shellClass}`}
    >
      {/* Ultra-thin reading progress */}
      <div className={`h-0.5 w-full ${presentation.progressTrackClass}`}>
        <div
          className={`h-full transition-all duration-300 ${presentation.progressFillClass}`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Read-only public header */}
      <header className={`border-b px-4 py-3 ${presentation.chromeClass}`}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              aria-label={`Ir a ${OMNIPDF_APP_NAME}`}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${presentation.accentClass}`}
            >
              <BookOpen className="h-4 w-4" />
            </a>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold">{share.title ?? doc.title}</h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${presentation.subtleSurfaceClass}`}
                >
                  <Lock className="h-3 w-3 opacity-80" />
                  Solo lectura
                </span>
              </div>
              <p className={`text-xs ${presentation.mutedTextClass}`}>{doc.pageCount} página(s)</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {share.allowDownload ? (
              <a
                href={downloadUrl}
                data-testid="public-share-download-btn"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${presentation.accentClass}`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar PDF</span>
              </a>
            ) : (
              <span
                className={`rounded-lg border px-3 py-1.5 text-xs ${presentation.subtleSurfaceClass} ${presentation.mutedTextClass}`}
              >
                Descarga deshabilitada
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-4 p-3 pb-20 sm:p-5 lg:pb-5">
        {/* Local-only minimalist reader toolbar */}
        <div
          ref={toolbarRef}
          data-testid="reader-toolbar"
          className={`flex flex-nowrap items-center justify-between gap-1.5 overflow-x-auto rounded-xl border p-1.5 sm:px-3.5 ${presentation.chromeClass}`}
        >
          {desktopLayout && (
            <div ref={leftClusterRef} className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={currentPage <= 1}
                onClick={() => handleStepPage(-1)}
                className={`rounded-lg border p-1.5 disabled:opacity-40 ${presentation.controlClass}`}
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
                aria-label="Página siguiente"
                disabled={currentPage >= doc.pageCount}
                onClick={() => handleStepPage(1)}
                className={`rounded-lg border p-1.5 disabled:opacity-40 ${presentation.controlClass}`}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {!desktopLayout && (
            <span data-testid="reader-page-indicator" className="sr-only">
              Página {currentPage} / {doc.pageCount}
            </span>
          )}

          <div
            ref={rightClusterRef}
            className="ml-auto flex shrink-0 flex-nowrap items-center justify-end gap-1"
          >
            <div className={`inline-flex rounded-lg border p-0.5 ${presentation.borderClass}`}>
              <button
                type="button"
                data-testid="reader-mode-pdf"
                aria-pressed={readingMode === 'pdf'}
                onClick={() => setReadingMode('pdf')}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition lg:min-h-0 ${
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
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition lg:min-h-0 ${
                  readingMode === 'reflow' ? presentation.accentClass : 'hover:bg-current/10'
                }`}
              >
                <AlignLeft className="h-3.5 w-3.5" />
                <span>{desktopLayout && !shortModeLabel ? 'Texto cómodo' : 'Texto'}</span>
              </button>
            </div>

            <button
              ref={settingsToggleRef}
              type="button"
              data-testid="reader-typography-toggle"
              aria-haspopup="dialog"
              aria-expanded={typographyOpen}
              aria-label="Ajustes de lectura"
              onClick={() => {
                setTypographyOpen((v) => !v);
                setContextOpen(false);
              }}
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border px-2.5 py-1 text-xs font-semibold lg:min-h-0 lg:min-w-0 ${
                typographyOpen ? presentation.accentClass : presentation.controlClass
              }`}
            >
              Aa
            </button>

            <button
              type="button"
              data-testid="reader-context-toggle"
              aria-label="Contexto"
              title="Contexto"
              onClick={() => {
                setContextOpen((v) => !v);
                setTypographyOpen(false);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium lg:min-h-0 ${
                contextOpen ? presentation.accentClass : presentation.controlClass
              }`}
            >
              <BookOpenCheck className="h-3.5 w-3.5" />
              <span className={iconActionLabels ? 'sr-only' : 'hidden sm:inline'}>Contexto</span>
            </button>

            <button
              type="button"
              data-testid="zen-reader-toggle"
              aria-label="Inmersivo"
              title="Inmersivo"
              onClick={() => {
                setZenControlsVisible(true);
                setZenMode(true);
              }}
              className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium lg:min-h-0 ${presentation.controlClass}`}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className={iconActionLabels ? 'sr-only' : 'hidden sm:inline'}>Inmersivo</span>
            </button>
          </div>
        </div>

        {typographyOpen && (
          <ReaderSettingsPanel
            open={typographyOpen}
            presentation={presentation}
            readingMode={readingMode}
            theme={theme}
            protectImages={protectImages}
            fitWidth={fitWidth}
            zoom={zoom}
            zoomMin={0.5}
            zoomMax={3}
            currentPage={currentPage}
            pageCount={doc.pageCount}
            jumpValue={jumpValue}
            prefs={prefs}
            onThemeSelect={setTheme}
            onProtectImagesToggle={setProtectImages}
            onFitWidthToggle={() => setFitWidth((v) => !v)}
            onZoomChange={setZoom}
            onJumpValueChange={setJumpValue}
            onJumpSubmit={(e: FormEvent) => {
              e.preventDefault();
              const parsed = Number.parseInt(jumpValue, 10);
              if (Number.isInteger(parsed)) {
                setCurrentPage(Math.max(1, Math.min(doc.pageCount, parsed)));
              }
            }}
            onChangeFontSize={(nextSize) => updatePrefs({ fontSize: nextSize })}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={resetPrefs}
            onClose={() => {
              setTypographyOpen(false);
              settingsToggleRef.current?.focus();
            }}
            onDismiss={() => setTypographyOpen(false)}
          />
        )}

        <ReaderContextDrawer
          open={contextOpen}
          pageNumber={currentPage}
          pageText={activePageText}
          fullText={fullDocumentText}
          pages={resolvedPages}
          searchQuery={contextQuery}
          onSearchQueryChange={setContextQuery}
          onJumpToPage={(p) => setCurrentPage(p)}
          onClose={() => setContextOpen(false)}
          presentation={presentation}
        />

        {/* Viewer + optional read-only annotations below */}
        <div className="mx-auto w-full max-w-4xl space-y-4">
          {renderViewerStage(false)}

          {share.allowAnnotations && (
            <aside
              data-testid="public-share-annotations"
              className={`space-y-3 rounded-xl border p-4 ${presentation.chromeClass}`}
            >
              <h2 className="text-sm font-semibold">
                Anotaciones compartidas ({annotations.length})
              </h2>
              {annotations.length === 0 ? (
                <p className={`text-xs ${presentation.mutedTextClass}`}>
                  Este documento no tiene anotaciones.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {annotations.map((ann) => (
                    <div
                      key={ann.id}
                      className={`rounded-lg border p-2.5 text-xs ${presentation.subtleSurfaceClass}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{ANNOTATION_TYPE_LABELS[ann.type]}</span>
                        <button
                          type="button"
                          onClick={() => setCurrentPage(ann.pageNumber)}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${presentation.controlClass}`}
                        >
                          p.{ann.pageNumber}
                        </button>
                      </div>
                      {ann.content && <p className="mt-1">{ann.content}</p>}
                    </div>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      <MobileReaderBottomBar
        currentPage={currentPage}
        pageCount={doc.pageCount}
        readingMode={readingMode}
        presentation={presentation}
        onPrev={() => handleStepPage(-1)}
        onNext={() => handleStepPage(1)}
        onToggleMode={() => setReadingMode((m) => (m === 'pdf' ? 'reflow' : 'pdf'))}
        onOpenZen={() => {
          setZenControlsVisible(true);
          setZenMode(true);
        }}
      />
    </main>
  );
}
