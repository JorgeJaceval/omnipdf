import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPdfJsMock,
  jsonResponse,
  sampleAnnotation,
  sampleDoc1,
  sampleShareActive,
} from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { App } from '../../src/App';
import { PublicShareView } from '../../src/components/PublicShareView';
import { ShareTab } from '../../src/components/ShareTab';

describe('ShareTab — creación de enlace, QR SVG local y revocación', () => {
  it('crea enlace compartido, renderiza código QR en SVG puro y permite revocar', async () => {
    const user = userEvent.setup();
    const onCreateShare = vi.fn().mockResolvedValue(undefined);
    const onRevokeShare = vi.fn().mockResolvedValue(undefined);

    render(
      <ShareTab
        document={sampleDoc1}
        shares={[sampleShareActive]}
        onCreateShare={onCreateShare}
        onRevokeShare={onRevokeShare}
        onNotify={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('create-share-btn'));
    expect(onCreateShare).toHaveBeenCalledWith({
      allowAnnotations: true,
      allowDownload: true,
    });

    // Pure SVG QR code without external APIs
    const qrSvg = screen.getByTestId('share-qr-svg');
    expect(qrSvg.tagName.toLowerCase()).toBe('svg');
    expect(qrSvg.querySelectorAll('rect').length).toBeGreaterThan(20);

    // Revoke share
    await user.click(screen.getByRole('button', { name: 'Revocar' }));
    expect(onRevokeShare).toHaveBeenCalledWith('share-1');
  });
});

describe('PublicShareView — vista pública activa vs restringida vs revocada/expirada', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('muestra documento solo lectura con descarga y anotaciones cuando están habilitadas', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        share: sampleShareActive,
        document: sampleDoc1,
        annotations: [sampleAnnotation],
      }),
    );

    render(<PublicShareView token="tok_active_123456" />);

    expect(await screen.findByText('Revisión externa')).toBeInTheDocument();
    expect(screen.getByText('Solo lectura')).toBeInTheDocument();
    expect(screen.getByTestId('public-share-download-btn')).toHaveAttribute(
      'href',
      '/api/public/shares/tok_active_123456/file?download=1',
    );
    expect(screen.getByTestId('public-share-annotations')).toBeInTheDocument();
    expect(screen.getByText('Punto clave sobre FTS5')).toBeInTheDocument();
  });

  it('oculta descarga y anotaciones cuando allowDownload y allowAnnotations son false', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        share: {
          ...sampleShareActive,
          allowDownload: false,
          allowAnnotations: false,
        },
        document: sampleDoc1,
        annotations: [sampleAnnotation],
      }),
    );

    render(<PublicShareView token="tok_restricted_123" />);

    expect(await screen.findByText('Revisión externa')).toBeInTheDocument();
    expect(screen.queryByTestId('public-share-download-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('public-share-annotations')).not.toBeInTheDocument();
    expect(screen.getByText('Descarga deshabilitada')).toBeInTheDocument();
  });

  it('muestra mensaje claro cuando el enlace está revocado, expirado o no existe (410/404)', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ error: 'El enlace compartido ha sido revocado o expiró' }, 410),
    );

    render(<PublicShareView token="tok_revoked_999" />);

    await waitFor(() => {
      expect(screen.getByTestId('public-share-error')).toBeInTheDocument();
    });
    expect(screen.getByText(/ha sido revocado, ha expirado o no existe/i)).toBeInTheDocument();
  });

  it('enruta /share/:token desde App hacia PublicShareView', async () => {
    window.history.pushState({}, '', '/share/tok_routed_456');
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        share: { ...sampleShareActive, token: 'tok_routed_456' },
        document: sampleDoc1,
        annotations: [],
      }),
    );

    render(<App />);

    expect(await screen.findByTestId('public-share-view')).toBeInTheDocument();
    expect(await screen.findByText('Revisión externa')).toBeInTheDocument();
  });
});
