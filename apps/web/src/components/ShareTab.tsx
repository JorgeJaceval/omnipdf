import { useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, ExternalLink, Link2, QrCode, Share2, Trash2 } from 'lucide-react';
import type { CreateShareLinkInput, Document, ShareLink } from '@omnipdf/shared';
import { formatDate } from '../lib/format';
import { QrCodeSvg } from './QrCodeSvg';

export interface ShareTabProps {
  document: Document;
  shares: ShareLink[];
  onCreateShare: (input: CreateShareLinkInput) => Promise<void>;
  onRevokeShare: (shareId: string) => Promise<void>;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
}

export function ShareTab({
  document: doc,
  shares,
  onCreateShare,
  onRevokeShare,
  onNotify,
}: ShareTabProps) {
  const [title, setTitle] = useState('');
  const [expiresLocal, setExpiresLocal] = useState('');
  const [allowAnnotations, setAllowAnnotations] = useState(true);
  const [allowDownload, setAllowDownload] = useState(true);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedQrIds, setExpandedQrIds] = useState<Record<string, boolean>>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      let expiresAt: string | undefined;
      if (expiresLocal.trim().length > 0) {
        const parsed = new Date(expiresLocal);
        if (!Number.isNaN(parsed.getTime())) {
          expiresAt = parsed.toISOString();
        }
      }
      await onCreateShare({
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        allowAnnotations,
        allowDownload,
      });
      setTitle('');
      setExpiresLocal('');
    } finally {
      setCreating(false);
    }
  };

  const buildShareUrl = (token: string): string => `${window.location.origin}/share/${token}`;

  const handleCopy = async (share: ShareLink) => {
    const url = buildShareUrl(share.token);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopiedId(share.id);
      onNotify('Enlace compartido copiado al portapapeles.', 'success');
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === share.id ? null : curr));
      }, 2000);
    } catch {
      onNotify('No se pudo copiar automáticamente; copia el enlace manualmente.', 'error');
    }
  };

  const toggleQr = (id: string) => {
    setExpandedQrIds((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  return (
    <div className="space-y-5">
      {/* Create Share Link Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4"
      >
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4 text-indigo-400" />
          <div>
            <h2 className="text-base font-semibold text-white">
              Compartir «{doc.title}» mediante enlace revocable
            </h2>
            <p className="text-xs text-slate-400">
              Genera una vista pública de solo lectura con permisos granulares y código QR local en
              SVG.
            </p>
          </div>
        </div>

        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Las anotaciones que ya estén incrustadas forman parte del PDF. Desactivar la descarga no
          impide que quien vea el enlace pueda leer o copiar ese contenido.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-slate-300">
            <span>Título del enlace (opcional)</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej: Revisión equipo de diseño"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="space-y-1 text-xs text-slate-300">
            <span>Fecha de expiración (opcional)</span>
            <input
              type="datetime-local"
              value={expiresLocal}
              onChange={(e) => setExpiresLocal(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={allowAnnotations}
              onChange={(e) => setAllowAnnotations(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-indigo-500"
            />
            <span>Permitir ver anotaciones</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => setAllowDownload(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-indigo-500"
            />
            <span>Permitir descarga del PDF</span>
          </label>
        </div>

        <button
          type="submit"
          data-testid="create-share-btn"
          disabled={creating}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>{creating ? 'Creando enlace...' : 'Crear enlace compartido'}</span>
        </button>
      </form>

      {/* Active & Historical Shares List */}
      <section aria-label="Enlaces compartidos" className="space-y-3">
        <h3 className="text-sm font-semibold text-white">Enlaces generados ({shares.length})</h3>

        {shares.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-500">
            Todavía no hay enlaces compartidos para este documento.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {shares.map((share) => {
              const url = buildShareUrl(share.token);
              const isRevoked = Boolean(share.revokedAt);
              const isExpired =
                Boolean(share.expiresAt) && new Date(share.expiresAt!).getTime() < Date.now();
              const showQr = expandedQrIds[share.id] ?? true;

              return (
                <div
                  key={share.id}
                  data-testid={`share-card-${share.id}`}
                  className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/90 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {share.title ?? 'Enlace público'}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            isRevoked
                              ? 'bg-rose-500/20 text-rose-300'
                              : isExpired
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {isRevoked ? 'Revocado' : isExpired ? 'Expirado' : 'Activo'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Creado: {formatDate(share.createdAt)}
                        {share.expiresAt ? ` · Expira: ${formatDate(share.expiresAt)}` : ''}
                      </p>
                    </div>

                    {!isRevoked && (
                      <button
                        type="button"
                        onClick={() => void onRevokeShare(share.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Revocar</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {share.allowDownload ? 'Descarga permitida' : 'Solo lectura (sin descarga)'}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {share.allowAnnotations ? 'Anotaciones visibles' : 'Anotaciones ocultas'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5">
                    <code className="min-w-0 flex-1 truncate text-xs text-indigo-300">{url}</code>
                    <button
                      type="button"
                      onClick={() => void handleCopy(share)}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                    >
                      {copiedId === share.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                    <a
                      href={`/share/${encodeURIComponent(share.token)}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded bg-indigo-600/20 px-2 py-1 text-[11px] text-indigo-200 hover:bg-indigo-600/35"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Abrir</span>
                    </a>
                    <button
                      type="button"
                      aria-label="Alternar código QR"
                      onClick={() => toggleQr(share.id)}
                      className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {showQr && (
                    <div className="flex items-center gap-3 pt-1">
                      <QrCodeSvg value={url} size={120} label={`QR para ${url}`} />
                      <p className="text-[11px] text-slate-400">
                        Escanea este código QR generado localmente en SVG (sin servicios externos)
                        para abrir el documento en tu móvil o tablet.
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
