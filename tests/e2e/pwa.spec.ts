import { expect, test } from '@playwright/test';

test.describe('OmniPDF E2E — PWA installability & manifest/service worker delivery', () => {
  test('serves valid PWA manifest, icons, service worker, and install button in live shell', async ({
    page,
    request,
  }) => {
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()['cache-control']).toBe('no-cache');
    expect(manifestRes.headers()['content-type']).toContain('application/manifest+json');

    const manifest = (await manifestRes.json()) as {
      short_name: string;
      display: string;
      start_url: string;
      icons: Array<{ src: string }>;
    };
    expect(manifest.short_name).toBe('OmniPDF');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status()).toBe(200);
    }

    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['cache-control']).toBe('no-cache');
    expect(await swRes.text()).toContain('omnipdf-shell-v2');

    await page.goto('/');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
    await page.getByTestId('app-more-menu-toggle').click();
    await expect(page.getByTestId('install-pwa-btn')).toBeVisible();
  });
});
