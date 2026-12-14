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
  stageClass: string;
  pageFilter: string;
  surfaceClass: string;
  reflowSurfaceClass: string;
}

export function getReaderThemePresentation(
  theme: ReaderTheme,
  protectImages: boolean,
): ReaderThemePresentation {
  switch (theme) {
    case 'sepia':
      return {
        label: 'Sepia',
        stageClass: 'bg-[#e8dcc4] text-stone-900',
        pageFilter: protectImages
          ? 'sepia(0.22) brightness(0.97) contrast(0.98)'
          : 'sepia(0.38) brightness(0.95) contrast(0.95)',
        surfaceClass: 'bg-[#f7f0e1] ring-amber-900/20',
        reflowSurfaceClass: 'bg-[#f7f0e1] text-stone-900 ring-amber-900/20',
      };
    case 'dark':
      return {
        label: 'Oscuro',
        stageClass: 'bg-slate-950 text-slate-100',
        pageFilter: protectImages
          ? 'brightness(0.82) contrast(1.06) sepia(0.06)'
          : 'invert(0.9) hue-rotate(180deg) contrast(0.95)',
        surfaceClass: 'bg-slate-900 ring-slate-700',
        reflowSurfaceClass: 'bg-slate-900 text-slate-100 ring-slate-700',
      };
    case 'inverted':
      return {
        label: 'Invertido',
        stageClass: 'bg-black text-zinc-100',
        pageFilter: protectImages
          ? 'brightness(0.76) contrast(1.12) saturate(0.85)'
          : 'invert(1) hue-rotate(180deg)',
        surfaceClass: 'bg-zinc-950 ring-zinc-700',
        reflowSurfaceClass: 'bg-black text-zinc-100 ring-zinc-700',
      };
    case 'light':
    default:
      return {
        label: 'Claro',
        stageClass: 'bg-slate-200/80 text-slate-900',
        pageFilter: 'none',
        surfaceClass: 'bg-white ring-slate-300',
        reflowSurfaceClass: 'bg-white text-slate-900 ring-slate-300',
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
