import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Highlighter,
  MousePointer2,
  PenTool,
  Plus,
  Shield,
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
import { api } from '../lib/api';
import { ANNOTATION_TYPE_LABELS, triggerTextDownload } from '../lib/format';
import { PdfCanvasViewer } from './PdfCanvasViewer';

export interface ReaderTabProps {
  document: Document;
  fileUrl: string;
  currentPage: number;
  onChangePage: (page: number) => void;
  annotations: Annotation[];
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

export function ReaderTab({
  document: doc,
  fileUrl,
  currentPage,
  onChangePage,
  annotations,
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

  useEffect(() => {
    setJumpValue(String(currentPage));
  }, [currentPage]);

  const progressPct = Math.round((currentPage / Math.max(1, doc.pageCount)) * 100);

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

  return (
    <div className="space-y-4">
      {/* Reader Navigation, Zoom & Themes Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
        {/* Page controls */}
        <div className="flex flex-wrap items-center gap-2">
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
            className="min-w-[104px] text-center text-xs font-semibold text-white"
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
              className="w-14 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-center text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              Ir
            </button>
          </form>
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-1.5">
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
            className="min-w-[54px] rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-medium text-slate-200 hover:border-indigo-500"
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
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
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

      {/* Annotation Tools Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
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
                onClick={() => setActiveTool(type)}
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
        <div className="xl:col-span-8">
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
            onCreateAnnotation={onCreateAnnotation}
          />
        </div>

        {/* Annotations Side Panel */}
        <aside className="flex flex-col space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3.5 xl:col-span-4">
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
    </div>
  );
}
