import { expect, test } from '@playwright/test';
import { buildSamplePdf as createSamplePdf } from './helpers';

test.describe('OmniPDF E2E — Minimalist comfortable reading, context glossary, shared reflow & mobile resilience', () => {
  test('supports collapsible desktop sidebar, reflow typography persistence, Contexto glossary lookup, keyboard shortcuts, and Zen mode', async ({
    page,
    request,
  }) => {
    const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const docTitle = `Lectura Minimalista ${runId}`;
    const createdDocIds: string[] = [];

    try {
      const pdfBytes = await createSamplePdf(
        [
          [
            'El procesador gráfico (GPU) y la memoria VRAM trabajan con',
            'redes neuronales en PyTorch.',
            '<script>window.__e2eReaderXss = 1;</script>',
          ].join('\n'),
          'En esta segunda página AWS ejecuta tareas con CloudWatch y FTS5.',
        ],
        { title: docTitle },
      );

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/');
      await expect(page.getByLabel('Seleccionar workspace')).not.toHaveValue('');

      const [uploadRes] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().endsWith('/api/documents') && res.request().method() === 'POST',
        ),
        page.getByTestId('pdf-upload-input').setInputFiles({
          name: `minimal-reader-${runId}.pdf`,
          mimeType: 'application/pdf',
          buffer: Buffer.from(pdfBytes),
        }),
      ]);
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      createdDocIds.push(doc.id);

      // Collapse desktop sidebar for distraction-free reading and check no horizontal overflow
      await page.getByTestId('desktop-library-toggle').click();
      await expect(page.getByTestId('library-sidebar')).toBeHidden();
      await expect(page.getByTestId('desktop-library-toggle')).toContainText('OmniPDF');

      const overflowDesktop = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowDesktop).toBe(false);

      // Switch to Texto cómodo (reflow)
      const [textRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}/text`) && res.request().method() === 'GET',
        ),
        page.getByTestId('reader-mode-reflow').click(),
      ]);
      expect(textRes.status()).toBe(200);
      await expect(page.getByTestId('reflow-article')).toBeVisible();
      await expect(page.getByTestId('reader-eta')).toContainText('50%');

      const xssVal = await page.evaluate(
        () => (window as unknown as { __e2eReaderXss?: unknown }).__e2eReaderXss,
      );
      expect(xssVal).toBeUndefined();

      // Open Contexto & Glossary drawer and jump to page 2 via AWS search
      await page.getByTestId('reader-context-toggle').click();
      const contextPanel = page.getByTestId('reader-context-panel');
      await expect(contextPanel).toBeVisible();
      const gpuCard = page.getByTestId('glossary-card-doc-gpu');
      await expect(gpuCard).toBeVisible();
      await expect(gpuCard).toContainText('cálculos simples');

      await page.getByTestId('context-term-search').fill('AWS');
      await expect(page.getByTestId('context-lookup-result')).toContainText('Amazon');
      await page.getByRole('button', { name: /Pág\. 2:/ }).click();
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');

      // Customize Aa typography + Sepia theme + verify persistence across reload
      await page.getByTestId('reader-typography-toggle').click();
      await page.getByTestId('font-family-sans').click();
      await page.getByTestId('measure-narrow').click();
      await page.getByTestId('reading-guide-toggle').check();
      await page.getByTestId('glossary-highlights-toggle').check();

      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}`) &&
            res.request().method() === 'PATCH' &&
            res.status() === 200,
        ),
        page.getByTestId('theme-sepia').click(),
      ]);

      await page.reload();
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 2');
      await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute('data-theme', 'sepia');

      await page.getByTestId('reader-mode-reflow').click();
      const reloadedArticle = page.getByTestId('reflow-article');
      await expect(reloadedArticle).toHaveAttribute('data-font-family', 'sans');
      await expect(reloadedArticle).toHaveAttribute('data-measure', 'narrow');
      await expect(reloadedArticle).toHaveAttribute('data-reading-guide', 'true');

      // Keyboard navigation & Zen mode
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 2');
      await page.keyboard.press('f');
      await expect(page.getByTestId('zen-reader-overlay')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('zen-reader-overlay')).toBeHidden();

      // Create a public share link and verify Texto cómodo + Contexto on /share/:token
      const shareRes = await request.post(`/api/documents/${doc.id}/shares`, {
        data: { title: `Compartido E2E ${runId}`, allowAnnotations: false, allowDownload: true },
      });
      expect(shareRes.status()).toBe(201);
      const { share } = (await shareRes.json()) as { share: { token: string } };

      await page.goto(`/share/${encodeURIComponent(share.token)}`);
      await expect(page.getByTestId('public-share-view')).toBeVisible();
      await page.getByTestId('reader-mode-reflow').click();
      await expect(page.getByTestId('reader-reflow-stage')).toContainText('PyTorch');
      await page.getByTestId('reader-context-toggle').click();
      await expect(page.getByTestId('glossary-card-doc-gpu')).toBeVisible();
      await page.getByTestId('zen-reader-toggle').click();
      await expect(page.getByTestId('zen-reader-overlay')).toBeVisible();
    } finally {
      for (const id of createdDocIds) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });

  test('renders comfortably without horizontal overflow on narrow smartphone viewports (320px/390px) even with corrupt localStorage', async ({
    page,
    request,
  }) => {
    const createdDocIds: string[] = [];

    try {
      const pdfBytes = await createSamplePdf(
        ['Lectura fluida para pantallas muy estrechas con explicación de VRAM y SQLite WAL.'],
        { title: 'Móvil Estrecho' },
      );

      const uploadRes = await request.post('/api/documents', {
        multipart: {
          file: {
            name: 'narrow-mobile.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdfBytes),
          },
          title: 'Móvil Estrecho',
        },
      });
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      createdDocIds.push(doc.id);

      await page.setViewportSize({ width: 320, height: 568 });
      await page.addInitScript(() => {
        window.localStorage.setItem('omnipdf.readerPrefs.v1', '{broken-corrupt-json');
      });

      await page.goto(`/?doc=${encodeURIComponent(doc.id)}&mode=reflow`);
      await expect(page.getByTestId('library-sidebar')).toBeHidden();
      await expect(page.getByTestId('reader-reflow-stage')).toBeVisible();
      await expect(page.getByTestId('reader-reflow-stage')).toContainText('SQLite WAL');

      const overflowMobile320 = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowMobile320).toBe(false);

      await page.setViewportSize({ width: 390, height: 844 });
      const overflowMobile390 = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflowMobile390).toBe(false);
    } finally {
      for (const id of createdDocIds) {
        await request.delete(`/api/documents/${id}`).catch(() => {});
      }
    }
  });
});
