import { useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import { HelpCircle } from 'lucide-react';
import type { ReaderTheme } from '@omnipdf/shared';
import type { ReaderThemePresentation } from '../lib/format';
import { useIsDesktopLayout } from '../lib/layout';
import { segmentTextWithGlossary, type GlossaryEntry } from '../lib/glossary';
import {
  getFontFamilyCss,
  getMeasureMaxWidth,
  MAX_REFLOW_FONT_SIZE,
  MIN_REFLOW_FONT_SIZE,
  reconstructReflowBlocks,
  sanitizeReadableText,
  type ReaderPreferences,
} from '../lib/reader';

export interface ReflowArticleStageProps {
  title: string;
  currentPage: number;
  pageCount: number;
  theme: ReaderTheme;
  presentation: ReaderThemePresentation;
  prefs: ReaderPreferences;
  pageText: string;
  glossaryEntries: GlossaryEntry[];
  etaLabel?: string;
  loading: boolean;
  error: string | null;
  onChangeFontSize: (nextSize: number) => void;
  onSwitchToPdf: () => void;
  onTouchStart: (e: ReactTouchEvent<HTMLDivElement>) => void;
  onTouchEnd: (e: ReactTouchEvent<HTMLDivElement>) => void;
  onLookupTerm?: (term: string) => void;
  onStageClick?: () => void;
}

/**
 * Editorial, book-inspired reflow reading surface with Bringhurst measure,
 * paragraph reconstruction, reading guide, and optional glossary highlights.
 */
export function ReflowArticleStage({
  title,
  currentPage,
  pageCount,
  theme,
  presentation,
  prefs,
  pageText,
  glossaryEntries,
  etaLabel,
  loading,
  error,
  onChangeFontSize,
  onSwitchToPdf,
  onTouchStart,
  onTouchEnd,
  onLookupTerm,
  onStageClick,
}: ReflowArticleStageProps) {
  const [selectedPhrase, setSelectedPhrase] = useState('');
  const desktopLayout = useIsDesktopLayout();

  const blocks = reconstructReflowBlocks(pageText);

  const handleMouseUp = () => {
    if (!onLookupTerm || typeof window === 'undefined' || !window.getSelection) {
      return;
    }
    const raw = window.getSelection()?.toString() ?? '';
    const cleaned = sanitizeReadableText(raw).replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 2 && cleaned.length <= 48) {
      setSelectedPhrase(cleaned);
    } else {
      setSelectedPhrase('');
    }
  };

  const renderInlineText = (text: string) => {
    if (!prefs.glossaryHighlights || glossaryEntries.length === 0 || !onLookupTerm) {
      return text;
    }
    const segments = segmentTextWithGlossary(text, glossaryEntries);
    return segments.map((seg, idx) =>
      seg.entry ? (
        <button
          key={`${idx}-${seg.entry.id}`}
          type="button"
          data-testid="glossary-term-chip"
          onClick={(e) => {
            e.stopPropagation();
            onLookupTerm(seg.entry!.term);
          }}
          title={`${seg.entry.term}: ${seg.entry.plainMeaning}`}
          className="inline rounded-sm border-b border-dotted border-current/60 bg-current/8 px-0.5 font-medium hover:bg-current/15"
        >
          {seg.text}
        </button>
      ) : (
        <span key={`${idx}-txt`}>{seg.text}</span>
      ),
    );
  };

  return (
    <div
      data-testid="reader-reflow-stage"
      data-theme={theme}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onClick={(e) => {
        if (!onStageClick) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, select, textarea, label')) {
          return;
        }
        onStageClick();
      }}
      className={`min-h-[520px] rounded-xl border p-0.5 transition-colors sm:min-h-[620px] sm:p-6 ${presentation.stageClass}`}
    >
      <div
        className={`mx-auto w-full min-w-0 rounded-2xl px-3 py-1 shadow-lg ring-1 transition-all sm:px-10 sm:py-9 ${presentation.reflowSurfaceClass}`}
        style={{
          maxWidth: `calc(${getMeasureMaxWidth(prefs.measure)} + 4rem)`,
        }}
      >
        {!desktopLayout && etaLabel && (
          <p
            data-testid="reflow-eta-inline"
            className={`mb-0.5 text-[11px] leading-4 ${presentation.mutedTextClass}`}
          >
            {etaLabel}
          </p>
        )}

        {desktopLayout && (
          <div
            className={`mb-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${presentation.borderClass}`}
          >
            <div
              className={`flex flex-wrap items-center gap-2 text-xs ${presentation.mutedTextClass}`}
            >
              <span className="font-semibold">{title}</span>
              <span>·</span>
              <span>
                Pág. {currentPage} / {pageCount}
              </span>
              {etaLabel && (
                <>
                  <span>·</span>
                  <span>{etaLabel}</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="reflow-font-decrease"
                aria-label="Reducir tamaño de letra"
                onClick={() => onChangeFontSize(Math.max(MIN_REFLOW_FONT_SIZE, prefs.fontSize - 2))}
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold transition ${presentation.controlClass}`}
              >
                A-
              </button>
              <span
                data-testid="reflow-font-size"
                className="min-w-[38px] text-center text-xs font-medium opacity-85"
              >
                {prefs.fontSize}px
              </span>
              <button
                type="button"
                data-testid="reflow-font-increase"
                aria-label="Aumentar tamaño de letra"
                onClick={() => onChangeFontSize(Math.min(MAX_REFLOW_FONT_SIZE, prefs.fontSize + 2))}
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold transition ${presentation.controlClass}`}
              >
                A+
              </button>
            </div>
          </div>
        )}

        {selectedPhrase && onLookupTerm && (
          <div className="mb-4 flex justify-end">
            <button
              type="button"
              data-testid="selection-lookup-pill"
              onClick={() => {
                onLookupTerm(selectedPhrase);
                setSelectedPhrase('');
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium shadow-sm transition ${presentation.controlClass}`}
            >
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>¿Qué significa «{selectedPhrase}»?</span>
            </button>
          </div>
        )}

        {loading ? (
          <p className={`py-14 text-center text-sm ${presentation.mutedTextClass}`}>
            Preparando texto cómodo para tu pantalla...
          </p>
        ) : error ? (
          <div className="space-y-3 py-10 text-center">
            <p className="text-sm text-rose-500">{error}</p>
            <button
              type="button"
              onClick={onSwitchToPdf}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${presentation.accentClass}`}
            >
              Volver a Vista PDF
            </button>
          </div>
        ) : blocks.length === 0 ? (
          <div className="space-y-3 py-12 text-center">
            <p className={`text-sm ${presentation.mutedTextClass}`}>
              Esta página no contiene texto seleccionable (puede ser una imagen escaneada).
            </p>
            <button
              type="button"
              onClick={onSwitchToPdf}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${presentation.accentClass}`}
            >
              Ver página en Vista PDF
            </button>
          </div>
        ) : (
          <article
            data-testid="reflow-article"
            data-font-family={prefs.fontFamily}
            data-measure={prefs.measure}
            data-line-height={String(prefs.lineHeight)}
            data-reading-guide={String(prefs.readingGuide)}
            data-glossary-highlights={String(prefs.glossaryHighlights)}
            onMouseUp={handleMouseUp}
            className={`mx-auto space-y-4 tracking-normal break-words ${
              prefs.readingGuide ? 'reader-guide-active' : ''
            }`}
            style={{
              fontSize: `${prefs.fontSize}px`,
              lineHeight: prefs.lineHeight,
              fontFamily: getFontFamilyCss(prefs.fontFamily),
              maxWidth: getMeasureMaxWidth(prefs.measure),
            }}
          >
            {blocks.map((block, idx) => {
              if (block.kind === 'heading') {
                return (
                  <h2
                    key={`${currentPage}-h-${idx}`}
                    className="pt-2 text-[1.18em] font-bold tracking-tight"
                  >
                    {renderInlineText(block.text)}
                  </h2>
                );
              }
              if (block.kind === 'list-item') {
                return (
                  <ul key={`${currentPage}-li-${idx}`} className="list-disc pl-5">
                    <li>{renderInlineText(block.text)}</li>
                  </ul>
                );
              }
              return <p key={`${currentPage}-p-${idx}`}>{renderInlineText(block.text)}</p>;
            })}
          </article>
        )}
      </div>
    </div>
  );
}
