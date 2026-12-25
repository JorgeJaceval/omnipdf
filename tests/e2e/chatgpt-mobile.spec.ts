import { expect, test } from '@playwright/test';

test.describe('OmniPDF E2E — ChatGPT upload, MCP, and comfortable mobile reading', () => {
  test('uploads Markdown via /api/chatgpt/upload, opens mobileReaderUrl on smartphone viewport in reflow mode, switches to PDF fit-width, and exposes MCP tools', async ({
    page,
    request,
  }) => {
    const createdDocIds: string[] = [];

    try {
      // 1. Verify ChatGPT OpenAPI spec and MCP Streamable HTTP tools list
      const specRes = await request.get('/api/chatgpt/openapi.json');
      expect(specRes.status()).toBe(200);
      const specJson = (await specRes.json()) as {
        openapi: string;
        paths: Record<string, unknown>;
      };
      expect(specJson.openapi).toBe('3.1.0');
      expect(specJson.paths['/api/chatgpt/upload']).toBeDefined();

      const mcpListRes = await request.post('/mcp', {
        data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(mcpListRes.status()).toBe(200);
      const mcpListJson = (await mcpListRes.json()) as {
        result: { tools: Array<{ name: string }> };
      };
      expect(mcpListJson.result.tools.map((t) => t.name)).toContain('create_pdf_from_markdown');

      // 2. Simulate ChatGPT sending a Markdown study guide for mobile reading
      const runMarker = `E2EMOBILE${Date.now()}`;
      const uploadRes = await request.post('/api/chatgpt/upload', {
        data: {
          title: `Guía Móvil ${runMarker}`,
          markdown: [
            '# Guía Móvil desde ChatGPT',
            '',
            `Este documento contiene el identificador ${runMarker} para lectura cómoda en smartphone.`,
            '',
            '- Párrafos adaptados al ancho de pantalla',
            '- Control de tamaño de texto y tema visual',
          ].join('\n'),
          tagNames: ['ChatGPT', 'Móvil'],
          mobileOptimized: true,
        },
      });
      expect(uploadRes.status()).toBe(201);
      const uploaded = (await uploadRes.json()) as {
        document: { id: string };
        mobileReaderUrl: string;
      };
      createdDocIds.push(uploaded.document.id);

      const targetPath =
        new URL(uploaded.mobileReaderUrl).pathname + new URL(uploaded.mobileReaderUrl).search;
      expect(targetPath).toContain(`doc=${uploaded.document.id}`);
      expect(targetPath).toContain('mode=reflow');

      // 3. Open returned mobileReaderUrl on a smartphone viewport (390x844)
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(targetPath);

      // Library drawer must start collapsed on smartphone so reader is visible immediately
      await expect(page.getByTestId('library-sidebar')).toBeHidden();
      await expect(page.getByTestId('reader-reflow-stage')).toBeVisible();
      await expect(page.getByTestId('reader-reflow-stage')).toContainText(runMarker);

      // Font size adjustment lives in Ajustes de lectura on mobile
      await page.getByTestId('reader-typography-toggle').click();
      await expect(page.getByTestId('reader-settings-panel')).toBeVisible();
      await expect(page.getByTestId('reflow-font-size')).toHaveText('18px');
      await page.getByTestId('reflow-font-increase').click();
      await expect(page.getByTestId('reflow-font-size')).toHaveText('20px');
      await page.getByRole('button', { name: 'Cerrar ajustes de lectura' }).click();

      // Switch to PDF mode with mobile fit-width active by default
      await page.getByTestId('reader-mode-pdf').click();
      await expect(page.getByTestId('reader-canvas-stage')).toBeVisible();
      await expect(page.getByTestId('reader-canvas-stage')).toHaveAttribute(
        'data-fit-width',
        'true',
      );

      // Open ChatGPT modal from the Más menu
      await page.getByTestId('app-more-menu-toggle').click();
      await page.getByTestId('open-chatgpt-modal-btn').click();
      await expect(page.getByTestId('chatgpt-connect-modal')).toBeVisible();
      await expect(page.getByTestId('chatgpt-openapi-url')).toContainText(
        '/api/chatgpt/openapi.json',
      );
      await expect(page.getByTestId('chatgpt-mcp-url')).toContainText('/mcp');
      await page.getByRole('button', { name: 'Cerrar asistente ChatGPT' }).click();

      // Open collapsible library drawer via mobile toggle
      await page.getByTestId('mobile-library-toggle').click();
      await expect(page.getByTestId('library-sidebar')).toBeVisible();
    } finally {
      for (const docId of createdDocIds) {
        await request.delete(`/api/documents/${docId}`);
      }
    }
  });
});
