import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import { parsePageRange } from '@omnipdf/shared';
import type { Document, PageStudioApplyInput, PageStudioOperation } from '@omnipdf/shared';
import { isPdfRenderCancelled, loadPdfDocument, startPdfPageRenderToCanvas } from '../lib/pdf';
import type { PdfDocumentProxy } from '../lib/pdf';

type PageRotation = 0 | 90 | 180 | 270;

interface StudioPageItem {
  id: string;
  originalPage: number;
  rotation: PageRotation;
  deleted: boolean;
}

export interface PageStudioTabProps {
  document: Document;
  fileUrl: string;
  onApplyStudio: (input: PageStudioApplyInput) => Promise<void>;
  onSplitPdf: (range: string, title?: string) => Promise<void>;
}

function buildInitialPages(pageCount: number): StudioPageItem[] {
  return Array.from({ length: Math.max(1, pageCount) }, (_, idx) => ({
    id: `p-${idx + 1}`,
    originalPage: idx + 1,
    rotation: 0 as PageRotation,
    deleted: false,
  }));
}

function ThumbnailCanvas({
  pdfDoc,
  pageNumber,
  rotation,
}: {
  pdfDoc: PdfDocumentProxy | null;
  pageNumber: number;
  rotation: PageRotation;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) {
      setRendered(false);
      return;
    }
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<{ rendered: boolean }> } | null = null;
    let pagePromise: Promise<{ rotate?: number }>;
    try {
      pagePromise = pdfDoc.getPage(pageNumber);
    } catch {
      setRendered(false);
      return;
    }
    void pagePromise
      .then((page) => {
        if (cancelled || !canvasRef.current) {
          return;
        }
        const inherent = typeof page.rotate === 'number' ? page.rotate : 0;
        const total = (((inherent + rotation) % 360) + 360) % 360;
        task = startPdfPageRenderToCanvas(pdfDoc, pageNumber, canvasRef.current, 0.35, total);
        return task.promise.then((res) => {
          if (!cancelled) {
            setRendered(res.rendered);
          }
        });
      })
      .catch((error: unknown) => {
        if (!cancelled && !isPdfRenderCancelled(error)) {
          setRendered(false);
        }
      });

    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdfDoc, pageNumber, rotation]);

  return (
    <div className="relative flex h-36 w-full items-center justify-center overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
      <canvas
        ref={canvasRef}
        className={`max-h-full max-w-full object-contain ${rendered ? 'block' : 'hidden'}`}
      />
      {!rendered && (
        <div className="flex h-24 w-18 flex-col items-center justify-center rounded border border-slate-600 bg-slate-800/90 text-xs font-semibold text-slate-200">
          <span>Pág. {pageNumber}</span>
          {rotation !== 0 && <span className="mt-1 text-[10px] text-indigo-300">{rotation}°</span>}
        </div>
      )}
    </div>
  );
}

export function PageStudioTab({
  document: doc,
  fileUrl,
  onApplyStudio,
  onSplitPdf,
}: PageStudioTabProps) {
  const [pages, setPages] = useState<StudioPageItem[]>(() => buildInitialPages(doc.pageCount));
  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [note, setNote] = useState('');
  const [applying, setApplying] = useState(false);
  const [splitRange, setSplitRange] = useState('1');
  const [splitTitle, setSplitTitle] = useState('');
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitting, setSplitting] = useState(false);

  useEffect(() => {
    setPages(buildInitialPages(doc.pageCount));
    setSplitRange(doc.pageCount > 1 ? `1-${Math.min(2, doc.pageCount)}` : '1');
  }, [doc.id, doc.pageCount, doc.updatedAt]);

  useEffect(() => {
    let cancelled = false;
    let loaded: PdfDocumentProxy | null = null;
    setPdfDoc(null);
    loadPdfDocument(fileUrl)
      .then((d) => {
        if (cancelled) {
          void d.destroy?.();
          return;
        }
        loaded = d;
        setPdfDoc(d);
      })
      .catch(() => {
        if (!cancelled) {
          setPdfDoc(null);
        }
      });

    return () => {
      cancelled = true;
      if (loaded) {
        void loaded.destroy?.();
      }
    };
  }, [fileUrl]);

  const activeCount = pages.filter((p) => !p.deleted).length;

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) {
      return;
    }
    setPages((prev) => {
      const next = [...prev];
      const current = next[index];
      const swap = next[target];
      if (!current || !swap) {
        return prev;
      }
      next[index] = swap;
      next[target] = current;
      return next;
    });
  };

  const handleRotate = (index: number) => {
    setPages((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, rotation: ((item.rotation + 90) % 360) as PageRotation } : item,
      ),
    );
  };

  const handleToggleDelete = (index: number) => {
    setPages((prev) => {
      const item = prev[index];
      if (!item) {
        return prev;
      }
      if (!item.deleted && activeCount <= 1) {
        return prev;
      }
      return prev.map((p, idx) => (idx === index ? { ...p, deleted: !p.deleted } : p));
    });
  };

  const handleReset = () => {
    setPages(buildInitialPages(doc.pageCount));
    setNote('');
  };

  const handleApply = async () => {
    const operations: PageStudioOperation[] = pages
      .filter((p) => !p.deleted)
      .map((p) => ({
        page: p.originalPage,
        ...(p.rotation !== 0 ? { rotation: p.rotation } : { rotation: 0 }),
      }));

    if (operations.length === 0) {
      return;
    }

    setApplying(true);
    try {
      await onApplyStudio({
        operations,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setNote('');
    } finally {
      setApplying(false);
    }
  };

  const handleSplitSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSplitError(null);
    try {
      parsePageRange(splitRange, doc.pageCount);
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Rango de páginas inválido');
      return;
    }
    setSplitting(true);
    try {
      await onSplitPdf(splitRange.trim(), splitTitle.trim() || undefined);
      setSplitTitle('');
    } finally {
      setSplitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Studio Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <div>
          <h2 className="text-base font-semibold text-white">Estudio de Páginas</h2>
          <p className="text-xs text-slate-400">
            Reordena, rota +90° o elimina páginas. Quedan {activeCount} de {pages.length} páginas
            activas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nota de versión (opcional)..."
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restablecer</span>
          </button>
          <button
            type="button"
            data-testid="apply-page-studio-btn"
            disabled={applying || activeCount === 0}
            onClick={() => void handleApply()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{applying ? 'Aplicando...' : 'Aplicar cambios (nueva versión)'}</span>
          </button>
        </div>
      </div>

      {/* Pages Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
        {pages.map((page, index) => (
          <div
            key={page.id}
            data-testid={`studio-page-card-${page.originalPage}`}
            className={`flex flex-col space-y-2 rounded-xl border p-2.5 transition ${
              page.deleted
                ? 'border-rose-500/40 bg-rose-950/20 opacity-60'
                : 'border-slate-800 bg-slate-900/90'
            }`}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-white">
                #{index + 1}{' '}
                <span className="font-normal text-slate-400">(orig. {page.originalPage})</span>
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300">
                {page.rotation}°
              </span>
            </div>

            <ThumbnailCanvas
              pdfDoc={pdfDoc}
              pageNumber={page.originalPage}
              rotation={page.rotation}
            />

            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                aria-label={`Mover página ${page.originalPage} a la izquierda`}
                disabled={index === 0}
                onClick={() => handleMove(index, -1)}
                className="flex items-center justify-center rounded-md border border-slate-700 bg-slate-800 py-1 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Mover página ${page.originalPage} a la derecha`}
                disabled={index === pages.length - 1}
                onClick={() => handleMove(index, 1)}
                className="flex items-center justify-center rounded-md border border-slate-700 bg-slate-800 py-1 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Rotar página ${page.originalPage} 90 grados`}
                onClick={() => handleRotate(index)}
                className="flex items-center justify-center rounded-md border border-slate-700 bg-slate-800 py-1 text-indigo-300 hover:bg-slate-700"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={
                  page.deleted
                    ? `Restaurar página ${page.originalPage}`
                    : `Marcar página ${page.originalPage} para eliminar`
                }
                disabled={!page.deleted && activeCount <= 1}
                onClick={() => handleToggleDelete(index)}
                className={`flex items-center justify-center rounded-md border py-1 disabled:opacity-35 ${
                  page.deleted
                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-rose-300 hover:bg-rose-500/20'
                }`}
              >
                {page.deleted ? (
                  <Undo2 className="h-3.5 w-3.5" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Quick Split / Extract Panel */}
      <form
        onSubmit={(e) => void handleSplitSubmit(e)}
        className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
      >
        <div className="flex items-center gap-2">
          <Scissors className="h-4 w-4 text-indigo-400" />
          <h3 className="text-sm font-semibold text-white">Dividir / Extraer por rango rápido</h3>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            aria-label="Rango de páginas a extraer"
            value={splitRange}
            onChange={(e) => setSplitRange(e.target.value)}
            placeholder="Ej: 1-3, 5"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            aria-label="Título del documento extraído"
            value={splitTitle}
            onChange={(e) => setSplitTitle(e.target.value)}
            placeholder="Título del nuevo PDF (opcional)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={splitting}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-slate-700 transition hover:bg-indigo-600 disabled:opacity-50"
          >
            {splitting ? 'Extrayendo...' : 'Extraer nuevo PDF'}
          </button>
        </div>
        {splitError && <p className="text-xs text-rose-400">{splitError}</p>}
      </form>
    </div>
  );
}
