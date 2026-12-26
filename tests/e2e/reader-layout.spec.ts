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

const HEADER_TAB_LABELS = [
  'Lector cómodo',
  'Notas bidireccionales',
  'Estudio de páginas',
  'Workbench e historial',
  'Compartir',
] as const;

const HEADER_TITLE_MIN_PX = 160;
const HEADER_TITLE_TOLERANCE_PX = 2;

interface HeaderTabLayoutMetrics {
  labelsVisible: boolean;
  iconsVisible: boolean;
  titleWidth: number;
  projectedTitleWidth: number;
}

async function measureHeaderTabLayout(page: Page): Promise<HeaderTabLayoutMetrics> {
  return page.locator('header nav[aria-label="Vistas principales"]').evaluate((nav, labels) => {
    const row = nav.parentElement;
    if (!row) {
      return {
        labelsVisible: false,
        iconsVisible: false,
        titleWidth: 0,
        projectedTitleWidth: 0,
      };
    }

    const buttons = labels.map((label) =>
      Array.from(nav.querySelectorAll('button')).find(
        (btn) => btn.getAttribute('aria-label') === label || btn.textContent?.includes(label),
      ),
    );

    const iconsVisible = buttons.every((button) => {
      if (!button) return false;
      const style = getComputedStyle(button);
      const rect = button.getBoundingClientRect();
      const svg = button.querySelector('svg');
      const svgRect = svg?.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 8 &&
        rect.height > 8 &&
        Boolean(svgRect && svgRect.width > 0 && svgRect.height > 0)
      );
    });

    const labelsVisible = labels.every((label, index) => {
      const button = buttons[index];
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

    const titleContainer = Array.from(row.children).find(
      (child) =>
        child !== nav && (child.tagName === 'DIV' || Boolean(child.querySelector('h2, p'))),
    );
    const titleWidth = titleContainer?.getBoundingClientRect().width ?? 0;

    const visibleChildren = Array.from(row.children).filter((child) => {
      const style = getComputedStyle(child);
      return style.display !== 'none' && child.getBoundingClientRect().width > 0;
    });
    const otherWidth = visibleChildren
      .filter((child) => child !== nav && child !== titleContainer)
      .reduce((sum, child) => sum + child.getBoundingClientRect().width, 0);
    const rowStyle = getComputedStyle(row);
    const gap = Number.parseFloat(rowStyle.columnGap || rowStyle.gap || '8') || 8;

    const clone = nav.cloneNode(true) as HTMLElement;
    clone.setAttribute('aria-hidden', 'true');
    clone.style.position = 'fixed';
    clone.style.top = '-9999px';
    clone.style.left = '0';
    clone.style.width = 'max-content';
    clone.style.visibility = 'hidden';
    clone.style.pointerEvents = 'none';
    for (const span of Array.from(clone.querySelectorAll('span.sr-only'))) {
      span.classList.remove('sr-only');
    }
    row.appendChild(clone);
    let fullNavWidth = 0;
    try {
      fullNavWidth = clone.getBoundingClientRect().width;
    } finally {
      clone.remove();
    }

    const projectedTitleWidth =
      row.clientWidth - otherWidth - fullNavWidth - gap * Math.max(0, visibleChildren.length - 1);

    return {
      labelsVisible,
      iconsVisible,
      titleWidth,
      projectedTitleWidth,
    };
  }, HEADER_TAB_LABELS);
}

function evaluateHeaderTabLayout(
  metrics: HeaderTabLayoutMetrics,
  options: { requireLabels?: boolean; requireIconsOnly?: boolean } = {},
): { ok: boolean; reason?: string } {
  if (!metrics.iconsVisible) {
    return { ok: false, reason: 'iconos de pestañas no visibles' };
  }
  if (options.requireLabels && !metrics.labelsVisible) {
    return {
      ok: false,
      reason: `se esperaban nombres visibles (titulo=${metrics.titleWidth.toFixed(1)}px, proyectado=${metrics.projectedTitleWidth.toFixed(1)}px)`,
    };
  }
  if (options.requireIconsOnly && metrics.labelsVisible) {
    return {
      ok: false,
      reason: `se esperaban solo iconos (titulo=${metrics.titleWidth.toFixed(1)}px)`,
    };
  }
  if (metrics.labelsVisible) {
    if (metrics.titleWidth < HEADER_TITLE_MIN_PX - HEADER_TITLE_TOLERANCE_PX) {
      return {
        ok: false,
        reason: `titulo demasiado estrecho con nombres visibles: ${metrics.titleWidth.toFixed(1)}px < ${HEADER_TITLE_MIN_PX - HEADER_TITLE_TOLERANCE_PX}px`,
      };
    }
    return { ok: true };
  }
  if (metrics.projectedTitleWidth >= HEADER_TITLE_MIN_PX + HEADER_TITLE_TOLERANCE_PX) {
    return {
      ok: false,
      reason: `solo iconos aunque los nombres cabian (titulo proyectado=${metrics.projectedTitleWidth.toFixed(1)}px >= ${HEADER_TITLE_MIN_PX + HEADER_TITLE_TOLERANCE_PX}px)`,
    };
  }
  return { ok: true };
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

  test('b: cabecera adapta nombres o iconos segun espacio disponible con biblioteca abierta', async ({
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
      await expect
        .poll(async () => evaluateHeaderTabLayout(await measureHeaderTabLayout(page)), {
          message: 'layout coherente a 1280',
        })
        .toEqual({ ok: true });

      await page.setViewportSize({ width: 1440, height: 800 });
      await setLibraryOpen(page, true, 1440);
      await expect
        .poll(async () => evaluateHeaderTabLayout(await measureHeaderTabLayout(page)), {
          message: 'layout coherente a 1440',
        })
        .toEqual({ ok: true });

      await page.setViewportSize({ width: 1920, height: 800 });
      await setLibraryOpen(page, true, 1920);
      await expect
        .poll(
          async () =>
            evaluateHeaderTabLayout(await measureHeaderTabLayout(page), { requireLabels: true }),
          { message: 'nombres visibles a 1920' },
        )
        .toEqual({ ok: true });

      await page.setViewportSize({ width: 1024, height: 800 });
      await setLibraryOpen(page, true, 1024);
      await expect
        .poll(
          async () =>
            evaluateHeaderTabLayout(await measureHeaderTabLayout(page), { requireIconsOnly: true }),
          { message: 'solo iconos a 1024' },
        )
        .toEqual({ ok: true });

      await page.setViewportSize({ width: 1920, height: 800 });
      await setLibraryOpen(page, true, 1920);
      await expect
        .poll(
          async () =>
            evaluateHeaderTabLayout(await measureHeaderTabLayout(page), { requireLabels: true }),
          { message: 'nombres visibles al volver a 1920 desde 1024' },
        )
        .toEqual({ ok: true });

      const wideFontStyle = await page.addStyleTag({
        content:
          'header nav[aria-label="Vistas principales"] button { letter-spacing: 0.14em !important; }',
      });
      await page.setViewportSize({ width: 1280, height: 800 });
      await setLibraryOpen(page, true, 1280);
      await expect
        .poll(
          async () =>
            evaluateHeaderTabLayout(await measureHeaderTabLayout(page), { requireIconsOnly: true }),
          { message: 'fuente ancha a 1280 pasa a iconos cuando no caben los nombres' },
        )
        .toEqual({ ok: true });
      await assertNoOverlap(page, '1280x800 fuente ancha');
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasOverflow, 'sin desborde horizontal a 1280 con fuente ancha').toBe(false);

      await wideFontStyle.evaluate((el) => el.remove());

      await page.setViewportSize({ width: 1440, height: 800 });
      await setLibraryOpen(page, true, 1440);
      await expect
        .poll(
          async () =>
            evaluateHeaderTabLayout(await measureHeaderTabLayout(page), { requireLabels: true }),
          { message: 'nombres visibles a 1440 sin fuente ancha' },
        )
        .toEqual({ ok: true });

      await page.locator('header nav[aria-label="Vistas principales"]').evaluate((nav) => {
        for (const span of Array.from(nav.querySelectorAll('button span'))) {
          span.classList.add('sr-only');
        }
      });
      const forcedIconsCheck = evaluateHeaderTabLayout(await measureHeaderTabLayout(page));
      expect(
        forcedIconsCheck.ok,
        'debe fallar si se fuerzan iconos cuando los nombres caben a 1440',
      ).toBe(false);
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
