import { expect, test, devices } from '@playwright/test';
import { buildSamplePdf as createSamplePdf } from './helpers';

test.use({
  ...devices['Pixel 5'],
  viewport: { width: 393, height: 852 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2.75,
});

test.describe('OmniPDF E2E — visor PDF móvil sin cartel ni deformación', () => {
  test('dibuja la página hasta el borde derecho, sin cartel ni errores, y conserva la proporción al ampliar', async ({
    page,
    request,
  }) => {
    const createdDocIds: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => {
      consoleErrors.push(err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    try {
      const pdfBytes = await createSamplePdf(
        [
          'Pagina uno del visor movil con texto suficiente para ocupar el ancho.',
          'Pagina dos para comprobar que el render no deja el cartel pegado.',
        ],
        { title: 'Visor Movil Zoom' },
      );

      const uploadRes = await request.post('/api/documents', {
        multipart: {
          file: {
            name: 'mobile-pdf-render.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdfBytes),
          },
          title: 'Visor Movil Zoom',
        },
      });
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      createdDocIds.push(doc.id);

      await page.goto(`/?doc=${encodeURIComponent(doc.id)}&mode=pdf`);
      const stage = page.getByTestId('reader-canvas-stage');
      await expect(stage).toBeVisible();
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect(page.getByText(/Zoom \d+%/)).toHaveCount(0);
      await expect(page.getByText(/Página 1 de 2/)).toHaveCount(0);

      const canvas = stage.locator('canvas');
      await expect(canvas).toBeVisible();

      const sample = await canvas.evaluate((node) => {
        const canvasEl = node as HTMLCanvasElement;
        const ctx = canvasEl.getContext('2d');
        if (!ctx) {
          return { ok: false, reason: 'no-context', ratio: 0, rightInk: false };
        }
        const { width, height } = canvasEl;
        const right = ctx.getImageData(Math.max(0, width - 2), Math.floor(height / 2), 1, 1).data;
        let rightDrawn = right[3]! > 0;
        if (!rightDrawn) {
          for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 40))) {
            const px = ctx.getImageData(Math.max(0, width - 2), y, 1, 1).data;
            if (px[3]! > 0) {
              rightDrawn = true;
              break;
            }
          }
        }
        return {
          ok: width > 0 && height > 0,
          ratio: canvasEl.clientWidth / Math.max(1, canvasEl.clientHeight),
          rightDrawn,
          cssWidth: canvasEl.clientWidth,
          cssHeight: canvasEl.clientHeight,
        };
      });

      expect(sample.ok).toBe(true);
      expect(sample.rightDrawn).toBe(true);

      const baseRatio = sample.ratio;

      await page.getByTestId('reader-typography-toggle').click();
      await page.getByRole('button', { name: 'Acercar zoom' }).click();
      await page.getByRole('button', { name: 'Acercar zoom' }).click();
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const zoomed = await canvas.evaluate((node) => {
        const canvasEl = node as HTMLCanvasElement;
        return {
          ratio: canvasEl.clientWidth / Math.max(1, canvasEl.clientHeight),
          cssWidth: canvasEl.clientWidth,
        };
      });
      expect(Math.abs(zoomed.ratio - baseRatio)).toBeLessThan(0.03);
      expect(zoomed.cssWidth).toBeGreaterThan(sample.cssWidth - 1);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);

      expect(consoleErrors).toEqual([]);
    } finally {
      for (const id of createdDocIds) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });
});
