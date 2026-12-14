import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Bot, Check, Copy, Link2, Sparkles, X } from 'lucide-react';
import type { Document } from '@omnipdf/shared';
import { api, type ChatGptStatusResponse } from '../lib/api';

export interface ChatGptConnectModalProps {
  open: boolean;
  onClose: () => void;
  onDocumentCreated: (doc: Document) => void;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
}

const GPT_SYSTEM_PROMPT = `Eres mi asistente de lectura conectado a OmniPDF.
Cuando te comparta un PDF, un enlace a un PDF o te pida enviarme un resumen, artículo, guía o apunte para leer cómodo en el celular:
1. Llama a la acción uploadPdfToOmniPdf.
2. Si adjunté o generaste un archivo PDF en el chat, envíalo en openaiFileIdRefs.
3. Si te di un enlace HTTPS directo a un PDF, envíalo en pdfUrl.
4. Si redactaste el contenido tú (resumen, estudio, artículo), envíalo en markdown con títulos claros y mobileOptimized=true.
5. Responde siempre con los enlaces directos readerUrl (Vista PDF) y mobileReaderUrl (Texto cómodo para celular).`;

export function ChatGptConnectModal({
  open,
  onClose,
  onDocumentCreated,
  onNotify,
}: ChatGptConnectModalProps) {
  const [status, setStatus] = useState<ChatGptStatusResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickMode, setQuickMode] = useState<'markdown' | 'pdfUrl'>('markdown');
  const [quickInput, setQuickInput] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .getChatGptStatus()
      .then((res) => {
        if (!cancelled) setStatus(res);
      })
      .catch(() => {
        // Fallback to window.location.origin if status endpoint is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const fallbackOrigin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : 'https://omnipdf-app.azurewebsites.net';
  const openApiUrl = status?.openApiUrl ?? `${fallbackOrigin}/api/chatgpt/openapi.json`;
  const mcpUrl = status?.mcpUrl ?? `${fallbackOrigin}/mcp`;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onNotify(
        'No se pudo copiar automáticamente; selecciona y copia el texto manualmente.',
        'error',
      );
    }
  };

  const handleQuickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const payload =
        quickMode === 'pdfUrl'
          ? {
              pdfUrl: trimmed,
              ...(quickTitle.trim() ? { title: quickTitle.trim() } : {}),
              tagNames: ['ChatGPT'],
            }
          : {
              markdown: trimmed,
              title: quickTitle.trim() || 'Lectura móvil rápida',
              tagNames: ['ChatGPT'],
              mobileOptimized: true,
            };
      const result = await api.uploadViaChatGpt(payload, apiToken || undefined);
      onDocumentCreated(result.document);
      setQuickTitle('');
      setQuickInput('');
      onNotify(`PDF «${result.document.title}» guardado y listo para leer.`);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al importar PDF', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="chatgpt-modal-title"
      data-testid="chatgpt-connect-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-xs sm:p-4"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 id="chatgpt-modal-title" className="text-base font-bold text-white">
                Conectar ChatGPT con OmniPDF
              </h2>
              <p className="text-xs text-slate-400">
                Haz que ChatGPT envíe PDFs o resúmenes listos para leer cómodo en tu celular.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar asistente ChatGPT"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          {/* Option 1: Custom GPT Actions */}
          <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                Opción 1: Custom GPT Action (OpenAPI 3.1)
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300">
                {status?.authRequired ? 'Auth: API Key Bearer' : 'Auth: Ninguna (listo para usar)'}
              </span>
            </div>

            <ol className="list-decimal space-y-1 pl-4 text-slate-300">
              <li>
                En ChatGPT abre{' '}
                <strong>Explorar GPTs → Crear → Configurar → Crear nueva acción</strong>.
              </li>
              <li>
                Pulsa <strong>Importar desde URL</strong> y pega este esquema OpenAPI:
              </li>
            </ol>

            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2">
              <code
                data-testid="chatgpt-openapi-url"
                className="min-w-0 flex-1 truncate text-[11px] text-indigo-300"
              >
                {openApiUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('openapi', openApiUrl)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
              >
                {copiedKey === 'openapi' ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === 'openapi' ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-300">
                  Instrucciones recomendadas para tu GPT:
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('prompt', GPT_SYSTEM_PROMPT)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  {copiedKey === 'prompt' ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'prompt' ? 'Copiado' : 'Copiar prompt'}</span>
                </button>
              </div>
              <pre className="max-h-28 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-2 text-[11px] whitespace-pre-wrap text-slate-300">
                {GPT_SYSTEM_PROMPT}
              </pre>
            </div>

            {status?.privacyUrl && (
              <p className="text-[11px] text-slate-400">
                Política de privacidad para el Custom GPT:{' '}
                <code data-testid="chatgpt-privacy-url" className="text-indigo-300">
                  {status.privacyUrl}
                </code>
              </p>
            )}
          </section>

          {/* Option 2: Remote MCP */}
          <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300">
              <Link2 className="h-3.5 w-3.5" />
              Opción 2: Conector MCP en ChatGPT (Modo Desarrollador)
            </span>
            <p className="text-slate-400">
              En <strong>Configuración → Conectores → Agregar servidor MCP</strong>, pega esta URL
              Streamable HTTP:
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2">
              <code
                data-testid="chatgpt-mcp-url"
                className="min-w-0 flex-1 truncate text-[11px] text-sky-300"
              >
                {mcpUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('mcp', mcpUrl)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                {copiedKey === 'mcp' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedKey === 'mcp' ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          </section>

          {/* Option 3: Quick import directly inside UI */}
          <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-white">Crear o importar PDF rápido aquí</span>
              <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => setQuickMode('markdown')}
                  className={`rounded-md px-2 py-0.5 text-[11px] ${
                    quickMode === 'markdown' ? 'bg-indigo-600 text-white' : 'text-slate-300'
                  }`}
                >
                  Texto / Markdown → PDF móvil
                </button>
                <button
                  type="button"
                  onClick={() => setQuickMode('pdfUrl')}
                  className={`rounded-md px-2 py-0.5 text-[11px] ${
                    quickMode === 'pdfUrl' ? 'bg-indigo-600 text-white' : 'text-slate-300'
                  }`}
                >
                  Desde URL HTTPS
                </button>
              </div>
            </div>

            <form onSubmit={(e) => void handleQuickSubmit(e)} className="space-y-2">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Título del documento (opcional)"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              {quickMode === 'pdfUrl' ? (
                <input
                  type="url"
                  required
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  placeholder="https://ejemplo.com/documento.pdf"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              ) : (
                <textarea
                  rows={4}
                  required
                  value={quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  placeholder="Pega aquí la respuesta de ChatGPT en Markdown y se convertirá en un PDF cómodo para celular..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              )}
              {status?.authRequired && (
                <input
                  type="password"
                  data-testid="chatgpt-quick-token-input"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Token Bearer (OMNIPDF_CHATGPT_TOKEN)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
              )}
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {submitting
                  ? 'Generando e indexando PDF...'
                  : 'Guardar en OmniPDF para leer en celular'}
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
