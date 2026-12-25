import { AlignLeft, ChevronLeft, ChevronRight, FileImage, Maximize2 } from 'lucide-react';
import type { ReaderThemePresentation } from '../lib/format';
import type { ReadingMode } from './ReaderTab';

export interface MobileReaderBottomBarProps {
  currentPage: number;
  pageCount: number;
  readingMode: ReadingMode;
  presentation: ReaderThemePresentation;
  onPrev: () => void;
  onNext: () => void;
  onToggleMode: () => void;
  onOpenZen: () => void;
}

export function MobileReaderBottomBar({
  currentPage,
  pageCount,
  readingMode,
  presentation,
  onPrev,
  onNext,
  onToggleMode,
  onOpenZen,
}: MobileReaderBottomBarProps) {
  return (
    <div
      data-testid="mobile-reader-bottom-bar"
      className={`fixed right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 shadow-2xl backdrop-blur-md lg:hidden ${presentation.chromeClass}`}
    >
      <button
        type="button"
        aria-label="Página anterior móvil"
        disabled={currentPage <= 1}
        onClick={onPrev}
        className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl border disabled:opacity-40 ${presentation.controlClass}`}
      >
        <ChevronLeft className="h-5 w-5" />
      </button>

      <span className="text-xs font-semibold">
        {currentPage} / {pageCount}
      </span>

      <button
        type="button"
        aria-label="Página siguiente móvil"
        disabled={currentPage >= pageCount}
        onClick={onNext}
        className={`inline-flex min-h-[40px] min-w-[44px] items-center justify-center rounded-xl border disabled:opacity-40 ${presentation.controlClass}`}
      >
        <ChevronRight className="h-5 w-5" />
      </button>

      <button
        type="button"
        onClick={onToggleMode}
        className={`inline-flex min-h-[40px] min-w-[40px] items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${presentation.controlClass}`}
      >
        {readingMode === 'pdf' ? (
          <>
            <AlignLeft className="h-3.5 w-3.5" />
            <span>Texto</span>
          </>
        ) : (
          <>
            <FileImage className="h-3.5 w-3.5" />
            <span>PDF</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={onOpenZen}
        aria-label="Abrir lectura inmersiva móvil"
        className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl ${presentation.accentClass}`}
      >
        <Maximize2 className="h-4 w-4" />
      </button>
    </div>
  );
}
