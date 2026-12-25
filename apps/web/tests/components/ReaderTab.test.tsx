import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Document, UpdateDocumentInput } from '@omnipdf/shared';
import { createPdfJsMock, sampleAnnotation, sampleDoc1 } from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { ReaderTab } from '../../src/components/ReaderTab';

function StatefulReaderHarness({
  onPatchSpy,
  onBurnSpy,
}: {
  onPatchSpy: (patch: UpdateDocumentInput) => void;
  onBurnSpy: () => void;
}) {
  const [doc, setDoc] = useState<Document>(sampleDoc1);
  const [page, setPage] = useState(1);

  return (
    <ReaderTab
      document={doc}
      fileUrl="/api/documents/doc-1/file"
      currentPage={page}
      onChangePage={(nextPage) => {
        setPage(nextPage);
        const patch: UpdateDocumentInput = { currentPage: nextPage };
        onPatchSpy(patch);
        setDoc((prev) => ({ ...prev, currentPage: nextPage }));
      }}
      annotations={[sampleAnnotation]}
      onUpdateDocument={async (patch) => {
        onPatchSpy(patch);
        setDoc((prev) => ({
          ...prev,
          ...(patch.readerTheme ? { readerTheme: patch.readerTheme } : {}),
          ...(patch.protectImages !== undefined ? { protectImages: patch.protectImages } : {}),
          ...(patch.zoom !== undefined ? { zoom: patch.zoom } : {}),
        }));
      }}
      onCreateAnnotation={vi.fn().mockResolvedValue(undefined)}
      onUpdateAnnotation={vi.fn().mockResolvedValue(undefined)}
      onDeleteAnnotation={vi.fn().mockResolvedValue(undefined)}
      onBurnAnnotations={async () => {
        onBurnSpy();
      }}
      onNotify={vi.fn()}
    />
  );
}

describe('ReaderTab — temas de lectura, proteger imágenes y persistencia PATCH', () => {
  it('cambia entre los 4 temas y persiste readerTheme y protectImages', async () => {
    const user = userEvent.setup();
    const patchSpy = vi.fn();
    const burnSpy = vi.fn();

    render(<StatefulReaderHarness onPatchSpy={patchSpy} onBurnSpy={burnSpy} />);

    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 1 / 4');

    await user.click(screen.getByTestId('reader-typography-toggle'));
    expect(screen.getByTestId('reader-settings-panel')).toBeInTheDocument();

    // Switch to dark theme
    await user.click(screen.getByTestId('theme-dark'));
    expect(patchSpy).toHaveBeenCalledWith({ readerTheme: 'dark' });
    expect(screen.getByTestId('reader-canvas-stage')).toHaveAttribute('data-theme', 'dark');

    const filterBeforeProtect = screen.getByTestId('reader-canvas-filter-layer').style.filter;
    expect(filterBeforeProtect).toContain('invert');

    // Enable protect images
    const protectToggle = screen.getByTestId('protect-images-toggle');
    await user.click(protectToggle);
    expect(patchSpy).toHaveBeenCalledWith({ protectImages: true });
    expect(screen.getByTestId('reader-canvas-stage')).toHaveAttribute(
      'data-protect-images',
      'true',
    );
    const filterAfterProtect = screen.getByTestId('reader-canvas-filter-layer').style.filter;
    expect(filterAfterProtect).not.toBe(filterBeforeProtect);
    expect(filterAfterProtect).not.toContain('invert');

    // Switch to sepia & inverted
    await user.click(screen.getByTestId('theme-sepia'));
    expect(patchSpy).toHaveBeenCalledWith({ readerTheme: 'sepia' });

    await user.click(screen.getByTestId('theme-inverted'));
    expect(patchSpy).toHaveBeenCalledWith({ readerTheme: 'inverted' });
  });

  it('navega de página actualizando indicador y progreso, y permite quemar anotaciones', async () => {
    const user = userEvent.setup();
    const patchSpy = vi.fn();
    const burnSpy = vi.fn();

    render(<StatefulReaderHarness onPatchSpy={patchSpy} onBurnSpy={burnSpy} />);

    await user.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByTestId('reader-page-indicator')).toHaveTextContent('Página 2 / 4');
    expect(patchSpy).toHaveBeenCalledWith({ currentPage: 2 });

    await user.click(screen.getByTestId('burn-annotations-btn'));
    expect(burnSpy).toHaveBeenCalledTimes(1);
  });
});
