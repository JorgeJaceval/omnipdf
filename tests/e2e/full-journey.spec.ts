import { expect, test } from '@playwright/test';
import { buildSamplePdf as createSamplePdf } from './helpers';

test.describe('OmniPDF E2E — Full user journey', () => {
  test('executes end-to-end workflow: upload, FTS5, reader persistence, annotations, bidirectional notes & XSS defense, Page Studio, Workbench versions/diff/merge, and share lifecycle', async ({
    page,
    request,
  }) => {
    const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const uniqueFtsToken = `ORBITALTOKEN${runId.replace(/-/g, '')}`;
    const doc1Title = `Manual Orbital ${runId}`;
    const doc2Title = `Anexo Comparativo ${runId}`;
    const mergedTitle = `Unido E2E ${runId}`;
    const createdDocIds: string[] = [];
    const createdNoteIds: string[] = [];

    try {
      const pdf1Bytes = await createSamplePdf(
        [
          `Pagina uno contiene el identificador ${uniqueFtsToken} para indexacion FTS5.`,
          'Pagina dos describe protocolos de navegacion y lectura comoda.',
          'Pagina tres resume conclusiones y anexos tecnicos.',
        ],
        { title: doc1Title, author: 'OmniPDF E2E' },
      );

      // (a) Upload real 3-page PDF and locate it via FTS5 search
      let doc1Id = '';
      await test.step('Upload 3-page PDF and verify library listing + FTS5 search', async () => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'OmniPDF' })).toBeVisible();
        await expect(page.getByLabel('Seleccionar workspace')).not.toHaveValue('');

        const [uploadRes] = await Promise.all([
          page.waitForResponse(
            (res) => res.url().endsWith('/api/documents') && res.request().method() === 'POST',
          ),
          page.getByTestId('pdf-upload-input').setInputFiles({
            name: `manual-orbital-${runId}.pdf`,
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdf1Bytes),
          }),
        ]);
        expect(uploadRes.status()).toBe(201);
        const uploadBody = (await uploadRes.json()) as {
          document: { id: string; title: string; pageCount: number };
        };
        doc1Id = uploadBody.document.id;
        createdDocIds.push(doc1Id);
        expect(uploadBody.document.pageCount).toBe(3);

        const docItem = page.getByTestId(`document-item-${doc1Id}`);
        await expect(docItem).toBeVisible();
        await expect(docItem).toContainText(doc1Title);
        await expect(docItem).toContainText('Pág. 1/3');

        // Full-text search FTS5
        const [searchRes] = await Promise.all([
          page.waitForResponse(
            (res) => res.url().includes('/api/search') && res.url().includes(uniqueFtsToken),
          ),
          page.getByTestId('fts-search-input').fill(uniqueFtsToken),
        ]);
        expect(searchRes.status()).toBe(200);

        const ftsResults = page.getByTestId('fts-search-results');
        await expect(ftsResults).toBeVisible();
        await expect(ftsResults).toContainText('1 coincidencia(s)');
        await expect(ftsResults).toContainText(doc1Title);

        await page.getByRole('button', { name: 'Limpiar búsqueda' }).click();
        await expect(ftsResults).toBeHidden();
      });

      // (b) Reader: switch to dark/inverted theme + protectImages + page 2 + reload persistence
      await test.step('Change reader theme, enable protectImages, navigate to page 2, and verify SQLite persistence across reload', async () => {
        await page.getByTestId('tab-reader').click();
        await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 1 / 3');

        const waitForDocPatch = () =>
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}`) &&
              res.request().method() === 'PATCH' &&
              res.status() === 200,
          );

        await page.getByTestId('reader-typography-toggle').click();
        await expect(page.getByTestId('reader-settings-panel')).toBeVisible();

        // Switch theme to Dark first, then Inverted
        await Promise.all([waitForDocPatch(), page.getByTestId('theme-dark').click()]);
        await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute('data-theme', 'dark');

        await Promise.all([waitForDocPatch(), page.getByTestId('theme-inverted').click()]);
        await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute(
          'data-theme',
          'inverted',
        );

        // Enable Protect Images toggle
        await Promise.all([waitForDocPatch(), page.getByTestId('protect-images-toggle').check()]);
        await expect(page.getByTestId('protect-images-toggle')).toBeChecked();
        await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute(
          'data-protect-images',
          'true',
        );
        const filterStyle = await page
          .getByTestId('reader-canvas-filter-layer')
          .evaluate((el) => (el as HTMLElement).style.filter);
        expect(filterStyle).not.toBe('');
        expect(filterStyle).not.toBe('none');

        // Advance to page 2
        await Promise.all([
          waitForDocPatch(),
          page.getByRole('button', { name: 'Página siguiente' }).click(),
        ]);
        await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 3');

        // Reload page and confirm theme, protectImages, and currentPage persisted in SQLite
        await page.reload();
        await expect(page.getByTestId(`document-item-${doc1Id}`)).toBeVisible();
        await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 3');
        await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute(
          'data-theme',
          'inverted',
        );
        await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute(
          'data-protect-images',
          'true',
        );
        await page.getByTestId('reader-typography-toggle').click();
        await expect(page.getByTestId('theme-inverted')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('protect-images-toggle')).toBeChecked();
        await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();
      });

      // (c) Create annotation + Markdown note with [[pdf:<id>#p=2]] + bidirectional jump + XSS guard
      const annotationText = `Anotacion E2E ${runId}`;
      await test.step('Create annotation and bidirectional Markdown note with XSS payloads safely neutralized', async () => {
        await page
          .getByPlaceholder('Texto de la anotación (o dibuja en el PDF)...')
          .fill(annotationText);

        const [annRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/annotations`) &&
              res.request().method() === 'POST',
          ),
          page.getByRole('button', { name: /Añadir Nota adhesiva en p\.2/ }).click(),
        ]);
        expect(annRes.status()).toBe(201);
        await expect(page.getByRole('heading', { name: 'Anotaciones (1)' })).toBeVisible();
        await expect(page.getByText(annotationText).first()).toBeVisible();

        // Open Notes tab
        await page.getByTestId('tab-notes').click();
        await expect(page.getByTestId('insert-pdf-link-btn')).toBeVisible();

        // Insert bidirectional link to current page (p.2)
        await page.getByTestId('insert-pdf-link-btn').click();
        const markdownInput = page.getByTestId('note-markdown-input');
        await expect(markdownInput).toHaveValue(`[[pdf:${doc1Id}#p=2]]`);

        // Add XSS payloads alongside the bidirectional link
        const noteMarkdown = [
          `Referencia directa: [[pdf:${doc1Id}#p=2]]`,
          '',
          'Vector XSS script: <script>window.__xss=1</script>',
          'Vector XSS enlace: [x](javascript:alert(1))',
        ].join('\n');
        await markdownInput.fill(noteMarkdown);

        // Save note and verify backlinks panel updates
        const [noteRes] = await Promise.all([
          page.waitForResponse(
            (res) => res.url().endsWith('/api/notes') && res.request().method() === 'POST',
          ),
          page.getByTestId('save-note-btn').click(),
        ]);
        expect(noteRes.status()).toBe(201);
        const noteBody = (await noteRes.json()) as { note: { id: string } };
        createdNoteIds.push(noteBody.note.id);

        const backlinksPanel = page.getByTestId('backlinks-panel');
        await expect(backlinksPanel).toContainText('Backlinks a este documento (1)');
        await expect(backlinksPanel).toContainText('Ir a p.2');

        // Confirm XSS did NOT execute and javascript: link was blocked
        const preview = page.getByTestId('note-markdown-preview');
        await expect(preview).toBeVisible();
        await expect(preview.locator('script')).toHaveCount(0);
        await expect(preview.locator('a[href^="javascript:"]')).toHaveCount(0);
        await expect(preview.getByTestId('blocked-unsafe-link')).toBeVisible();
        await expect(preview.getByTestId('blocked-unsafe-link')).toHaveText('x');

        const xssValue = await page.evaluate(
          () => (window as unknown as { __xss?: unknown }).__xss,
        );
        expect(xssValue).toBeUndefined();

        // Step to page 1 in Notes compact viewer, then click bidirectional link to jump back to page 2
        await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}`) &&
              res.request().method() === 'PATCH' &&
              res.status() === 200,
          ),
          page.getByRole('button', { name: 'Página anterior en notas' }).click(),
        ]);
        await expect(page.getByText('p.1 / 3')).toBeVisible();

        const pdfLink = preview.getByTestId('pdf-bidirectional-link');
        await expect(pdfLink).toHaveAttribute('data-doc-id', doc1Id);
        await expect(pdfLink).toHaveAttribute('data-page', '2');

        await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}`) &&
              res.request().method() === 'PATCH' &&
              res.status() === 200,
          ),
          pdfLink.click(),
        ]);
        await expect(page.getByText('p.2 / 3')).toBeVisible();

        // Confirm ReaderTab also reflects page 2
        await page.getByTestId('tab-reader').click();
        await expect(page.getByTestId('reader-page-indicator')).toHaveText('Página 2 / 3');
      });

      // (d) Page Studio (rotate + reorder + apply) & Workbench (watermark + compress + versions + restore)
      await test.step('Rotate/reorder pages in Page Studio, apply watermark/compress in Workbench, and restore v1 from version history', async () => {
        await page.getByTestId('tab-studio').click();

        const card1 = page.getByTestId('studio-page-card-1');
        await expect(card1).toBeVisible();
        await expect(page.getByTestId('studio-page-card-2')).toBeVisible();
        await expect(page.getByTestId('studio-page-card-3')).toBeVisible();

        await card1.getByRole('button', { name: 'Rotar página 1 90 grados' }).click();
        await expect(card1).toContainText('90°');
        await card1.getByRole('button', { name: 'Mover página 1 a la derecha' }).click();
        await expect(card1).toContainText('#2');

        const [studioRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/pages/studio`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId('apply-page-studio-btn').click(),
        ]);
        expect(studioRes.status()).toBe(200);

        // Open Workbench
        await page.getByTestId('tab-workbench').click();
        await expect(page.getByTestId('redact-visual-warning')).toBeVisible();

        const versionHistory = page.getByTestId('version-history-section');
        await expect(versionHistory).toBeVisible();
        await expect(versionHistory).toContainText('Historial de versiones (2)');

        // Apply watermark -> v3
        const [wmRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/workbench/watermark`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId('workbench-watermark-submit').click(),
        ]);
        expect(wmRes.status()).toBe(200);
        await expect(versionHistory).toContainText('Historial de versiones (3)');
        await expect(versionHistory).toContainText('watermark');

        // Compress PDF -> v4 + stats result
        const [compressRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/workbench/compress`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId('workbench-compress-submit').click(),
        ]);
        expect(compressRes.status()).toBe(200);
        await expect(page.getByTestId('compress-stats-result')).toBeVisible();
        await expect(versionHistory).toContainText('Historial de versiones (4)');

        // Restore v1 from version history
        const versionsRes = await request.get(`/api/documents/${doc1Id}/versions`);
        expect(versionsRes.ok()).toBeTruthy();
        const versionsBody = (await versionsRes.json()) as {
          versions: Array<{ id: string; versionNumber: number }>;
        };
        const v1 = versionsBody.versions.find((v) => v.versionNumber === 1);
        expect(v1).toBeDefined();

        const [restoreRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/versions/${v1!.id}/restore`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId(`version-restore-btn-${v1!.id}`).click(),
        ]);
        expect(restoreRes.status()).toBe(200);
        await expect(versionHistory).toContainText('Historial de versiones (5)');
        await expect(versionHistory).toContainText('restore');
      });

      // (e) Upload second PDF and execute Visual Diff + Merge PDFs
      await test.step('Upload second PDF and run Visual Diff and Merge PDFs in Workbench', async () => {
        const pdf2Bytes = await createSamplePdf(
          [
            'Linea exclusiva del segundo PDF para comparacion visual.',
            'Segunda pagina del anexo comparativo.',
          ],
          { title: doc2Title, author: 'OmniPDF E2E' },
        );

        const [upload2Res] = await Promise.all([
          page.waitForResponse(
            (res) => res.url().endsWith('/api/documents') && res.request().method() === 'POST',
          ),
          page.getByTestId('pdf-upload-input').setInputFiles({
            name: `anexo-${runId}.pdf`,
            mimeType: 'application/pdf',
            buffer: Buffer.from(pdf2Bytes),
          }),
        ]);
        expect(upload2Res.status()).toBe(201);
        const upload2Body = (await upload2Res.json()) as { document: { id: string } };
        const doc2Id = upload2Body.document.id;
        createdDocIds.push(doc2Id);
        await expect(page.getByTestId(`document-item-${doc2Id}`)).toBeVisible();

        // Diff doc2 against doc1
        await page.getByLabel('Documento destino para comparar').selectOption(doc1Id);
        const [diffRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc2Id}/workbench/diff`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId('workbench-diff-submit').click(),
        ]);
        expect(diffRes.status()).toBe(200);

        const diffResult = page.getByTestId('workbench-diff-result');
        await expect(diffResult).toBeVisible();
        await expect(diffResult).toContainText('Páginas: 2 → 3');
        expect(await diffResult.locator('[data-diff-type="added"]').count()).toBeGreaterThan(0);

        // Merge doc1 + doc2 into a 5-page PDF
        const mergeForm = page.locator('form', { hasText: 'Unir PDFs (Merge)' });
        await mergeForm.getByLabel(new RegExp(doc1Title)).check();
        await mergeForm.getByLabel(new RegExp(doc2Title)).check();
        await mergeForm.getByPlaceholder('Título del PDF unido (opcional)').fill(mergedTitle);

        const [mergeRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith('/api/workbench/merge') && res.request().method() === 'POST',
          ),
          mergeForm.getByRole('button', { name: 'Unir (2)' }).click(),
        ]);
        expect(mergeRes.status()).toBe(201);
        const mergeBody = (await mergeRes.json()) as {
          document: { id: string; pageCount: number };
        };
        createdDocIds.push(mergeBody.document.id);
        expect(mergeBody.document.pageCount).toBe(5);
        await expect(page.getByTestId(`document-item-${mergeBody.document.id}`)).toBeVisible();
        await expect(page.getByTestId(`document-item-${mergeBody.document.id}`)).toContainText(
          'Pág. 1/5',
        );
      });

      // (f) Share link + QR SVG + PublicShareView + Revoke + PublicShareError
      await test.step('Create public share link with QR SVG, inspect PublicShareView, revoke, and verify error state', async () => {
        await page
          .getByTestId(`document-item-${doc1Id}`)
          .getByRole('button', { name: new RegExp(`^${doc1Title}`) })
          .click();
        await page.getByTestId('tab-share').click();

        const shareTitle = `Revision Publica ${runId}`;
        await page.getByPlaceholder('Ej: Revisión equipo de diseño').fill(shareTitle);

        const [shareRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/documents/${doc1Id}/shares`) &&
              res.request().method() === 'POST',
          ),
          page.getByTestId('create-share-btn').click(),
        ]);
        expect(shareRes.status()).toBe(201);
        const shareBody = (await shareRes.json()) as {
          share: { id: string; token: string };
        };
        const { id: shareId, token: shareToken } = shareBody.share;

        const shareCard = page.getByTestId(`share-card-${shareId}`);
        await expect(shareCard).toBeVisible();
        await expect(shareCard).toContainText('Activo');
        const qrSvg = shareCard.getByTestId('share-qr-svg');
        await expect(qrSvg).toBeVisible();
        expect(await qrSvg.locator('rect').count()).toBeGreaterThan(10);

        // Visit /share/<token> and verify PublicShareView
        await page.goto(`/share/${encodeURIComponent(shareToken)}`);
        const publicView = page.getByTestId('public-share-view');
        await expect(publicView).toBeVisible();
        await expect(publicView).toContainText(shareTitle);
        await expect(publicView).toContainText('Solo lectura');
        await expect(page.getByTestId('public-share-download-btn')).toBeVisible();
        await expect(page.getByTestId('public-share-annotations')).toBeVisible();
        await expect(page.getByTestId('public-share-annotations')).toContainText(annotationText);

        // Return to workspace, revoke the share link, and confirm revoked state on /share/<token>
        await page.goto('/');
        await page
          .getByTestId(`document-item-${doc1Id}`)
          .getByRole('button', { name: new RegExp(`^${doc1Title}`) })
          .click();
        await page.getByTestId('tab-share').click();

        const cardBeforeRevoke = page.getByTestId(`share-card-${shareId}`);
        await expect(cardBeforeRevoke).toBeVisible();

        const [revokeRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().endsWith(`/api/shares/${shareId}`) && res.request().method() === 'DELETE',
          ),
          cardBeforeRevoke.getByRole('button', { name: 'Revocar' }).click(),
        ]);
        expect(revokeRes.status()).toBe(200);
        await expect(cardBeforeRevoke).toContainText('Revocado');

        await page.goto(`/share/${encodeURIComponent(shareToken)}`);
        const publicError = page.getByTestId('public-share-error');
        await expect(publicError).toBeVisible();
        await expect(publicError).toContainText('Enlace compartido no disponible');
      });
    } finally {
      for (const noteId of createdNoteIds) {
        await request.delete(`/api/notes/${noteId}`).catch(() => {});
      }
      for (const docId of createdDocIds) {
        await request.delete(`/api/documents/${docId}`).catch(() => {});
      }
    }
  });
});
