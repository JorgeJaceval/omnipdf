import { expect, test, devices, type APIRequestContext, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

const { defaultBrowserType: _mobileBrowser, ...pixel5Config } = devices['Pixel 5'];
const { defaultBrowserType: _desktopBrowser, ...desktopChromeConfig } = devices['Desktop Chrome'];

interface PageSpec {
  width: number;
  height: number;
  rotate?: 0 | 90 | 180 | 270;
  color: [number, number, number];
  label: string;
  heavyVectorCount?: number;
}

async function createCustomPdf(specs: PageSpec[], title = 'Adversarial PDF'): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  for (const spec of specs) {
    const page = pdfDoc.addPage([spec.width, spec.height]);
    if (spec.rotate) {
      page.setRotation(degrees(spec.rotate));
    }
    const [r, g, b] = spec.color;
    page.drawRectangle({
      x: 0,
      y: 0,
      width: spec.width,
      height: spec.height,
      color: rgb(r, g, b),
    });
    if (spec.heavyVectorCount && spec.heavyVectorCount > 0) {
      for (let i = 0; i < spec.heavyVectorCount; i += 1) {
        page.drawRectangle({
          x: (i * 7) % Math.max(20, spec.width - 20),
          y: (i * 11) % Math.max(20, spec.height - 20),
          width: 14,
          height: 14,
          color: rgb(Math.max(0, r - 0.05), Math.max(0, g - 0.05), Math.max(0, b - 0.05)),
          opacity: 0.4,
        });
      }
    }
    page.drawText(spec.label, {
      x: 24,
      y: spec.height - 48,
      size: 18,
      font,
      color: rgb(0.05, 0.05, 0.05),
    });
  }

  return pdfDoc.save();
}

async function uploadPdf(
  request: APIRequestContext,
  bytes: Uint8Array,
  title: string,
  filename = 'adversarial.pdf',
): Promise<string> {
  const res = await request.post('/api/documents', {
    multipart: {
      file: {
        name: filename,
        mimeType: 'application/pdf',
        buffer: Buffer.from(bytes),
      },
      title,
    },
  });
  expect(res.status()).toBe(201);
  const json = (await res.json()) as { document: { id: string } };
  return json.document.id;
}

async function sampleCanvasCenterRgb(
  page: Page,
  selector = '[data-testid="reader-canvas-stage"] canvas',
) {
  return page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const canvas = node as HTMLCanvasElement;
      const ctx = canvas.getContext('2d');
      if (!ctx || canvas.width === 0 || canvas.height === 0) {
        return {
          r: -1,
          g: -1,
          b: -1,
          a: 0,
          width: canvas.width,
          height: canvas.height,
          cssW: canvas.clientWidth,
          cssH: canvas.clientHeight,
        };
      }
      const px = ctx.getImageData(
        Math.floor(canvas.width / 2),
        Math.floor(canvas.height / 2),
        1,
        1,
      ).data;
      return {
        r: px[0] ?? 0,
        g: px[1] ?? 0,
        b: px[2] ?? 0,
        a: px[3] ?? 0,
        width: canvas.width,
        height: canvas.height,
        cssW: canvas.clientWidth,
        cssH: canvas.clientHeight,
      };
    });
}

async function dispatchSwipe(
  page: Page,
  selector: string,
  startX: number,
  endX: number,
  y: number,
) {
  await page.locator(selector).evaluate(
    (el, { sx, ex, py }) => {
      const makeTouch = (x: number, yPos: number, id = 1) =>
        new Touch({ identifier: id, target: el, clientX: x, clientY: yPos, pageX: x, pageY: yPos });
      const tStart = makeTouch(sx, py);
      el.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          touches: [tStart],
          targetTouches: [tStart],
          changedTouches: [tStart],
        }),
      );
      const tEnd = makeTouch(ex, py);
      el.dispatchEvent(
        new TouchEvent('touchend', {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [tEnd],
        }),
      );
    },
    { sx: startX, ex: endX, py: y },
  );
}

async function dispatchPinch(page: Page, selector: string) {
  await page.locator(selector).evaluate((el) => {
    const t1 = new Touch({
      identifier: 1,
      target: el,
      clientX: 120,
      clientY: 250,
      pageX: 120,
      pageY: 250,
    });
    const t2 = new Touch({
      identifier: 2,
      target: el,
      clientX: 220,
      clientY: 250,
      pageX: 220,
      pageY: 250,
    });
    el.dispatchEvent(
      new TouchEvent('touchstart', {
        bubbles: true,
        cancelable: true,
        touches: [t1, t2],
        targetTouches: [t1, t2],
        changedTouches: [t1, t2],
      }),
    );
    const t1End = new Touch({
      identifier: 1,
      target: el,
      clientX: 60,
      clientY: 250,
      pageX: 60,
      pageY: 250,
    });
    const t2End = new Touch({
      identifier: 2,
      target: el,
      clientX: 280,
      clientY: 250,
      pageX: 280,
      pageY: 250,
    });
    el.dispatchEvent(
      new TouchEvent('touchend', {
        bubbles: true,
        cancelable: true,
        touches: [],
        targetTouches: [],
        changedTouches: [t1End, t2End],
      }),
    );
  });
}

function relativeLuminance(r: number, g: number, b: number): number {
  const srgb = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0]! + 0.7152 * srgb[1]! + 0.0722 * srgb[2]!;
}

function contrastRatio(c1: [number, number, number], c2: [number, number, number]): number {
  const l1 = relativeLuminance(...c1);
  const l2 = relativeLuminance(...c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test.describe('Adversarial E2E — Móvil (isMobile, hasTouch, DPR 2.75)', () => {
  test.use({
    ...pixel5Config,
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.75,
  });

  test('A1: pasar páginas muy rápido + distinto tamaño + rotación propia en visor PDF', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.2, 0.2], label: 'P1 ROJO RETRATO' },
        { width: 800, height: 400, color: [0.2, 0.85, 0.2], label: 'P2 VERDE APAISADO' },
        {
          width: 400,
          height: 600,
          rotate: 90,
          color: [0.2, 0.3, 0.95],
          label: 'P3 AZUL ROTADO 90',
        },
        { width: 500, height: 700, color: [0.95, 0.85, 0.15], label: 'P4 AMARILLO' },
        { width: 700, height: 350, color: [0.15, 0.85, 0.9], label: 'P5 CIAN' },
        { width: 400, height: 600, color: [0.9, 0.2, 0.85], label: 'P6 MAGENTA' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Paginas Variadas');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect(page.getByText(/Zoom \d+%/)).toHaveCount(0);

      const nextBtn = page.getByRole('button', { name: 'Página siguiente móvil' });
      for (let i = 0; i < 5; i += 1) {
        await nextBtn.click();
      }
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 6 / 6');
      await expect(page.getByTestId('pdf-render-error')).toHaveCount(0);
      await expect(page.getByText(/Zoom \d+%/)).toHaveCount(0);

      await expect
        .poll(
          async () => {
            const s = await sampleCanvasCenterRgb(page);
            return s.r > 180 && s.g < 100 && s.b > 170 && s.cssH > s.cssW;
          },
          { timeout: 10000 },
        )
        .toBe(true);

      const prevBtn = page.getByRole('button', { name: 'Página anterior móvil' });
      for (let i = 0; i < 4; i += 1) {
        await prevBtn.click();
      }
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 6');
      await expect
        .poll(
          async () => {
            const s = await sampleCanvasCenterRgb(page);
            return s.g > 170 && s.r < 100 && s.cssW > s.cssH * 1.8;
          },
          { timeout: 10000 },
        )
        .toBe(true);

      await nextBtn.click();
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 3 / 6');
      await expect
        .poll(
          async () => {
            const s = await sampleCanvasCenterRgb(page);
            return s.b > 180 && s.r < 100 && s.cssW > s.cssH;
          },
          { timeout: 10000 },
        )
        .toBe(true);

      expect(errors).toEqual([]);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A2: zoom y cambio de tamaño durante la carga + zoom máximo (500%, DPR 2.75) acotado y scroll izquierdo', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      const pdfBytes = await createCustomPdf([
        { width: 612, height: 792, color: [0.9, 0.9, 0.9], label: 'Zoom Test Page 1' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Zoom Maximo Test');
      created.push(docId);

      let releaseFile!: () => void;
      const fileGate = new Promise<void>((res) => {
        releaseFile = res;
      });
      let intercepted = false;
      await page.route(`**/api/documents/${docId}/file*`, async (route) => {
        if (!intercepted) {
          intercepted = true;
          await fileGate;
        }
        await route.continue();
      });

      const navPromise = page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('pdf-loading')).toBeVisible({ timeout: 10000 });

      await page.setViewportSize({ width: 360, height: 640 });
      await page.getByTestId('reader-typography-toggle').click();
      await page.getByRole('button', { name: 'Acercar zoom' }).click();
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();

      releaseFile();
      await navPromise;

      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect(page.getByTestId('pdf-render-error')).toHaveCount(0);
      await expect(page.getByText(/Zoom \d+%/)).toHaveCount(0);

      await page.setViewportSize({ width: 393, height: 852 });
      const patchRes = await request.patch(`/api/documents/${docId}`, { data: { zoom: 5 } });
      expect(patchRes.status()).toBe(200);
      await page.reload();
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await sampleCanvasCenterRgb(page)).cssW, { timeout: 10000 })
        .toBeGreaterThan(500);

      const metrics = await page
        .locator('[data-testid="reader-canvas-stage"]')
        .evaluate((stage) => {
          const canvas = stage.querySelector('canvas') as HTMLCanvasElement;
          stage.scrollLeft = 0;
          const stageRect = stage.getBoundingClientRect();
          const canvasRect = canvas.getBoundingClientRect();
          return {
            pxWidth: canvas.width,
            pxHeight: canvas.height,
            pixels: canvas.width * canvas.height,
            cssW: canvas.clientWidth,
            cssH: canvas.clientHeight,
            scrollWidth: stage.scrollWidth,
            clientWidth: stage.clientWidth,
            leftEdgeReachable: canvasRect.left >= stageRect.left - 1,
          };
        });

      expect(metrics.pixels).toBeGreaterThan(0);
      expect(metrics.pixels).toBeLessThanOrEqual(16_777_216);
      expect(Math.max(metrics.pxWidth, metrics.pxHeight)).toBeLessThanOrEqual(8192);
      expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
      expect(metrics.leftEdgeReachable).toBe(true);
      expect(Math.abs(metrics.cssW / metrics.cssH - 612 / 792)).toBeLessThan(0.03);
      expect(errors).toEqual([]);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A3: swipe/pinch con y sin desborde horizontal + caso límite zoom 1.04', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 600, height: 800, color: [0.92, 0.92, 0.92], label: 'Swipe P1' },
        { width: 600, height: 800, color: [0.85, 0.95, 0.85], label: 'Swipe P2' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Swipe Pinch Test');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      await dispatchPinch(page, '[data-testid="reader-canvas-stage"]');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');

      await dispatchSwipe(page, '[data-testid="reader-canvas-stage"]', 300, 100, 320);
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');

      await dispatchSwipe(page, '[data-testid="reader-canvas-stage"]', 100, 300, 320);
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');

      // Caso límite de overflowing: zoom 1.04 en fitWidth con p-2 (16px de padding vs margen -8 de overflowing)
      await request.patch(`/api/documents/${docId}`, { data: { currentPage: 1, zoom: 1.04 } });
      await page.reload();
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await sampleCanvasCenterRgb(page)).width, { timeout: 10000 })
        .toBeGreaterThan(0);
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');

      const edgeCheck = await page
        .locator('[data-testid="reader-canvas-stage"]')
        .evaluate((stage) => {
          const canvas = stage.querySelector('canvas') as HTMLCanvasElement;
          stage.scrollLeft = 0;
          const sRect = stage.getBoundingClientRect();
          const cRect = canvas.getBoundingClientRect();
          return {
            overflows: stage.scrollWidth > stage.clientWidth + 1,
            leftClipped: cRect.left < sRect.left - 1,
            cLeft: Math.round(cRect.left),
            sLeft: Math.round(sRect.left),
            scrollWidth: stage.scrollWidth,
            clientWidth: stage.clientWidth,
          };
        });
      if (edgeCheck.overflows) {
        expect(edgeCheck.leftClipped, `borde izquierdo cortado: ${JSON.stringify(edgeCheck)}`).toBe(
          false,
        );
      }

      // Con zoom 2.0 (desborde claro): swipe NO cambia de página
      await request.patch(`/api/documents/${docId}`, { data: { currentPage: 1, zoom: 2.0 } });
      await page.reload();
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await sampleCanvasCenterRgb(page)).cssW, { timeout: 10000 })
        .toBeGreaterThan(500);
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');
      const hasPan = await page
        .locator('[data-testid="reader-canvas-stage"]')
        .evaluate((s) => s.scrollWidth > s.clientWidth + 2);
      expect(hasPan).toBe(true);

      await dispatchSwipe(page, '[data-testid="reader-canvas-stage"]', 300, 100, 320);
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A4a: error real muestra Reintentar y recupera; cambiar de doc en ReaderTab mientras reintenta', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfA = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.15, 0.15], label: 'DOC A ROJO' },
      ]);
      const pdfB = await createCustomPdf([
        { width: 400, height: 600, color: [0.15, 0.85, 0.25], label: 'DOC B VERDE' },
      ]);
      const docA = await uploadPdf(request, pdfA, 'Documento Fallo A');
      const docB = await uploadPdf(request, pdfB, 'Documento Bueno B');
      created.push(docA, docB);

      let failDocA = true;
      await page.route(`**/api/documents/${docA}/file*`, async (route) => {
        if (failDocA) {
          await route.fulfill({ status: 500, contentType: 'text/plain', body: 'boom' });
          return;
        }
        await route.continue();
      });

      await page.goto(`/?doc=${encodeURIComponent(docA)}&mode=pdf`);
      await expect(page.getByTestId('pdf-render-error')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-render-error')).toContainText(
        'No se pudo mostrar esta página',
      );

      failDocA = false;
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await expect(page.getByTestId('pdf-render-error')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => {
          const s = await sampleCanvasCenterRgb(page);
          return s.r > 180 && s.g < 100;
        })
        .toBe(true);

      let rejectSlowRetry!: () => void;
      const slowRetryGate = new Promise<void>((res) => {
        rejectSlowRetry = res;
      });
      let phase: 'fail-first' | 'hang-retry' = 'fail-first';
      await page.unroute(`**/api/documents/${docA}/file*`);
      await page.route(`**/api/documents/${docA}/file*`, async (route) => {
        if (phase === 'fail-first') {
          await route.fulfill({ status: 500, body: 'fail' });
          return;
        }
        await slowRetryGate;
        await route.fulfill({ status: 500, body: 'late-fail' });
      });

      await page.goto(`/?doc=${encodeURIComponent(docA)}&mode=pdf`);
      await expect(page.getByTestId('pdf-render-error')).toBeVisible({ timeout: 15000 });

      phase = 'hang-retry';
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await page.getByTestId('mobile-library-toggle').click();
      await page.getByRole('button', { name: /^Documento Bueno B/ }).click();

      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      rejectSlowRetry();
      await page.waitForTimeout(300);

      await expect(page.getByTestId('pdf-render-error')).toHaveCount(0);
      const s = await sampleCanvasCenterRgb(page);
      expect(s.g).toBeGreaterThan(170);
      expect(s.r).toBeLessThan(100);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A4b: cambiar de documento mientras reintenta en NotesTab (sin key={fileUrl}) no pisa doc nuevo con error tardío', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfA = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.15, 0.15], label: 'DOC A NOTES' },
      ]);
      const pdfB = await createCustomPdf([
        { width: 400, height: 600, color: [0.15, 0.85, 0.25], label: 'DOC B NOTES' },
      ]);
      const docA = await uploadPdf(request, pdfA, 'Notas Fallo A');
      const docB = await uploadPdf(request, pdfB, 'Notas Bueno B');
      created.push(docA, docB);

      let releaseLateRetry!: () => void;
      const retryGate = new Promise<void>((res) => {
        releaseLateRetry = res;
      });
      let phase: 'fail-first' | 'hang-retry' = 'fail-first';
      await page.route(`**/api/documents/${docA}/file*`, async (route) => {
        if (phase === 'fail-first') {
          await route.fulfill({ status: 500, body: 'fail' });
          return;
        }
        await retryGate;
        await route.fulfill({ status: 500, body: 'late-notes-fail' });
      });

      await page.goto(`/?doc=${encodeURIComponent(docA)}&mode=pdf`);
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('tab-notes').click();
      await expect(page.getByTestId('pdf-render-error')).toBeVisible({ timeout: 15000 });

      phase = 'hang-retry';
      await page.getByRole('button', { name: 'Reintentar' }).click();
      await page.getByTestId('mobile-library-toggle').click();
      await page.getByRole('button', { name: /^Notas Bueno B/ }).click();

      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => {
          const s = await sampleCanvasCenterRgb(page);
          return s.g > 170 && s.r < 100;
        })
        .toBe(true);

      // Soltar fallo tardío de handleRetry() del documento A
      releaseLateRetry();
      await page.waitForTimeout(400);

      await expect(page.getByTestId('pdf-render-error')).toHaveCount(0);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A5a: anotaciones alineadas respecto al canvas en zoom 1 y zoom 2.2', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.2, 0.2], label: 'P1 ROJO' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Anotaciones Zoom');
      created.push(docId);

      const ann1Res = await request.post(`/api/documents/${docId}/annotations`, {
        data: {
          pageNumber: 1,
          type: 'highlight',
          color: '#facc15',
          rect: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
          content: 'Anotación P1',
        },
      });
      const ann1Id = ((await ann1Res.json()) as { annotation: { id: string } }).annotation.id;

      const checkAlignment = async () => {
        await expect(page.getByTestId(`annotation-overlay-${ann1Id}`)).toBeVisible({
          timeout: 10000,
        });
        const res = await page.evaluate((id) => {
          const canvas = document.querySelector(
            '[data-testid="reader-canvas-stage"] canvas',
          ) as HTMLElement;
          const overlay = document.querySelector(
            `[data-testid="annotation-overlay-${id}"]`,
          ) as HTMLElement;
          const c = canvas.getBoundingClientRect();
          const o = overlay.getBoundingClientRect();
          return {
            relX: (o.left - c.left) / c.width,
            relY: (o.top - c.top) / c.height,
            relW: o.width / c.width,
            relH: o.height / c.height,
          };
        }, ann1Id);
        expect(Math.abs(res.relX - 0.2)).toBeLessThan(0.02);
        expect(Math.abs(res.relY - 0.3)).toBeLessThan(0.02);
        expect(Math.abs(res.relW - 0.4)).toBeLessThan(0.02);
        expect(Math.abs(res.relH - 0.1)).toBeLessThan(0.02);
      };

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await sampleCanvasCenterRgb(page)).a, { timeout: 10000 })
        .toBeGreaterThan(0);
      await checkAlignment();

      await request.patch(`/api/documents/${docId}`, { data: { zoom: 2.2 } });
      await page.reload();
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await sampleCanvasCenterRgb(page)).cssW, { timeout: 10000 })
        .toBeGreaterThan(500);
      await checkAlignment();
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A5b: al cambiar de página con dibujo lento, anotaciones de p2 no se muestran sobre lienzo aún dibujado de p1', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.2, 0.2], label: 'P1 ROJO' },
        {
          width: 800,
          height: 400,
          color: [0.2, 0.85, 0.2],
          label: 'P2 VERDE PESADA',
          heavyVectorCount: 14000,
        },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Anotaciones Cambio Lento');
      created.push(docId);

      const ann1Res = await request.post(`/api/documents/${docId}/annotations`, {
        data: {
          pageNumber: 1,
          type: 'highlight',
          color: '#facc15',
          rect: { x: 0.2, y: 0.3, width: 0.4, height: 0.1 },
          content: 'Anotación P1',
        },
      });
      const ann2Res = await request.post(`/api/documents/${docId}/annotations`, {
        data: {
          pageNumber: 2,
          type: 'highlight',
          color: '#38bdf8',
          rect: { x: 0.1, y: 0.5, width: 0.5, height: 0.15 },
          content: 'Anotación P2',
        },
      });
      const ann1Id = ((await ann1Res.json()) as { annotation: { id: string } }).annotation.id;
      const ann2Id = ((await ann2Res.json()) as { annotation: { id: string } }).annotation.id;

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });
      await expect(page.getByTestId(`annotation-overlay-${ann1Id}`)).toBeVisible({
        timeout: 10000,
      });

      // Simular CPU móvil lenta vía CDP para que el render de p2 tarde algunos frames
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });

        // Observar con MutationObserver y rAF si ann2 aparece mientras el canvas todavía muestra rojo (p1)
        await page.evaluate((id2) => {
          const w = window as unknown as { __mismatchDetected: boolean; __stopCheck?: boolean };
          w.__mismatchDetected = false;
          const inspect = () => {
            const ann2 = document.querySelector(`[data-testid="annotation-overlay-${id2}"]`);
            const canvas = document.querySelector(
              '[data-testid="reader-canvas-stage"] canvas',
            ) as HTMLCanvasElement | null;
            if (ann2 && canvas && canvas.width > 0 && canvas.height > 0) {
              const ctx = canvas.getContext('2d');
              if (ctx) {
                const px = ctx.getImageData(
                  Math.floor(canvas.width / 2),
                  Math.floor(canvas.height / 2),
                  1,
                  1,
                ).data;
                if ((px[0] ?? 0) > 180 && (px[1] ?? 0) < 100) {
                  w.__mismatchDetected = true;
                }
              }
            }
          };
          const mo = new MutationObserver(inspect);
          mo.observe(document.body, { childList: true, subtree: true });
          const tick = () => {
            inspect();
            if (!w.__stopCheck) requestAnimationFrame(tick);
            else mo.disconnect();
          };
          requestAnimationFrame(tick);
        }, ann2Id);

        await page.getByRole('button', { name: 'Página siguiente móvil' }).click();
        await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');
        await expect
          .poll(
            async () => {
              const s = await sampleCanvasCenterRgb(page);
              return s.g > 150 && s.r < 100;
            },
            { timeout: 20000 },
          )
          .toBe(true);
      } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
        await cdp.detach().catch(() => {});
      }

      const mismatch = await page.evaluate(() => {
        (window as unknown as { __stopCheck?: boolean }).__stopCheck = true;
        return (window as unknown as { __mismatchDetected: boolean }).__mismatchDetected;
      });
      expect(mismatch).toBe(false);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A6a: Page Studio respeta la rotación propia de la página en la miniatura inicial', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.25, 0.25], label: 'P1 NORMAL RETRATO' },
        { width: 400, height: 600, rotate: 90, color: [0.25, 0.35, 0.95], label: 'P2 ROTADA 90' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Studio Rotacion Propia');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('tab-studio').click();

      const card2Canvas = page.getByTestId('studio-page-card-2').locator('canvas');
      await expect(card2Canvas).toBeVisible({ timeout: 15000 });

      const p2Dims = await card2Canvas.evaluate((n) => {
        const c = n as HTMLCanvasElement;
        return { w: c.width, h: c.height };
      });
      expect(p2Dims.w).toBeGreaterThan(p2Dims.h);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A6b: Page Studio dibuja miniaturas correctas al rotar rápido', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.25, 0.25], label: 'P1 NORMAL RETRATO' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Studio Rotar Rapido');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('tab-studio').click();

      const card1Canvas = page.getByTestId('studio-page-card-1').locator('canvas');
      await expect(card1Canvas).toBeVisible({ timeout: 15000 });

      const rotateP1 = page.getByRole('button', { name: 'Rotar página 1 90 grados' });
      await rotateP1.click();
      await rotateP1.click();
      await rotateP1.click();

      await expect(page.getByTestId('studio-page-card-1')).toContainText('270°');
      await expect
        .poll(
          async () => {
            const d = await card1Canvas.evaluate((n) => {
              const c = n as HTMLCanvasElement;
              return { w: c.width, h: c.height };
            });
            return d.w > d.h;
          },
          { timeout: 10000 },
        )
        .toBe(true);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('A7: cartel de error y carga no deben recibir filtro CSS invert() de la capa de página en tema invertido', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Tema Invertido Error' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Error Tema Invertido');
      created.push(docId);
      await request.patch(`/api/documents/${docId}`, {
        data: { readerTheme: 'inverted', protectImages: false },
      });

      await page.route(`**/api/documents/${docId}/file*`, async (route) => {
        await route.fulfill({ status: 500, body: 'fail' });
      });

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      const errOverlay = page.getByTestId('pdf-render-error');
      await expect(errOverlay).toBeVisible({ timeout: 15000 });

      const inheritedInvert = await errOverlay.evaluate((el) => {
        let cur: HTMLElement | null = el as HTMLElement;
        while (cur) {
          const f = getComputedStyle(cur).filter;
          if (f && f.includes('invert')) {
            return f;
          }
          cur = cur.parentElement;
        }
        return 'none';
      });
      expect(inheritedInvert).toBe('none');
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B1a: móvil 393x852, 360x640 y 320x568 con título larguísimo — 1 fila, y<=140, <=8 controles, sin desborde', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const longTitle =
        'TituloExtremadamenteLargoSinEspaciosParaRomperCabeceraMovilEn320px_' + 'A'.repeat(120);
      const pdfBytes = await createCustomPdf([
        { width: 500, height: 700, color: [0.95, 0.95, 0.95], label: 'Mobile Chrome' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, longTitle);
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      for (const vp of [
        { width: 393, height: 852 },
        { width: 360, height: 640 },
        { width: 320, height: 568 },
      ]) {
        await page.setViewportSize(vp);
        await page.waitForTimeout(100);

        const layout = await page.evaluate(() => {
          const header = document.querySelector('header')!;
          const toolbar = document.querySelector('[data-testid="reader-toolbar"]')!;
          const stage = document.querySelector('[data-testid="reader-canvas-stage"]')!;

          const hRect = header.getBoundingClientRect();
          const tRect = toolbar.getBoundingClientRect();
          const sRect = stage.getBoundingClientRect();

          const visibleControls = (root: Element) =>
            Array.from(root.querySelectorAll('button, a, input, select'))
              .filter((el) => {
                const r = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                return (
                  r.width > 0 &&
                  r.height > 0 &&
                  style.visibility !== 'hidden' &&
                  style.display !== 'none'
                );
              })
              .map((el) => {
                const r = el.getBoundingClientRect();
                return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
              });

          const headerCtrls = visibleControls(header);
          const toolbarCtrls = visibleControls(toolbar);
          const allTopControls = [...headerCtrls, ...toolbarCtrls].filter(
            (c) => c.bottom <= sRect.top + 4,
          );
          const singleRow = (items: Array<{ top: number }>) => {
            if (items.length <= 1) return true;
            return Math.max(...items.map((i) => i.top)) - Math.min(...items.map((i) => i.top)) <= 8;
          };

          return {
            docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            toolbarOverflow: toolbar.scrollWidth > toolbar.clientWidth + 1,
            headerSingleRow: singleRow(headerCtrls) && hRect.height <= 64,
            toolbarSingleRow: singleRow(toolbarCtrls) && tRect.height <= 64,
            stageTop: Math.round(sRect.top),
            topControlCount: allTopControls.length,
          };
        });

        expect(layout.docOverflow, `docOverflow en ${vp.width}x${vp.height}`).toBe(false);
        expect(layout.toolbarOverflow, `toolbarOverflow en ${vp.width}x${vp.height}`).toBe(false);
        expect(layout.headerSingleRow, `header 1 fila en ${vp.width}x${vp.height}`).toBe(true);
        expect(layout.toolbarSingleRow, `toolbar 1 fila en ${vp.width}x${vp.height}`).toBe(true);
        expect(layout.stageTop, `stageTop<=140 en ${vp.width}x${vp.height}`).toBeLessThanOrEqual(
          140,
        );
        expect(
          layout.topControlCount,
          `<=8 controles en ${vp.width}x${vp.height}`,
        ).toBeLessThanOrEqual(8);
      }
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B1b: objetivos táctiles >=40x40 px en barra del lector, panel de ajustes y barra inmersiva en móvil', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 500, height: 700, color: [0.95, 0.95, 0.95], label: 'Touch Targets' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Touch Targets');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const measureSmall = async (selector: string) =>
        page.locator(selector).evaluate((root) =>
          Array.from(root.querySelectorAll('button'))
            .map((btn) => {
              const r = btn.getBoundingClientRect();
              return {
                label: btn.getAttribute('aria-label') || btn.textContent?.trim() || '',
                w: Math.round(r.width),
                h: Math.round(r.height),
              };
            })
            .filter((b) => b.w > 0 && b.h > 0 && (b.w < 40 || b.h < 40)),
        );

      const smallToolbar = await measureSmall('[data-testid="reader-toolbar"]');
      await page.getByTestId('reader-typography-toggle').click();
      const smallSettings = await measureSmall('[data-testid="reader-settings-panel"]');
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();
      await page.getByTestId('zen-reader-toggle').click();
      const smallZen = await measureSmall('[data-testid="zen-reader-overlay"]');

      expect({ smallToolbar, smallSettings, smallZen }).toEqual({
        smallToolbar: [],
        smallSettings: [],
        smallZen: [],
      });
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B2a: etiquetas del documento no se pierden al estar en la vista Lector', async ({
    page,
    request,
  }) => {
    const createdDocs: string[] = [];
    const createdTags: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Etiquetas Lector' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Doc Etiquetas Lector');
      createdDocs.push(docId);

      const tRes = await request.post('/api/tags', {
        data: { name: 'TagVisibleLector', color: '#6366f1' },
      });
      expect(tRes.status()).toBe(201);
      createdTags.push(((await tRes.json()) as { tag: { id: string } }).tag.id);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      await page.getByTestId('app-more-menu-toggle').click();
      await expect(
        page.getByTestId('app-more-menu').getByRole('button', { name: 'TagVisibleLector' }),
      ).toBeVisible();
    } finally {
      for (const id of createdDocs) await request.delete(`/api/documents/${id}`).catch(() => {});
      for (const id of createdTags) await request.delete(`/api/tags/${id}`).catch(() => {});
    }
  });

  test('B2b: muchas etiquetas y pantalla baja (568x320) — menú Más accesible con scroll propio', async ({
    page,
    request,
  }) => {
    const createdDocs: string[] = [];
    const createdTags: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Pantalla Baja' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Doc Pantalla Baja');
      createdDocs.push(docId);

      for (let i = 1; i <= 14; i += 1) {
        const tRes = await request.post('/api/tags', {
          data: { name: `EtiquetaBaja${i}`, color: '#6366f1' },
        });
        if (tRes.status() === 201) {
          createdTags.push(((await tRes.json()) as { tag: { id: string } }).tag.id);
        }
      }

      await page.setViewportSize({ width: 568, height: 320 });
      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      // Cambiar a Notas donde sí renderiza las etiquetas en Más, y abrir Más en 568x320
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('tab-notes').click();
      await page.getByTestId('app-more-menu-toggle').click();

      const menuCheck = await page.getByTestId('app-more-menu').evaluate((menu) => {
        const r = menu.getBoundingClientRect();
        const style = getComputedStyle(menu);
        const overflowsBottom = r.bottom > window.innerHeight + 1;
        const canScroll = style.overflowY === 'auto' || style.overflowY === 'scroll';
        return { overflowsBottom, canScroll, bottom: Math.round(r.bottom), vh: window.innerHeight };
      });
      expect(menuCheck.overflowsBottom && !menuCheck.canScroll, JSON.stringify(menuCheck)).toBe(
        false,
      );
    } finally {
      for (const id of createdDocs) await request.delete(`/api/documents/${id}`).catch(() => {});
      for (const id of createdTags) await request.delete(`/api/tags/${id}`).catch(() => {});
    }
  });

  test('B3a: aria, exclusividad de paneles, clic afuera, doble toque rápido y cierre al cambiar vista/doc', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Overlay P1' },
      ]);
      const uniq = String(Date.now());
      const doc1 = await uploadPdf(request, pdfBytes, `Overlay1-${uniq}`);
      const doc2 = await uploadPdf(request, pdfBytes, `Overlay2-${uniq}`);
      created.push(doc1, doc2);

      await page.goto(`/?doc=${encodeURIComponent(doc1)}&mode=pdf`);
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const moreToggle = page.getByTestId('app-more-menu-toggle');
      const aaToggle = page.getByTestId('reader-typography-toggle');
      const ctxToggle = page.getByTestId('reader-context-toggle');

      await expect(moreToggle).toHaveAttribute('aria-haspopup', 'menu');
      await expect(moreToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(aaToggle).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(aaToggle).toHaveAttribute('aria-expanded', 'false');

      // Abrir Aa, luego abrir Más -> Aa debe cerrarse (solo uno abierto a la vez)
      await aaToggle.click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await moreToggle.click();
      await expect(page.getByTestId('app-more-menu')).toBeVisible();
      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);

      // Clic afuera en el stage cierra Más
      await page.getByTestId('reader-canvas-stage').click({ position: { x: 20, y: 200 } });
      await expect(page.getByTestId('app-more-menu')).toHaveCount(0);

      // Abrir Aa, luego abrir Contexto -> Aa se cierra
      await aaToggle.click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await ctxToggle.click();
      await expect(page.getByTestId('reader-context-panel')).toBeVisible();
      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);
      await ctxToggle.click();
      await expect(page.getByTestId('reader-context-panel')).toHaveCount(0);

      // Doble toque rápido en Aa
      await aaToggle.tap();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await aaToggle.tap();
      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);

      // Abrir Aa y cambiar de documento -> debe cerrarse
      await aaToggle.click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await page.getByTestId('mobile-library-toggle').click();
      await page.getByRole('button', { name: new RegExp(`^Overlay2-${uniq}`) }).click();
      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B3b: Escape cierra Ajustes de lectura desde su input #reader-jump-page y devuelve foco; y cierra modal ChatGPT', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Escape Test' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Escape Capas');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const aaToggle = page.getByTestId('reader-typography-toggle');
      await aaToggle.click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();

      const jumpInput = page.locator('#reader-jump-page');
      await jumpInput.focus();
      await expect(jumpInput).toBeFocused();
      await page.keyboard.press('Escape');

      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);
      await expect(aaToggle).toBeFocused();

      // Modal ChatGPT abierto desde Más: Escape debe cerrarlo
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('open-chatgpt-modal-btn').click();
      await expect(page.getByTestId('chatgpt-connect-modal')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('chatgpt-connect-modal')).toHaveCount(0);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B4a: modo inmersivo en móvil — panel Ajustes funciona y Escape cierra por capas; 4 temas legibles', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Inmersivo P1' },
        { width: 400, height: 600, color: [0.9, 0.95, 0.9], label: 'Inmersivo P2' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Inmersivo Temas');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      // Contraste de los 4 temas en Ajustes de lectura (resuelve oklch/rgb vía canvas 1x1)
      await page.getByTestId('reader-typography-toggle').click();
      for (const theme of ['light', 'sepia', 'dark', 'inverted'] as const) {
        await page.getByTestId(`theme-${theme}`).click();
        const colors = await page.evaluate(() => {
          const toRgb = (cssColor: string): [number, number, number] => {
            const c = document.createElement('canvas');
            c.width = 1;
            c.height = 1;
            const ctx = c.getContext('2d')!;
            ctx.fillStyle = cssColor;
            ctx.fillRect(0, 0, 1, 1);
            const d = ctx.getImageData(0, 0, 1, 1).data;
            return [d[0]!, d[1]!, d[2]!];
          };
          const panel = document.querySelector('[data-testid="reader-settings-panel"]')!;
          const heading = panel.querySelector('h2')!;
          return {
            bg: toRgb(getComputedStyle(panel).backgroundColor),
            fg: toRgb(getComputedStyle(heading).color),
          };
        });
        expect(
          contrastRatio(colors.fg, colors.bg),
          `contraste tema ${theme}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();

      // Inmersivo: abrir panel, cambiar tema, Escape cierra panel sin salir de inmersivo, 2º Escape sale
      await page.getByTestId('zen-reader-toggle').click();
      await expect(page.getByTestId('zen-reader-overlay')).toBeVisible();
      await page.getByTestId('reader-typography-toggle').click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await page.getByTestId('theme-sepia').click();
      await expect(page.getByTestId('zen-reader-overlay')).toHaveAttribute('data-theme', 'sepia');

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('reader-settings-panel')).toHaveCount(0);
      await expect(page.getByTestId('zen-reader-overlay')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('zen-reader-overlay')).toHaveCount(0);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B4b: vista pública compartida en móvil — panel Ajustes funciona y tiene navegación de página visible', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Publico P1' },
        { width: 400, height: 600, color: [0.9, 0.95, 0.9], label: 'Publico P2' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Documento Compartido Movil');
      created.push(docId);

      const shareRes = await request.post(`/api/documents/${docId}/shares`, {
        data: { allowDownload: true, allowAnnotations: true },
      });
      expect(shareRes.status()).toBe(201);
      const { share } = (await shareRes.json()) as { share: { token: string } };

      await page.goto(`/share/${encodeURIComponent(share.token)}`);
      await expect(page.getByTestId('public-share-view')).toBeVisible();
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      // El panel funciona en vista pública
      await page.getByTestId('reader-typography-toggle').click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await page.getByTestId('theme-dark').click();
      await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute('data-theme', 'dark');
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();

      // En móvil debe haber controles visibles de página anterior/siguiente y sin desborde horizontal
      const publicNav = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('button')).filter((b) => {
          const r = b.getBoundingClientRect();
          const label = (b.getAttribute('aria-label') || b.textContent || '').toLowerCase();
          return (
            r.width > 0 &&
            r.height > 0 &&
            (label.includes('siguiente') || label.includes('anterior'))
          );
        });
        return {
          navCount: btns.length,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      expect(publicNav.overflow).toBe(false);
      expect(publicNav.navCount).toBeGreaterThanOrEqual(2);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });
});

test.describe('Adversarial E2E — Escritorio, cruce 1024px, atajos y avisos', () => {
  test.use({
    ...desktopChromeConfig,
    viewport: { width: 1280, height: 800 },
  });

  test('B5a: escritorio 1280x800 en 1 fila cada barra y atajos de teclado intactos', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 500, height: 700, color: [0.95, 0.95, 0.95], label: 'Desktop P1' },
        { width: 500, height: 700, color: [0.9, 0.95, 0.9], label: 'Desktop P2' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Escritorio 1280');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const desktopCheck = await page.evaluate(() => {
        const header = document.querySelector('header')!;
        const toolbar = document.querySelector('[data-testid="reader-toolbar"]')!;
        const hBtns = Array.from(header.querySelectorAll('button')).filter(
          (b) => b.getBoundingClientRect().width > 0,
        );
        const tBtns = Array.from(toolbar.querySelectorAll('button')).filter(
          (b) => b.getBoundingClientRect().width > 0,
        );
        const sameRow = (els: Element[]) => {
          const tops = els.map((e) => Math.round(e.getBoundingClientRect().top));
          return Math.max(...tops) - Math.min(...tops) <= 8;
        };
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          headerOverflow: header.scrollWidth > header.clientWidth + 1,
          headerOneRow: sameRow(hBtns),
          toolbarOneRow: sameRow(tBtns),
        };
      });
      expect(desktopCheck.overflow).toBe(false);
      expect(desktopCheck.headerOverflow).toBe(false);
      expect(desktopCheck.headerOneRow).toBe(true);
      expect(desktopCheck.toolbarOneRow).toBe(true);

      await page.keyboard.press('j');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');
      await page.keyboard.press('k');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');
      await page.keyboard.press('r');
      await expect(page.getByTestId('reader-reflow-stage')).toBeVisible();
      await page.keyboard.press('r');
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible();
      await page.keyboard.press('f');
      await expect(page.getByTestId('zen-reader-overlay')).toBeVisible();
      await page.keyboard.press('h');
      await expect(page.getByTestId('zen-show-controls-btn')).toBeVisible();
      await page.keyboard.press('h');
      await expect(page.getByTestId('zen-show-controls-btn')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('zen-reader-overlay')).toHaveCount(0);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B5b: cruzar los 1024px con el menú Más abierto no provoca desborde horizontal en cabecera', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 500, height: 700, color: [0.95, 0.95, 0.95], label: '1024px Test' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Cruce 1024px');
      created.push(docId);

      await page.setViewportSize({ width: 393, height: 852 });
      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      await page.getByTestId('app-more-menu-toggle').click();
      await expect(page.getByTestId('app-more-menu')).toBeVisible();

      await page.setViewportSize({ width: 1024, height: 800 });
      await page.waitForTimeout(100);

      const at1024 = await page.evaluate(() => {
        const header = document.querySelector('header')!;
        const moreBtn = document.querySelector('[data-testid="app-more-menu-toggle"]')!;
        const mRect = moreBtn.getBoundingClientRect();
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          headerOverflow: header.scrollWidth > header.clientWidth + 1,
          moreBtnInViewport: mRect.right <= window.innerWidth + 1,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      expect(at1024.docOverflow, JSON.stringify(at1024)).toBe(false);
      expect(at1024.headerOverflow, JSON.stringify(at1024)).toBe(false);
      expect(at1024.moreBtnInViewport, JSON.stringify(at1024)).toBe(true);
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });

  test('B6: aviso de éxito desaparece ~4 s y se reinicia con uno nuevo; aviso de error persiste', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createCustomPdf([
        { width: 400, height: 600, color: [0.95, 0.95, 0.95], label: 'Toast Test' },
      ]);
      const docId = await uploadPdf(request, pdfBytes, 'Toast Doc');
      created.push(docId);

      await page.goto(`/?doc=${encodeURIComponent(docId)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('install-pwa-btn').click();
      const status = page.getByRole('status');
      await expect(status).toBeVisible();

      await page.waitForTimeout(2200);
      await expect(status).toBeVisible();
      await page.getByTestId('install-pwa-btn').click();

      await page.waitForTimeout(2200);
      await expect(status).toBeVisible();
      await expect(status).toBeHidden({ timeout: 3500 });

      await page.goto('/?doc=doc-inexistente-adversarial-999&mode=pdf');
      await expect(status).toBeVisible({ timeout: 10000 });
      await page.waitForTimeout(4800);
      await expect(status).toBeVisible();
    } finally {
      for (const id of created) await request.delete(`/api/documents/${id}`).catch(() => {});
    }
  });
});
