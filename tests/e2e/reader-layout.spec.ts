import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { buildSamplePdf as createSamplePdf } from './helpers';

interface ControlRect {
  label: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

async function collectVisibleControls(page: Page, rootSelector: string): Promise<ControlRect[]> {
  return page.locator(rootSelector).evaluate((root) => {
    const nodes = Array.from(root.querySelectorAll('button, a, input, select'));
    return nodes
      .map((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const label =
          el.getAttribute('aria-label') ||
          el.getAttribute('data-testid') ||
          el.textContent?.trim() ||
          el.tagName;
        return {
          label,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          visible:
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            style.opacity !== '0',
        };
      })
      .filter((item) => item.visible)
      .map(({ label, left, right, top, bottom }) => ({ label, left, right, top, bottom }));
  });
}

function findOverlaps(controls: ControlRect[], tolerance = 1): string[] {
  const hits: string[] = [];
  for (let i = 0; i < controls.length; i += 1) {
    for (let j = i + 1; j < controls.length; j += 1) {
      const a = controls[i]!;
      const b = controls[j]!;
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlapX > tolerance && overlapY > tolerance) {
        hits.push(`${a.label} ∩ ${b.label}`);
      }
    }
  }
  return hits;
}

function findOutsideViewport(controls: ControlRect[], width: number, height: number): string[] {
  return controls
    .filter((c) => c.left < -1 || c.top < -1 || c.right > width + 1 || c.bottom > height + 1)
    .map(
      (c) =>
        `${c.label} fuera (${Math.round(c.left)},${Math.round(c.top)}-${Math.round(c.right)},${Math.round(c.bottom)})`,
    );
}

async function assertNoOverlap(page: Page, contextLabel: string) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  const header = await collectVisibleControls(page, 'header');
  const toolbar = await collectVisibleControls(page, '[data-testid="reader-toolbar"]');
  const headerOverlaps = findOverlaps(header);
  const toolbarOverlaps = findOverlaps(toolbar);
  const headerOutside = findOutsideViewport(header, viewport!.width, viewport!.height);
  const toolbarOutside = findOutsideViewport(toolbar, viewport!.width, viewport!.height);
  expect(headerOverlaps, `${contextLabel} cabecera solapes: ${headerOverlaps.join('; ')}`).toEqual(
    [],
  );
  expect(toolbarOverlaps, `${contextLabel} barra solapes: ${toolbarOverlaps.join('; ')}`).toEqual(
    [],
  );
  expect(headerOutside, `${contextLabel} cabecera fuera: ${headerOutside.join('; ')}`).toEqual([]);
  expect(toolbarOutside, `${contextLabel} barra fuera: ${toolbarOutside.join('; ')}`).toEqual([]);
}

async function setLibraryOpen(page: Page, open: boolean, width: number) {
  if (width >= 1024) {
    const toggle = page.getByTestId('desktop-library-toggle');
    const expanded = await toggle.getAttribute('aria-expanded');
    if ((expanded === 'true') !== open) {
      await toggle.click();
    }
    if (open) {
      await expect(page.getByTestId('library-sidebar')).toBeVisible();
    } else {
      await expect(page.getByTestId('library-sidebar')).toBeHidden();
    }
    return;
  }
  if (open) {
    await page.getByTestId('mobile-library-toggle').click();
    await expect(page.getByTestId('library-sidebar')).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar biblioteca' }).click();
    await expect(page.getByTestId('library-sidebar')).toBeHidden();
  }
}

async function tabLabelsVisible(page: Page): Promise<boolean> {
  return page.locator('header nav[aria-label="Vistas principales"]').evaluate((nav) => {
    const labels = [
      'Lector cómodo',
      'Notas bidireccionales',
      'Estudio de páginas',
      'Workbench e historial',
      'Compartir',
    ];
    return labels.every((label) => {
      const button = Array.from(nav.querySelectorAll('button')).find(
        (btn) => btn.getAttribute('aria-label') === label || btn.textContent?.includes(label),
      );
      if (!button) return false;
      const text = Array.from(button.querySelectorAll('span')).find((span) =>
        (span.textContent ?? '').includes(label),
      );
      if (!text) return false;
      const style = getComputedStyle(text);
      const rect = text.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        !text.classList.contains('sr-only') &&
        rect.width > 8 &&
        rect.height > 8
      );
    });
  });
}

test.describe('OmniPDF E2E — layout de cabecera, barra del lector y rotación de estudio', () => {
  test('a: controles de cabecera y barra no se superponen ni salen de la ventana', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pages = Array.from(
        { length: 18 },
        (_, i) => `Pagina ${i + 1} del documento largo de layout.`,
      );
      const pdfBytes = await createSamplePdf(pages, { title: 'Layout 18 paginas' });
      const uploadRes = await request.post('/api/documents', {
        multipart: {
          file: {
            name: 'layout-18.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdfBytes),
          },
          title: 'Layout 18 paginas',
        },
      });
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      created.push(doc.id);

      const annRes = await request.post(`/api/documents/${doc.id}/annotations`, {
        data: {
          pageNumber: 1,
          type: 'highlight',
          color: '#facc15',
          rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.08 },
          content: 'Anotacion layout',
        },
      });
      expect(annRes.status()).toBe(201);

      await page.goto(`/?doc=${encodeURIComponent(doc.id)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('pdf-loading')).toBeHidden({ timeout: 15000 });

      const desktopSizes = [
        { width: 1024, height: 800 },
        { width: 1100, height: 800 },
        { width: 1180, height: 800 },
        { width: 1280, height: 800 },
        { width: 1440, height: 800 },
      ];
      for (const size of desktopSizes) {
        await page.setViewportSize(size);
        for (const libraryOpen of [true, false]) {
          await setLibraryOpen(page, libraryOpen, size.width);
          await page.waitForTimeout(80);
          await assertNoOverlap(
            page,
            `${size.width}x${size.height} biblioteca ${libraryOpen ? 'abierta' : 'cerrada'}`,
          );
        }
      }

      const mobileSizes = [
        { width: 320, height: 568 },
        { width: 360, height: 640 },
        { width: 393, height: 852 },
        { width: 768, height: 800 },
      ];
      for (const size of mobileSizes) {
        await page.setViewportSize(size);
        await page.waitForTimeout(80);
        await assertNoOverlap(page, `${size.width}x${size.height}`);
      }
    } finally {
      for (const id of created) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });

  test('b: a 1280 y 1440 con biblioteca abierta se ven los nombres de las pestañas', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfBytes = await createSamplePdf(['Layout pestanas visibles'], {
        title: 'Tabs visibles',
      });
      const uploadRes = await request.post('/api/documents', {
        multipart: {
          file: {
            name: 'tabs-visible.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdfBytes),
          },
          title: 'Tabs visibles',
        },
      });
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      created.push(doc.id);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/?doc=${encodeURIComponent(doc.id)}&mode=pdf`);
      await expect(page.getByTestId('reader-toolbar')).toBeVisible({ timeout: 15000 });
      await setLibraryOpen(page, true, 1280);
      expect(await tabLabelsVisible(page), 'nombres visibles a 1280').toBe(true);

      await page.setViewportSize({ width: 1440, height: 800 });
      await setLibraryOpen(page, true, 1440);
      expect(await tabLabelsVisible(page), 'nombres visibles a 1440').toBe(true);

      await page.setViewportSize({ width: 1024, height: 800 });
      await page.waitForTimeout(80);
      await page.setViewportSize({ width: 1280, height: 800 });
      await setLibraryOpen(page, true, 1280);
      expect(await tabLabelsVisible(page), 'nombres visibles al volver a 1280').toBe(true);

      await page.setViewportSize({ width: 1440, height: 800 });
      await setLibraryOpen(page, true, 1440);
      expect(await tabLabelsVisible(page), 'nombres visibles al volver a 1440').toBe(true);
    } finally {
      for (const id of created) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });

  test('c: miniatura de Page Studio con rotacion propia 90 + elegida 90 = 180', async ({
    page,
    request,
  }) => {
    const created: string[] = [];
    try {
      const pdfDoc = await PDFDocument.create();
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const studioPage = pdfDoc.addPage([400, 600]);
      studioPage.setRotation(degrees(90));
      studioPage.drawRectangle({
        x: 0,
        y: 0,
        width: 400,
        height: 600,
        color: rgb(0.25, 0.35, 0.95),
      });
      studioPage.drawText('ROTADA 90', {
        x: 24,
        y: 552,
        size: 18,
        font,
        color: rgb(0.05, 0.05, 0.05),
      });
      const pdfBytes = await pdfDoc.save();

      const uploadRes = await request.post('/api/documents', {
        multipart: {
          file: {
            name: 'studio-rotate-180.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdfBytes),
          },
          title: 'Studio 90+90',
        },
      });
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      created.push(doc.id);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/?doc=${encodeURIComponent(doc.id)}&mode=pdf`);
      await page.getByTestId('tab-studio').click();
      const canvas = page.getByTestId('studio-page-card-1').locator('canvas');
      await expect(canvas).toBeVisible({ timeout: 15000 });

      const before = await canvas.evaluate((node) => {
        const c = node as HTMLCanvasElement;
        return { w: c.width, h: c.height };
      });
      expect(before.w).toBeGreaterThan(before.h);

      await page.getByRole('button', { name: 'Rotar página 1 90 grados' }).click();
      await expect(page.getByTestId('studio-page-card-1')).toContainText('90°');
      await expect
        .poll(async () => {
          const d = await canvas.evaluate((node) => {
            const c = node as HTMLCanvasElement;
            return { w: c.width, h: c.height };
          });
          return d.h > d.w;
        })
        .toBe(true);
    } finally {
      for (const id of created) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });
});
