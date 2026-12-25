import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { ReaderThemePresentation } from '../lib/format';
import {
  ALLOWED_LINE_HEIGHTS,
  type ReaderFontFamily,
  type ReaderLineHeight,
  type ReaderMeasure,
  type ReaderPreferences,
} from '../lib/reader';

export interface ReaderTypographyPopoverProps {
  open: boolean;
  prefs: ReaderPreferences;
  presentation: ReaderThemePresentation;
  onUpdatePrefs: (patch: Partial<ReaderPreferences>) => void;
  onResetPrefs: () => void;
  onClose: () => void;
  showGlossaryHighlightToggle?: boolean;
  embedded?: boolean;
}

const FONT_OPTIONS: Array<{ id: ReaderFontFamily; label: string }> = [
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
];

const LINE_HEIGHT_LABELS: Record<ReaderLineHeight, string> = {
  1.45: 'Compacto',
  1.65: 'Cómodo',
  1.9: 'Amplio',
};

const MEASURE_OPTIONS: Array<{ id: ReaderMeasure; label: string }> = [
  { id: 'narrow', label: '52ch' },
  { id: 'optimal', label: '66ch' },
  { id: 'wide', label: '78ch' },
];

/** Minimalist "Aa" typography & ergonomic comfort popover inspired by Apple Books & Readest. */
export function ReaderTypographyPopover({
  open,
  prefs,
  presentation,
  onUpdatePrefs,
  onResetPrefs,
  onClose,
  showGlossaryHighlightToggle = true,
  embedded = false,
}: ReaderTypographyPopoverProps) {
  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="reader-typography-popover"
      role={embedded ? undefined : 'dialog'}
      aria-label={embedded ? undefined : 'Opciones de tipografía y lectura'}
      className={
        embedded
          ? 'w-full text-xs'
          : `w-full rounded-xl border p-3.5 text-xs ${presentation.popoverClass}`
      }
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          <SlidersHorizontal className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
          <span>Tipografía y comodidad</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="reader-prefs-reset"
            onClick={onResetPrefs}
            className={`inline-flex min-h-[40px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition lg:min-h-0 ${presentation.controlClass}`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Restablecer</span>
          </button>
          {!embedded && (
            <button
              type="button"
              aria-label="Cerrar ajustes tipográficos"
              onClick={onClose}
              className={`rounded-md border p-1 transition ${presentation.controlClass}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Font family */}
        <div className="space-y-1.5">
          <span className={`block text-[11px] font-medium ${presentation.mutedTextClass}`}>
            Tipografía
          </span>
          <div
            className={`grid grid-cols-3 gap-1 rounded-lg border p-0.5 ${presentation.borderClass}`}
          >
            {FONT_OPTIONS.map((opt) => {
              const active = prefs.fontFamily === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`font-family-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => onUpdatePrefs({ fontFamily: opt.id })}
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md px-2 py-1 text-center font-medium transition lg:min-h-0 lg:min-w-0 ${
                    active ? presentation.accentClass : 'hover:bg-current/10'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Line height */}
        <div className="space-y-1.5">
          <span className={`block text-[11px] font-medium ${presentation.mutedTextClass}`}>
            Interlineado
          </span>
          <div
            className={`grid grid-cols-3 gap-1 rounded-lg border p-0.5 ${presentation.borderClass}`}
          >
            {ALLOWED_LINE_HEIGHTS.map((lh) => {
              const active = prefs.lineHeight === lh;
              return (
                <button
                  key={lh}
                  type="button"
                  data-testid={`line-height-${lh}`}
                  aria-pressed={active}
                  onClick={() => onUpdatePrefs({ lineHeight: lh })}
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md px-1.5 py-1 text-center font-medium transition lg:min-h-0 lg:min-w-0 ${
                    active ? presentation.accentClass : 'hover:bg-current/10'
                  }`}
                >
                  {LINE_HEIGHT_LABELS[lh]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Column measure */}
        <div className="space-y-1.5">
          <span className={`block text-[11px] font-medium ${presentation.mutedTextClass}`}>
            Ancho de columna
          </span>
          <div
            className={`grid grid-cols-3 gap-1 rounded-lg border p-0.5 ${presentation.borderClass}`}
          >
            {MEASURE_OPTIONS.map((opt) => {
              const active = prefs.measure === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`measure-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => onUpdatePrefs({ measure: opt.id })}
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md px-1.5 py-1 text-center font-medium transition lg:min-h-0 lg:min-w-0 ${
                    active ? presentation.accentClass : 'hover:bg-current/10'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-current/10 pt-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              data-testid="reading-guide-toggle"
              checked={prefs.readingGuide}
              onChange={(e) => onUpdatePrefs({ readingGuide: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-emerald-600"
            />
            <span>Guía de lectura por párrafo</span>
          </label>

          {showGlossaryHighlightToggle && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
              <input
                type="checkbox"
                data-testid="glossary-highlights-toggle"
                checked={prefs.glossaryHighlights}
                onChange={(e) => onUpdatePrefs({ glossaryHighlights: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-emerald-600"
              />
              <span>Subrayar términos técnicos</span>
            </label>
          )}
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
            <input
              type="checkbox"
              data-testid="keyboard-shortcuts-toggle"
              checked={prefs.keyboardShortcuts}
              onChange={(e) => onUpdatePrefs({ keyboardShortcuts: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-emerald-600"
            />
            <span>Atajos de una letra</span>
          </label>
        </div>

        <span className={`text-[11px] ${presentation.mutedTextClass}`}>
          Atajos: ←/→ pág · r PDF/Texto · f inmersivo · h ocultar HUD
        </span>
      </div>
    </div>
  );
}
