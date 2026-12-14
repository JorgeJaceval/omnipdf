import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  jsonResponse,
  sampleDiffResult,
  sampleDoc1,
  sampleDoc2,
  sampleVersions,
} from '../mocks/fixtures';
import { WorkbenchTab } from '../../src/components/WorkbenchTab';

describe('WorkbenchTab — marca de agua, redacción, compresión, diff e historial', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url === '/api/documents/doc-1/workbench/watermark' && method === 'POST') {
        const newVer = {
          ...sampleVersions[0]!,
          id: 'ver-3',
          versionNumber: 3,
          operation: 'watermark',
        };
        return jsonResponse({ document: sampleDoc1, version: newVer });
      }

      if (url === '/api/documents/doc-1/workbench/compress' && method === 'POST') {
        const newVer = {
          ...sampleVersions[0]!,
          id: 'ver-4',
          versionNumber: 4,
          operation: 'compress',
        };
        return jsonResponse({
          document: { ...sampleDoc1, sizeBytes: 180_000 },
          version: newVer,
          stats: {
            originalBytes: 240_000,
            compressedBytes: 180_000,
            savedBytes: 60_000,
          },
        });
      }

      if (url === '/api/documents/doc-1/workbench/diff' && method === 'POST') {
        return jsonResponse({ diff: sampleDiffResult });
      }

      return jsonResponse({});
    });

    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('aplica marca de agua, muestra aviso de redacción visual y muestra estadísticas de compresión', async () => {
    const user = userEvent.setup();
    const onDocumentMutated = vi.fn();

    render(
      <WorkbenchTab
        document={sampleDoc1}
        documents={[sampleDoc1, sampleDoc2]}
        activeWorkspaceId="ws-1"
        versions={sampleVersions}
        onDocumentMutated={onDocumentMutated}
        onDocumentCreated={vi.fn()}
        onRestoreVersion={vi.fn().mockResolvedValue(undefined)}
        onNotify={vi.fn()}
      />,
    );

    // Clear visual redaction warning banner is present
    expect(screen.getByTestId('redact-visual-warning')).toHaveTextContent(
      /redacción visual mediante superposición opaca/i,
    );

    // Watermark
    const wmInput = screen.getByLabelText('Texto de marca de agua');
    await user.clear(wmInput);
    await user.type(wmInput, 'BORRADOR INTERNO');
    await user.click(screen.getByTestId('workbench-watermark-submit'));

    await waitFor(() => {
      expect(onDocumentMutated).toHaveBeenCalledWith(
        sampleDoc1,
        expect.objectContaining({ versionNumber: 3, operation: 'watermark' }),
      );
    });

    // Compress
    await user.click(screen.getByTestId('workbench-compress-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('compress-stats-result')).toBeInTheDocument();
    });
    expect(screen.getByTestId('compress-stats-result')).toHaveTextContent('234.4 KB');
    expect(screen.getByTestId('compress-stats-result')).toHaveTextContent('175.8 KB');
    expect(screen.getByTestId('compress-stats-result')).toHaveTextContent('58.6 KB');
  });

  it('compara dos PDFs mostrando hunks visuales y restaura una versión del historial', async () => {
    const user = userEvent.setup();
    const onRestoreVersion = vi.fn().mockResolvedValue(undefined);

    render(
      <WorkbenchTab
        document={sampleDoc1}
        documents={[sampleDoc1, sampleDoc2]}
        activeWorkspaceId="ws-1"
        versions={sampleVersions}
        onDocumentMutated={vi.fn()}
        onDocumentCreated={vi.fn()}
        onRestoreVersion={onRestoreVersion}
        onNotify={vi.fn()}
      />,
    );

    // Diff
    await user.click(screen.getByTestId('workbench-diff-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('workbench-diff-result')).toBeInTheDocument();
    });

    expect(screen.getByText('Nueva cláusula verificada 2026')).toBeInTheDocument();
    expect(screen.getByText('Versión anterior obsoleta')).toBeInTheDocument();
    expect(screen.getByText('Línea común del informe')).toBeInTheDocument();

    // Version history restore
    await user.click(screen.getByTestId('version-restore-btn-ver-1'));
    expect(onRestoreVersion).toHaveBeenCalledWith('ver-1');
  });
});
