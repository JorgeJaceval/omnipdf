import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Shield,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { OMNIPDF_APP_NAME, READER_THEMES } from '@omnipdf/shared';
import type { Annotation, Document, ReaderTheme, ShareLink } from '@omnipdf/shared';
import { api, ApiError } from '../lib/api';
import { ANNOTATION_TYPE_LABELS, formatDate } from '../lib/format';
import { PdfCanvasViewer } from './PdfCanvasViewer';

export interface PublicShareViewProps {
  token: string;
}

const THEME_LABELS: Record<ReaderTheme, string> = {
  light: 'Claro',
  sepia: 'Sepia',
  dark: 'Oscuro',
  inverted: 'Invertido',
};

export function PublicShareView({ token }: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [share, setShare] = useState<ShareLink | null>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);

  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [theme, setTheme] = useState<ReaderTheme>('light');
  const [protectImages, setProtectImages] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);

    api
      .getPublicShare(token)
      .then((res) => {
        if (cancelled) return;
        setShare(res.share);
        setDoc(res.document);
        setAnnotations(res.annotations);
        setCurrentPage(1);
        setTheme(res.document.readerTheme);
        setProtectImages(res.document.protectImages);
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

  if (loading) {
    return (
      <main
        data-testid="public-share-view"
        className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-200"
      >
        <p className="text-sm text-slate-400">Cargando documento compartido...</p>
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
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            Ir a {OMNIPDF_APP_NAME}
          </a>
        </div>
      </main>
    );
  }

  const fileUrl = api.getPublicShareFileUrl(token);
  const downloadUrl = api.getPublicShareFileUrl(token, { download: true });

  return (
    <main data-testid="public-share-view" className="min-h-screen bg-slate-950 text-slate-100">
      {/* Read-only public header */}
      <header className="border-b border-slate-800 bg-slate-900/90 px-4 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="/"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white"
            >
              <BookOpen className="h-4 w-4" />
            </a>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-white">{share.title ?? doc.title}</h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                  <Lock className="h-3 w-3 text-indigo-400" />
                  Solo lectura
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {doc.title} · {doc.pageCount} página(s)
                {share.expiresAt ? ` · Expira: ${formatDate(share.expiresAt)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {share.allowDownload ? (
              <a
                href={downloadUrl}
                download={doc.originalFilename}
                data-testid="public-share-download-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar PDF</span>
              </a>
            ) : (
              <span className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs text-slate-400">
                Descarga deshabilitada
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-4 p-4">
        {/* Local-only reader toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Página anterior"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span data-testid="reader-page-indicator" className="text-xs font-semibold text-white">
              Página {currentPage} / {doc.pageCount}
            </span>
            <button
              type="button"
              aria-label="Página siguiente"
              disabled={currentPage >= doc.pageCount}
              onClick={() => setCurrentPage((p) => Math.min(doc.pageCount, p + 1))}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Alejar zoom"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[48px] text-center text-xs text-slate-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Acercar zoom"
              onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.15) * 100) / 100))}
              className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-200"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5">
              {READER_THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  data-testid={`theme-${t}`}
                  onClick={() => setTheme(t)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    theme === t ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {THEME_LABELS[t]}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200">
              <input
                type="checkbox"
                data-testid="protect-images-toggle"
                checked={protectImages}
                onChange={(e) => setProtectImages(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-800 text-indigo-500"
              />
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              <span>Proteger imágenes</span>
            </label>
          </div>
        </div>

        {/* Viewer + optional read-only annotations */}
        <div
          className={`grid grid-cols-1 gap-4 ${share.allowAnnotations ? 'lg:grid-cols-12' : ''}`}
        >
          <div className={share.allowAnnotations ? 'lg:col-span-8' : ''}>
            <PdfCanvasViewer
              fileUrl={fileUrl}
              pageNumber={currentPage}
              totalPages={doc.pageCount}
              zoom={zoom}
              theme={theme}
              protectImages={protectImages}
              annotations={share.allowAnnotations ? annotations : []}
              readOnly
            />
          </div>

          {share.allowAnnotations && (
            <aside
              data-testid="public-share-annotations"
              className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-4 lg:col-span-4"
            >
              <h2 className="text-sm font-semibold text-white">
                Anotaciones compartidas ({annotations.length})
              </h2>
              {annotations.length === 0 ? (
                <p className="text-xs text-slate-500">Este documento no tiene anotaciones.</p>
              ) : (
                <div className="space-y-2">
                  {annotations.map((ann) => (
                    <div
                      key={ann.id}
                      className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-200">
                          {ANNOTATION_TYPE_LABELS[ann.type]}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCurrentPage(ann.pageNumber)}
                          className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300"
                        >
                          p.{ann.pageNumber}
                        </button>
                      </div>
                      {ann.content && <p className="mt-1 text-slate-300">{ann.content}</p>}
                    </div>
                  ))}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </main>
  );
}
