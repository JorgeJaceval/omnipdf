import { expect, test } from '@playwright/test';
import { buildSamplePdf as createSamplePdf } from './helpers';

test.describe('OmniPDF E2E — Annotation burn/export and restricted public shares', () => {
  test('exports and burns annotations into a new version and enforces restricted share permissions', async ({
    page,
    request,
  }) => {
    const runId = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const docTitle = `Doc Burn Share ${runId}`;
    const createdDocIds: string[] = [];

    try {
      const pdfBytes = await createSamplePdf(
        ['Pagina uno para quemado y compartir restringido.', 'Pagina dos de prueba.'],
        { title: docTitle },
      );

      await page.goto('/');
      await expect(page.getByLabel('Seleccionar workspace')).not.toHaveValue('');

      const [uploadRes] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().endsWith('/api/documents') && res.request().method() === 'POST',
        ),
        page.getByTestId('pdf-upload-input').setInputFiles({
          name: `burn-share-${runId}.pdf`,
          mimeType: 'application/pdf',
          buffer: Buffer.from(pdfBytes),
        }),
      ]);
      expect(uploadRes.status()).toBe(201);
      const { document: doc } = (await uploadRes.json()) as { document: { id: string } };
      createdDocIds.push(doc.id);

      // Add an annotation, export JSON & MD, and create a restricted link before burning.
      const annContent = `Nota quemada E2E ${runId}`;
      await page.getByPlaceholder('Texto de la anotación (o dibuja en el PDF)...').fill(annContent);
      await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}/annotations`) &&
            res.request().method() === 'POST' &&
            res.status() === 201,
        ),
        page.getByRole('button', { name: /Añadir Nota adhesiva en p\.1/ }).click(),
      ]);

      const [jsonDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-annotations-json-btn').click(),
      ]);
      expect(jsonDownload.suggestedFilename()).toContain('.json');

      const [mdDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('export-annotations-md-btn').click(),
      ]);
      expect(mdDownload.suggestedFilename()).toContain('.md');

      await page.getByTestId('tab-share').click();
      await page.getByLabel('Permitir ver anotaciones').uncheck();
      await page.getByLabel('Permitir descarga del PDF').uncheck();
      await expect(
        page.getByText(/anotaciones que ya estén incrustadas forman parte del PDF/i),
      ).toBeVisible();
      const [priorShareRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}/shares`) &&
            res.request().method() === 'POST',
        ),
        page.getByTestId('create-share-btn').click(),
      ]);
      expect(priorShareRes.status()).toBe(201);
      const { share: priorShare } = (await priorShareRes.json()) as { share: { id: string } };

      await page.getByTestId('tab-reader').click();
      const dismissBurnDialog = page.waitForEvent('dialog').then(async (dialog) => {
        expect(dialog.message()).toMatch(/permanentemente en el PDF/i);
        expect(dialog.message()).toMatch(/revocados/i);
        await dialog.dismiss();
      });
      await Promise.all([dismissBurnDialog, page.getByTestId('burn-annotations-btn').click()]);
      const sharesAfterCancel = (await (
        await request.get(`/api/documents/${doc.id}/shares`)
      ).json()) as {
        shares: Array<{ id: string; revokedAt?: string | null }>;
      };
      const stillActive = sharesAfterCancel.shares.find((share) => share.id === priorShare.id);
      expect(stillActive).toBeDefined();
      expect(stillActive).not.toHaveProperty('revokedAt');

      const [burnRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}/annotations/burn`) &&
            res.request().method() === 'POST',
        ),
        Promise.all([
          page.waitForEvent('dialog').then((dialog) => dialog.accept()),
          page.getByTestId('burn-annotations-btn').click(),
        ]),
      ]);
      expect(burnRes.status()).toBe(200);

      // Verify version history reflects the burned version
      await page.getByTestId('tab-workbench').click();
      await expect(page.getByTestId('version-history-section')).toContainText(
        'Historial de versiones (2)',
      );
      await expect(page.getByTestId('version-history-section')).toContainText('burn-annotations');

      await page.getByTestId('tab-share').click();
      await expect(page.getByTestId(`share-card-${priorShare.id}`)).toContainText('Revocado');

      // Create a restricted share link (no download, no annotations)
      await page.getByLabel('Permitir ver anotaciones').uncheck();
      await page.getByLabel('Permitir descarga del PDF').uncheck();

      const [shareRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().endsWith(`/api/documents/${doc.id}/shares`) &&
            res.request().method() === 'POST',
        ),
        page.getByTestId('create-share-btn').click(),
      ]);
      expect(shareRes.status()).toBe(201);
      const { share } = (await shareRes.json()) as { share: { id: string; token: string } };

      await page.goto(`/share/${encodeURIComponent(share.token)}`);
      await expect(page.getByTestId('public-share-view')).toBeVisible();
      await expect(page.getByText('Descarga deshabilitada')).toBeVisible();
      await expect(page.getByTestId('public-share-download-btn')).toHaveCount(0);
      await expect(page.getByTestId('public-share-annotations')).toHaveCount(0);

      // Invalid share token renders PublicShareView error card
      await page.goto('/share/invalid-token-e2e-does-not-exist');
      await expect(page.getByTestId('public-share-error')).toBeVisible();
    } finally {
      for (const docId of createdDocIds) {
        await request.delete(`/api/documents/${docId}`).catch(() => {});
      }
    }
  });
});
