import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPdfJsMock, jsonResponse, sampleWorkspace } from '../mocks/fixtures';

vi.mock('pdfjs-dist', () => createPdfJsMock());
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'mock-pdf-worker.mjs' }));

import { App } from '../../src/App';

describe('PWA installabilidad — botón Instalar App y eventos del navegador', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.history.pushState({}, '', '/');
    fetchMock.mockImplementation(async (input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('/api/workspaces')) {
        return jsonResponse({ workspaces: [sampleWorkspace] });
      }
      if (url.startsWith('/api/tags')) {
        return jsonResponse({ tags: [] });
      }
      if (url.startsWith('/api/collections')) {
        return jsonResponse({ collections: [] });
      }
      if (url.startsWith('/api/documents')) {
        return jsonResponse({ documents: [], total: 0 });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('muestra guía manual cuando beforeinstallprompt no está disponible', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByTestId('app-more-menu-toggle'));
    const btn = await screen.findByTestId('install-pwa-btn');
    await user.click(btn);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /Instalar.*Chrome\/Edge|pantalla de inicio/i,
    );
  });

  it('invoca prompt() nativo ante beforeinstallprompt y cambia a App instalada al aceptar', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByTestId('app-more-menu-toggle'));
    const btn = await screen.findByTestId('install-pwa-btn');
    const promptFn = vi.fn(async () => {});
    const installEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      platforms: string[];
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
      prompt: () => Promise<void>;
    };
    installEvent.platforms = ['web'];
    installEvent.prompt = promptFn;
    installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    await user.click(btn);

    await waitFor(() => {
      expect(promptFn).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByTestId('pwa-installed-badge')).toHaveTextContent('App instalada');
  });
});
