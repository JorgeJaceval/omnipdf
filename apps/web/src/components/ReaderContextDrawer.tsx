import { BookOpenCheck, ExternalLink, Search, Sparkles, X } from 'lucide-react';
import type { ReaderThemePresentation } from '../lib/format';
import { extractDocumentContext, lookupTerm, type GlossaryEntry } from '../lib/glossary';
import type { ExtractedPageText } from '../lib/api';

export interface ReaderContextDrawerProps {
  open: boolean;
  pageNumber: number;
  pageText: string;
  fullText: string;
  pages: ExtractedPageText[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onJumpToPage: (page: number) => void;
  onClose: () => void;
  presentation: ReaderThemePresentation;
}

/**
 * Local plain-language comprehension assistant inspired by Kindle X-Ray & Foliate Look Up.
 * Summarizes the active page, translates jargon into everyday analogies, and maps occurrences.
 */
export function ReaderContextDrawer({
  open,
  pageNumber,
  pageText,
  fullText,
  pages,
  searchQuery,
  onSearchQueryChange,
  onJumpToPage,
  onClose,
  presentation,
}: ReaderContextDrawerProps) {
  if (!open) {
    return null;
  }

  const context = extractDocumentContext(pageText, fullText);
  const lookup = lookupTerm(searchQuery, context.documentTerms, pages);
  const displayedTerms: GlossaryEntry[] =
    context.pageTerms.length > 0 ? context.pageTerms : context.documentTerms.slice(0, 8);

  return (
    <section
      data-testid="reader-context-panel"
      aria-label="Contexto y glosario en lenguaje claro"
      className={`mx-auto w-full max-w-4xl rounded-xl border p-4 text-xs ${presentation.popoverClass}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-current/10 pb-2.5">
        <div className="flex items-center gap-2">
          <BookOpenCheck className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold">Contexto y Glosario (pág. {pageNumber})</h3>
            <p className={`text-[11px] ${presentation.mutedTextClass}`}>
              Explicaciones simples para leer temas fuera de tu ámbito sin perder el hilo.
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-label="Cerrar panel de contexto"
          onClick={onClose}
          className={`rounded-md border p-1 transition ${presentation.controlClass}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Overview & Search */}
        <div className="space-y-3 lg:col-span-5">
          <div className={`rounded-lg border p-3 ${presentation.subtleSurfaceClass}`}>
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
              <Sparkles className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
              <span>Antes de leer esta página</span>
            </div>
            {context.overviewSentences.length === 0 ? (
              <p className={`leading-relaxed ${presentation.mutedTextClass}`}>
                Cambia a «Texto cómodo» o carga el texto de la página para ver el resumen rápido.
              </p>
            ) : (
              <ul className="space-y-1.5 leading-relaxed">
                {context.overviewSentences.map((sentence, idx) => (
                  <li key={`${pageNumber}-ov-${idx}`} className="flex gap-1.5">
                    <span className={`font-semibold ${presentation.mutedTextClass}`}>•</span>
                    <span>{sentence}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="omnipdf-context-search" className="block font-semibold">
              Consultar término o sigla del texto
            </label>
            <div className="relative">
              <Search
                className={`pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 ${presentation.mutedTextClass}`}
                aria-hidden="true"
              />
              <input
                id="omnipdf-context-search"
                type="search"
                data-testid="context-term-search"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder="Ej: GPU, VRAM, Lean, AWS..."
                className={`w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs focus:outline-none ${presentation.inputClass}`}
              />
            </div>

            {lookup.cleanQuery.length > 0 && (
              <div
                data-testid="context-lookup-result"
                className={`space-y-2 rounded-lg border p-2.5 ${presentation.subtleSurfaceClass}`}
              >
                {lookup.matchedEntry ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{lookup.matchedEntry.term}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] ${presentation.mutedTextClass} border ${presentation.borderClass}`}
                      >
                        {lookup.matchedEntry.domain}
                      </span>
                    </div>
                    <p className="leading-relaxed">{lookup.matchedEntry.plainMeaning}</p>
                    <p className={`italic leading-relaxed ${presentation.mutedTextClass}`}>
                      En cotidiano: {lookup.matchedEntry.analogy}
                    </p>
                  </div>
                ) : (
                  <p className={presentation.mutedTextClass}>
                    Sin definición local exacta para «{lookup.cleanQuery}».
                  </p>
                )}

                {lookup.occurrences.length > 0 && (
                  <div className="space-y-1 border-t border-current/10 pt-2">
                    <span
                      className={`block text-[11px] font-semibold ${presentation.mutedTextClass}`}
                    >
                      Apariciones en este PDF ({lookup.occurrences.length}):
                    </span>
                    <div className="space-y-1">
                      {lookup.occurrences.slice(0, 4).map((occ) => (
                        <button
                          key={`${occ.pageNumber}-${occ.snippet.slice(0, 18)}`}
                          type="button"
                          onClick={() => onJumpToPage(occ.pageNumber)}
                          className={`block w-full rounded-md border px-2 py-1 text-left transition ${presentation.controlClass}`}
                        >
                          <span className="font-semibold">Pág. {occ.pageNumber}:</span>{' '}
                          <span className={presentation.mutedTextClass}>{occ.snippet}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-current/10 pt-2">
                  <a
                    data-testid="context-wikipedia-link"
                    href={lookup.wikipediaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${presentation.controlClass}`}
                  >
                    <span>Wikipedia ES</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <a
                    data-testid="context-rae-link"
                    href={lookup.raeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${presentation.controlClass}`}
                  >
                    <span>Diccionario RAE</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Auto-detected Jargon Cards */}
        <div className="space-y-2 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              {context.pageTerms.length > 0
                ? `Conceptos detectados en esta página (${context.pageTerms.length})`
                : `Conceptos en el documento (${displayedTerms.length})`}
            </span>
          </div>

          {displayedTerms.length === 0 ? (
            <p
              className={`rounded-lg border border-dashed p-3 ${presentation.mutedTextClass} ${presentation.borderClass}`}
            >
              No detectamos siglas ni términos técnicos complejos en este fragmento. Puedes buscar
              cualquier palabra en el cuadro de la izquierda.
            </p>
          ) : (
            <div className="grid max-h-[270px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {displayedTerms.map((entry) => (
                <div
                  key={entry.id}
                  data-testid={`glossary-card-${entry.id}`}
                  className={`flex flex-col justify-between gap-1.5 rounded-lg border p-2.5 ${presentation.subtleSurfaceClass}`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSearchQueryChange(entry.term)}
                        className="text-left font-semibold underline decoration-dotted underline-offset-2"
                      >
                        {entry.term}
                      </button>
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${presentation.mutedTextClass} ${presentation.borderClass}`}
                      >
                        {entry.domain}
                      </span>
                    </div>
                    <p className="leading-relaxed">{entry.plainMeaning}</p>
                    <p
                      className={`text-[11px] italic leading-relaxed ${presentation.mutedTextClass}`}
                    >
                      Analogía: {entry.analogy}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
