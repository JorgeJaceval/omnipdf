import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createPdfJsMock, sampleDoc1 } from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { PageStudioTab } from '../../src/components/PageStudioTab';

describe('PageStudioTab — reordenación, rotación, eliminación y división rápida', () => {
  it('reordena, rota +90° y elimina páginas enviando operations exactas al aplicar', async () => {
    const user = userEvent.setup();
    const onApplyStudio = vi.fn().mockResolvedValue(undefined);
    const onSplitPdf = vi.fn().mockResolvedValue(undefined);

    render(
      <PageStudioTab
        document={sampleDoc1}
        fileUrl="/api/documents/doc-1/file"
        onApplyStudio={onApplyStudio}
        onSplitPdf={onSplitPdf}
      />,
    );

    expect(screen.getByTestId('studio-page-card-1')).toBeInTheDocument();
    expect(screen.getByTestId('studio-page-card-4')).toBeInTheDocument();

    // Move page 1 right -> [2, 1, 3, 4]
    await user.click(screen.getByRole('button', { name: 'Mover página 1 a la derecha' }));

    // Rotate page 1 twice -> 180°
    const rotateP1 = screen.getByRole('button', { name: 'Rotar página 1 90 grados' });
    await user.click(rotateP1);
    await user.click(rotateP1);

    // Mark page 4 for deletion -> remaining [2, 1 (180°), 3]
    await user.click(screen.getByRole('button', { name: 'Marcar página 4 para eliminar' }));

    await user.click(screen.getByTestId('apply-page-studio-btn'));

    expect(onApplyStudio).toHaveBeenCalledTimes(1);
    expect(onApplyStudio).toHaveBeenCalledWith({
      operations: [
        { page: 2, rotation: 0 },
        { page: 1, rotation: 180 },
        { page: 3, rotation: 0 },
      ],
    });
  });

  it('valida rango inválido y permite extraer por rango válido', async () => {
    const user = userEvent.setup();
    const onSplitPdf = vi.fn().mockResolvedValue(undefined);

    render(
      <PageStudioTab
        document={sampleDoc1}
        fileUrl="/api/documents/doc-1/file"
        onApplyStudio={vi.fn().mockResolvedValue(undefined)}
        onSplitPdf={onSplitPdf}
      />,
    );

    const rangeInput = screen.getByLabelText('Rango de páginas a extraer');
    await user.clear(rangeInput);
    await user.type(rangeInput, '1-99');
    await user.click(screen.getByRole('button', { name: 'Extraer nuevo PDF' }));

    expect(onSplitPdf).not.toHaveBeenCalled();
    expect(screen.getByText(/exceeds total pages/i)).toBeInTheDocument();

    await user.clear(rangeInput);
    await user.type(rangeInput, '1-2, 4');
    await user.click(screen.getByRole('button', { name: 'Extraer nuevo PDF' }));

    expect(onSplitPdf).toHaveBeenCalledWith('1-2, 4', undefined);
  });
});
