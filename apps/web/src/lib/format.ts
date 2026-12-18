import type { AnnotationType, ReaderTheme } from '@omnipdf/shared';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) {
    return '0 B';
  }
  const abs = Math.abs(bytes);
  const sign = bytes < 0 ? '-' : '';
  if (abs < 1024) {
    return `${sign}${abs} B`;
  }
  if (abs < 1024 * 1024) {
    return `${sign}${(abs / 1024).toFixed(1)} KB`;
  }
  return `${sign}${(abs / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export interface ReaderThemePresentation {
  label: string;
  isDark: boolean;
  shellClass: string;
  chromeClass: string;
  subtleSurfaceClass: string;
  controlClass: string;
  inputClass: string;
  popoverClass: string;
  mutedTextClass: string;
  borderClass: string;
  accentClass: string;
  progressTrackClass: string;
  progressFillClass: string;
  zenBackdropClass: string;
  swatchClass: string;
  stageClass: string;
  pageFilter: string;
  surfaceClass: string;
  reflowSurfaceClass: string;
  /** Aviso de éxito. El texto debe cumplir ≥4,5:1 sobre el fondo resultante (WCAG AA). */
  noticeSuccessClass: string;
  /** Aviso de error. El texto debe cumplir ≥4,5:1 sobre el fondo resultante (WCAG AA). */
  noticeErrorClass: string;
}

export function getReaderThemePresentation(
  theme: ReaderTheme,
  protectImages: boolean,
): ReaderThemePresentation {
  switch (theme) {
    case 'sepia':
      return {
        label: 'Sepia',
        isDark: false,
        shellClass: 'bg-[#ebe1cd] text-[#352a1d]',
        chromeClass: 'bg-[#f4ebd8]/95 text-[#352a1d] border-[#d6c6a8]',
        subtleSurfaceClass: 'bg-[#e6dac1] text-[#433524] border-[#cfbe9e]',
        controlClass:
          'border-[#cfbe9e] bg-[#f7f0e1] text-[#352a1d] hover:bg-[#eadfca] hover:border-amber-800/40',
        inputClass:
          'border-[#cfbe9e] bg-[#fbf6ea] text-[#352a1d] placeholder:text-[#8c7a62] focus:border-amber-800',
        popoverClass: 'border-[#d6c6a8] bg-[#f8f2e4] text-[#352a1d] shadow-xl',
        mutedTextClass: 'text-[#6e5c45]',
        borderClass: 'border-[#d6c6a8]',
        accentClass: 'bg-amber-800 text-amber-50 hover:bg-amber-900',
        progressTrackClass: 'bg-[#d6c6a8]',
        progressFillClass: 'bg-amber-800',
        zenBackdropClass: 'bg-[#eadfca] text-[#352a1d]',
        swatchClass: 'bg-[#f6eedc] border-amber-800/50',
        stageClass: 'bg-[#e5d8be] text-[#352a1d] border-[#d6c6a8]',
        pageFilter: protectImages
          ? 'sepia(0.22) brightness(0.97) contrast(0.98)'
          : 'sepia(0.38) brightness(0.95) contrast(0.95)',
        surfaceClass: 'bg-[#f6eedc] ring-amber-900/20',
        reflowSurfaceClass: 'bg-[#f6eedc] text-[#352a1d] ring-amber-900/20',
        noticeSuccessClass: 'border-[#9fb67f] bg-[#e6eed6] text-[#274418]',
        noticeErrorClass: 'border-[#d9a08a] bg-[#f6e0d4] text-[#7a2a14]',
      };
    case 'dark':
      return {
        label: 'Oscuro',
        isDark: true,
        shellClass: 'bg-[#141518] text-[#e4e6eb]',
        chromeClass: 'bg-[#1b1d22]/95 text-[#e4e6eb] border-zinc-800',
        subtleSurfaceClass: 'bg-[#22252b] text-zinc-200 border-zinc-700/80',
        controlClass: 'border-zinc-700 bg-[#23262d] text-zinc-100 hover:bg-[#2d313a]',
        inputClass:
          'border-zinc-700 bg-[#141518] text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500',
        popoverClass: 'border-zinc-700 bg-[#1e2025] text-[#e4e6eb] shadow-2xl',
        mutedTextClass: 'text-zinc-400',
        borderClass: 'border-zinc-800',
        accentClass: 'bg-emerald-600 text-white hover:bg-emerald-500',
        progressTrackClass: 'bg-zinc-800',
        progressFillClass: 'bg-emerald-400',
        zenBackdropClass: 'bg-[#141518] text-[#e4e6eb]',
        swatchClass: 'bg-[#1e2025] border-zinc-500',
        stageClass: 'bg-[#17191d] text-[#e4e6eb] border-zinc-800',
        pageFilter: protectImages
          ? 'brightness(0.84) contrast(1.04) sepia(0.05)'
          : 'invert(0.88) hue-rotate(180deg) contrast(0.94) brightness(0.96)',
        surfaceClass: 'bg-[#1e2025] ring-zinc-700/70',
        reflowSurfaceClass: 'bg-[#1e2025] text-[#e4e6eb] ring-zinc-700/60',
        noticeSuccessClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
        noticeErrorClass: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
      };
    case 'inverted':
      return {
        label: 'Invertido',
        isDark: true,
        shellClass: 'bg-[#09090b] text-zinc-100',
        chromeClass: 'bg-[#111114]/95 text-zinc-100 border-zinc-800',
        subtleSurfaceClass: 'bg-zinc-900 text-zinc-200 border-zinc-800',
        controlClass: 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800',
        inputClass:
          'border-zinc-700 bg-black text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500',
        popoverClass: 'border-zinc-700 bg-[#111114] text-zinc-100 shadow-2xl',
        mutedTextClass: 'text-zinc-400',
        borderClass: 'border-zinc-800',
        accentClass: 'bg-indigo-600 text-white hover:bg-indigo-500',
        progressTrackClass: 'bg-zinc-800',
        progressFillClass: 'bg-indigo-400',
        zenBackdropClass: 'bg-[#09090b] text-zinc-100',
        swatchClass: 'bg-black border-zinc-400',
        stageClass: 'bg-[#09090b] text-zinc-100 border-zinc-800',
        pageFilter: protectImages
          ? 'brightness(0.76) contrast(1.12) saturate(0.85)'
          : 'invert(1) hue-rotate(180deg)',
        surfaceClass: 'bg-[#111114] ring-zinc-800',
        reflowSurfaceClass: 'bg-[#0d0d10] text-zinc-100 ring-zinc-800',
        noticeSuccessClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
        noticeErrorClass: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
      };
    case 'light':
    default:
      return {
        label: 'Claro',
        isDark: false,
        shellClass: 'bg-[#f5f2eb] text-stone-900',
        chromeClass: 'bg-[#fbfaf7]/95 text-stone-900 border-stone-200/90',
        subtleSurfaceClass: 'bg-[#efeae0] text-stone-800 border-stone-300/80',
        controlClass: 'border-stone-300 bg-[#fbfaf7] text-stone-800 hover:bg-[#e8e2d5]',
        inputClass:
          'border-stone-300 bg-white text-stone-900 placeholder:text-stone-400 focus:border-emerald-700',
        popoverClass: 'border-stone-300 bg-[#fbfaf7] text-stone-900 shadow-xl',
        mutedTextClass: 'text-stone-600',
        borderClass: 'border-stone-300/80',
        accentClass: 'bg-emerald-700 text-white hover:bg-emerald-800',
        progressTrackClass: 'bg-stone-300/70',
        progressFillClass: 'bg-emerald-700',
        zenBackdropClass: 'bg-[#f2eee6] text-stone-900',
        swatchClass: 'bg-[#fbfaf7] border-stone-400',
        stageClass: 'bg-[#eae5da] text-stone-900 border-stone-300/80',
        pageFilter: 'none',
        surfaceClass: 'bg-[#fbfaf7] ring-stone-300/80',
        reflowSurfaceClass: 'bg-[#fbfaf7] text-[#1f2328] ring-stone-300/70',
        noticeSuccessClass: 'border-[#8cc7a0] bg-[#e2f2e7] text-[#0c4a2e]',
        noticeErrorClass: 'border-[#e39aa8] bg-[#fbe3e8] text-[#831d35]',
      };
  }
}

export const ANNOTATION_TYPE_LABELS: Record<AnnotationType, string> = {
  highlight: 'Subrayado',
  sticky: 'Nota adhesiva',
  area: 'Recuadro',
  freehand: 'Dibujo libre',
  text: 'Texto',
  signature: 'Firma',
};

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
