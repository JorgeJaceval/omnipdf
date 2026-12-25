import { useEffect, useRef } from 'react';
import type { FormEvent } from 'react';
import { Shield, X, ZoomIn, ZoomOut } from 'lucide-react';
import { READER_THEMES } from '@omnipdf/shared';
import type { ReaderTheme } from '@omnipdf/shared';
import type { ReaderThemePresentation } from '../lib/format';
import { getReaderThemePresentation } from '../lib/format';
import { MAX_REFLOW_FONT_SIZE, MIN_REFLOW_FONT_SIZE, type ReaderPreferences } from '../lib/reader';
import { useIsDesktopLayout } from '../lib/layout';
import { ReaderTypographyPopover } from './ReaderTypographyPopover';

const THEME_LABELS: Record<ReaderTheme, string> = {
  light: 'Claro',
  sepia: 'Sepia',
  dark: 'Oscuro',
  inverted: 'Invertido',
};

export interface ReaderSettingsPanelProps {
  open: boolean;
  presentation: ReaderThemePresentation;
  readingMode: 'pdf' | 'reflow';
  theme: ReaderTheme;
  protectImages: boolean;
  fitWidth: boolean;
  zoom: number;
  zoomMin?: number;
  zoomMax?: number;
  currentPage: number;
  pageCount: number;
  jumpValue: string;
  prefs: ReaderPreferences;
  onThemeSelect: (theme: ReaderTheme) => void;
  onProtectImagesToggle: (checked: boolean) => void;
  onFitWidthToggle: () => void;
  onZoomChange: (zoom: number) => void;
  onJumpValueChange: (value: string) => void;
  onJumpSubmit: (e: FormEvent) => void;
  onChangeFontSize?: (nextSize: number) => void;
  onUpdatePrefs: (patch: Partial<ReaderPreferences>) => void;
  onResetPrefs: () => void;
  onClose: () => void;
  onDismiss?: () => void;
}

export function ReaderSettingsPanel({
  open,
  presentation,
  readingMode,
  theme,
  protectImages,
  fitWidth,
  zoom,
  zoomMin = 0.25,
  zoomMax = 5,
  currentPage,
  pageCount,
  jumpValue,
  prefs,
  onThemeSelect,
  onProtectImagesToggle,
  onFitWidthToggle,
  onZoomChange,
  onJumpValueChange,
  onJumpSubmit,
  onChangeFontSize,
  onUpdatePrefs,
  onResetPrefs,
  onClose,
  onDismiss,
}: ReaderSettingsPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const desktopLayout = useIsDesktopLayout();

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (panelRef.current?.contains(target)) {
        return;
      }
      if ((target as HTMLElement).closest?.('[data-testid="reader-typography-toggle"]')) {
        return;
      }
      (onDismiss ?? onClose)();
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open, onClose, onDismiss]);

  if (!open) {
    return null;
  }

  return (
    <div
      ref={panelRef}
      data-testid="reader-settings-panel"
      role="dialog"
      aria-label="Ajustes de lectura"
      className={`z-40 w-full rounded-xl border p-3.5 text-xs max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:max-h-[55vh] max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:rounded-t-2xl ${presentation.popoverClass}`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Ajustes de lectura</h2>
        <button
          type="button"
          aria-label="Cerrar ajustes de lectura"
          onClick={onClose}
          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border lg:min-h-0 lg:min-w-0 lg:p-1 ${presentation.controlClass}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3">
        <div>
          <p className={`mb-1.5 text-[11px] font-medium ${presentation.mutedTextClass}`}>Tema</p>
          <div
            className={`inline-flex flex-wrap rounded-lg border p-0.5 ${presentation.borderClass}`}
          >
            {READER_THEMES.map((item) => {
              const active = theme === item;
              const swatch = getReaderThemePresentation(item, protectImages).swatchClass;
              return (
                <button
                  key={item}
                  type="button"
                  data-testid={`theme-${item}`}
                  aria-pressed={active}
                  onClick={() => onThemeSelect(item)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition lg:min-h-0 ${
                    active ? presentation.accentClass : 'hover:bg-current/10'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full border ${swatch}`} />
                  <span>{THEME_LABELS[item]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label
          className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition lg:min-h-0 ${presentation.controlClass}`}
        >
          <input
            type="checkbox"
            data-testid="protect-images-toggle"
            checked={protectImages}
            onChange={(e) => onProtectImagesToggle(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-emerald-600"
          />
          <Shield className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
          <span>Proteger imágenes</span>
        </label>

        {readingMode === 'pdf' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="fit-width-toggle"
              aria-pressed={fitWidth}
              onClick={onFitWidthToggle}
              className={`inline-flex min-h-[40px] items-center rounded-lg border px-2.5 py-1 text-xs font-medium transition lg:min-h-0 ${
                fitWidth ? presentation.accentClass : presentation.controlClass
              }`}
            >
              Ajustar ancho
            </button>
            <button
              type="button"
              aria-label="Alejar zoom"
              onClick={() => onZoomChange(Math.max(zoomMin, Math.round((zoom - 0.15) * 100) / 100))}
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border lg:min-h-0 lg:min-w-0 lg:p-1.5 ${presentation.controlClass}`}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onZoomChange(1)}
              className={`inline-flex min-h-[40px] min-w-[46px] items-center justify-center rounded-lg border px-1.5 py-1 text-xs font-medium transition lg:min-h-0 ${presentation.controlClass}`}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Acercar zoom"
              onClick={() => onZoomChange(Math.min(zoomMax, Math.round((zoom + 0.15) * 100) / 100))}
              className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border lg:min-h-0 lg:min-w-0 lg:p-1.5 ${presentation.controlClass}`}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <form onSubmit={onJumpSubmit} className="flex items-center gap-1.5">
          <label
            className={`text-[11px] font-medium ${presentation.mutedTextClass}`}
            htmlFor="reader-jump-page"
          >
            Ir a página
          </label>
          <input
            id="reader-jump-page"
            type="number"
            min={1}
            max={pageCount}
            aria-label="Ir a página"
            value={jumpValue}
            onChange={(e) => onJumpValueChange(e.target.value)}
            className={`min-h-[40px] w-14 rounded-md border px-1.5 py-1 text-center text-xs focus:outline-none lg:min-h-0 ${presentation.inputClass}`}
          />
          <button
            type="submit"
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md border px-2 py-1 text-xs font-medium transition lg:min-h-0 lg:min-w-0 ${presentation.controlClass}`}
          >
            Ir
          </button>
          <span className={presentation.mutedTextClass}>
            {currentPage} / {pageCount}
          </span>
        </form>

        {readingMode === 'reflow' && onChangeFontSize && !desktopLayout && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="reflow-font-decrease"
              aria-label="Reducir tamaño de letra"
              onClick={() => onChangeFontSize(Math.max(MIN_REFLOW_FONT_SIZE, prefs.fontSize - 2))}
              className={`inline-flex min-h-[40px] items-center rounded-md border px-2 py-0.5 text-xs font-semibold transition lg:min-h-0 ${presentation.controlClass}`}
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
              className={`inline-flex min-h-[40px] items-center rounded-md border px-2 py-0.5 text-xs font-semibold transition lg:min-h-0 ${presentation.controlClass}`}
            >
              A+
            </button>
          </div>
        )}

        <ReaderTypographyPopover
          open
          embedded
          prefs={prefs}
          presentation={presentation}
          onUpdatePrefs={onUpdatePrefs}
          onResetPrefs={onResetPrefs}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
