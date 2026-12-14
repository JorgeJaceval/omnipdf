import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSamplePdf, extractPdfText } from '@omnipdf/pdf-engine';
import { createTestApp, type TestAppContext } from './helpers.js';

describe('@omnipdf/api ChatGPT Connector & MCP integration', () => {
  const contexts: TestAppContext[] = [];
  const originalToken = process.env.OMNIPDF_CHATGPT_TOKEN;
  const originalApiKey = process.env.OMNIPDF_API_KEY;

  afterEach(() => {
    while (contexts.length > 0) {
      contexts.pop()?.cleanup();
    }
    if (originalToken === undefined) {
      delete process.env.OMNIPDF_CHATGPT_TOKEN;
    } else {
      process.env.OMNIPDF_CHATGPT_TOKEN = originalToken;
    }
    if (originalApiKey === undefined) {
      delete process.env.OMNIPDF_API_KEY;
    } else {
      process.env.OMNIPDF_API_KEY = originalApiKey;
    }
    vi.restoreAllMocks();
  });

  it('serves ChatGPT status, OpenAPI 3.1 Action schema, and privacy policy', async () => {
    delete process.env.OMNIPDF_CHATGPT_TOKEN;
    delete process.env.OMNIPDF_API_KEY;

    const ctx = createTestApp();
    contexts.push(ctx);

    const statusRes = await request(ctx.app).get('/api/chatgpt/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.enabled).toBe(true);
    expect(statusRes.body.authRequired).toBe(false);
    expect(statusRes.body.openApiUrl).toMatch(/\/api\/chatgpt\/openapi\.json$/);
    expect(statusRes.body.uploadUrl).toMatch(/\/api\/chatgpt\/upload$/);
    expect(statusRes.body.mcpUrl).toMatch(/\/mcp$/);
    expect(statusRes.body.privacyUrl).toMatch(/\/api\/chatgpt\/privacy$/);

    const specRes = await request(ctx.app).get('/api/chatgpt/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.1.0');
    expect(specRes.body.servers?.[0]?.url).toMatch(/^https?:\/\//);
    expect(specRes.body.paths['/api/chatgpt/upload'].post.operationId).toBe('uploadPdfToOmniPdf');
    expect(specRes.body.paths['/api/documents'].get['x-openai-isConsequential']).toBe(false);
    expect(
      specRes.body.components.schemas.ChatGptUploadRequest.properties.openaiFileIdRefs,
    ).toBeDefined();
    expect(specRes.body.components.schemas.ChatGptUploadRequest.properties.pdfBase64).toBeDefined();

    const privacyRes = await request(ctx.app).get('/api/chatgpt/privacy');
    expect(privacyRes.status).toBe(200);
    expect(privacyRes.headers['content-type']).toContain('text/html');
    expect(privacyRes.text).toContain('OmniPDF');
  });

  it('ingests Markdown into a mobile-optimized PDF with auto workspace/collection/tags, FTS5 indexing, and share link', async () => {
    const ctx = createTestApp();
    contexts.push(ctx);

    const uploadRes = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .send({
        title: 'Resumen Arquitectura Móvil',
        markdown:
          '# Lectura en Celular\n\nDocumento generado por ChatGPT para leer cómodamente con tipografía clara y token CHATGPTFTS99.',
        workspaceName: 'Lecturas ChatGPT',
        collectionName: 'Resúmenes IA',
        tagNames: ['ChatGPT', 'Móvil'],
        mobileOptimized: true,
        createShareLink: true,
      });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.document.title).toBe('Resumen Arquitectura Móvil');
    expect(uploadRes.body.documents).toHaveLength(1);
    expect(uploadRes.body.document.tags.map((t: { name: string }) => t.name)).toEqual(
      expect.arrayContaining(['ChatGPT', 'Móvil']),
    );

    const docId = uploadRes.body.document.id as string;
    expect(uploadRes.body.readerUrl).toContain(`/?doc=${docId}`);
    expect(uploadRes.body.mobileReaderUrl).toContain(`/?doc=${docId}&mode=reflow`);
    expect(uploadRes.body.shareUrl).toMatch(/\/share\/[^/]+$/);

    // Search via FTS5
    const searchRes = await request(ctx.app).get('/api/search').query({ q: 'CHATGPTFTS99' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.results.some((r: { documentId: string }) => r.documentId === docId)).toBe(
      true,
    );

    // Inspect created public share link
    const token = (uploadRes.body.shareUrl as string).split('/share/').pop() ?? '';
    const publicRes = await request(ctx.app).get(`/api/public/shares/${token}`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.document.id).toBe(docId);
  });

  it('ingests Base64 PDFs, public pdfUrl fetches, and openaiFileIdRefs arrays', async () => {
    const sample1 = await createSamplePdf(['Contenido remoto PDF uno']);
    const sample2 = await createSamplePdf(['Contenido archivo ChatGPT dos']);

    const mockFetcher = vi.fn(async (url: string) => {
      if (url.includes('file-ref-2')) {
        return { bytes: sample2, filename: 'apunte-2.pdf' };
      }
      return { bytes: sample1, filename: 'remoto-1.pdf' };
    });

    const ctx = createTestApp({ remotePdfFetcher: mockFetcher });
    contexts.push(ctx);

    // 1. pdfBase64
    const base64Res = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .send({
        title: 'PDF por Base64',
        filename: 'base64-doc.pdf',
        pdfBase64: `data:application/pdf;base64,${Buffer.from(sample1).toString('base64')}`,
      });
    expect(base64Res.status).toBe(201);
    const storedBase64 = await request(ctx.app).get(
      `/api/documents/${base64Res.body.document.id}/file`,
    );
    const extracted = await extractPdfText(new Uint8Array(storedBase64.body));
    expect(extracted.fullText).toContain('Contenido remoto PDF uno');

    // 2. pdfUrl
    const urlRes = await request(ctx.app).post('/api/chatgpt/upload').send({
      pdfUrl: 'https://cdn.example.com/papers/remoto-1.pdf',
      title: 'PDF por HTTPS URL',
    });
    expect(urlRes.status).toBe(201);
    expect(urlRes.body.document.title).toBe('PDF por HTTPS URL');

    // 3. openaiFileIdRefs (multiple files)
    const refsRes = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .send({
        title: 'Paquete ChatGPT',
        openaiFileIdRefs: [
          {
            id: 'file-1',
            name: 'primero.pdf',
            mime_type: 'application/pdf',
            download_link: 'https://files.oaiusercontent.com/file-ref-1.pdf',
          },
          {
            id: 'file-2',
            name: 'segundo.pdf',
            mime_type: 'application/pdf',
            download_link: 'https://files.oaiusercontent.com/file-ref-2.pdf',
          },
        ],
      });
    expect(refsRes.status).toBe(201);
    expect(refsRes.body.documents).toHaveLength(2);
    expect(refsRes.body.documents[0].title).toBe('Paquete ChatGPT (1)');
    expect(refsRes.body.documents[1].title).toBe('Paquete ChatGPT (2)');
    expect(mockFetcher).toHaveBeenCalledTimes(3);
  });

  it('enforces optional OMNIPDF_CHATGPT_TOKEN authentication across REST and MCP', async () => {
    process.env.OMNIPDF_CHATGPT_TOKEN = 'super-secret-gpt-token-2026';

    const ctx = createTestApp();
    contexts.push(ctx);

    const statusRes = await request(ctx.app).get('/api/chatgpt/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.authRequired).toBe(true);

    const specRes = await request(ctx.app).get('/api/chatgpt/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.components.securitySchemes.bearerAuth).toBeDefined();

    // Missing / wrong token -> 401
    const unauthRest = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .send({ markdown: '# Sin token' });
    expect(unauthRest.status).toBe(401);

    const wrongMcp = await request(ctx.app)
      .post('/mcp')
      .set('Authorization', 'Bearer wrong-token')
      .send({ jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(wrongMcp.status).toBe(401);

    // Valid Bearer token -> 201
    const bearerRes = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .set('Authorization', 'Bearer super-secret-gpt-token-2026')
      .send({ markdown: '# Con Bearer token', title: 'Privado Bearer' });
    expect(bearerRes.status).toBe(201);

    // Valid X-API-Key header -> 201 / 200
    const apiKeyRes = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .set('X-API-Key', 'super-secret-gpt-token-2026')
      .send({ markdown: '# Con API Key', title: 'Privado API Key' });
    expect(apiKeyRes.status).toBe(201);
  });

  it('supports Streamable HTTP MCP JSON-RPC 2.0 lifecycle and tools', async () => {
    delete process.env.OMNIPDF_CHATGPT_TOKEN;
    const samplePdf = await createSamplePdf(['Contenido MCP desde URL']);
    const ctx = createTestApp({
      remotePdfFetcher: vi.fn(async () => ({
        bytes: samplePdf,
        filename: 'mcp-url.pdf',
      })),
    });
    contexts.push(ctx);

    const metaRes = await request(ctx.app).get('/mcp');
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.transport).toBe('streamable-http');
    expect(metaRes.body.tools).toEqual(
      expect.arrayContaining([
        'create_pdf_from_markdown',
        'upload_pdf_from_url',
        'upload_pdf_base64',
        'search',
        'fetch',
        'list_documents',
      ]),
    );

    const initRes = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      });
    expect(initRes.status).toBe(200);
    expect(initRes.body.result.protocolVersion).toBe('2025-03-26');
    expect(initRes.body.result.capabilities.tools).toBeDefined();

    const notifRes = await request(ctx.app)
      .post('/mcp')
      .send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notifRes.status).toBe(202);

    const listToolsRes = await request(ctx.app)
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(listToolsRes.status).toBe(200);
    expect(listToolsRes.body.result.tools).toHaveLength(6);

    // Call create_pdf_from_markdown
    const createCallRes = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'create_pdf_from_markdown',
          arguments: {
            title: 'Apuntes MCP',
            markdown: '# Estudio MCP\n\nTexto con clave MCPSEARCHTOKEN77 para buscar.',
            mobileOptimized: true,
          },
        },
      });
    expect(createCallRes.status).toBe(200);
    expect(createCallRes.body.result.isError).toBeUndefined();
    const createdPayload = JSON.parse(createCallRes.body.result.content[0].text) as {
      document: { id: string; title: string };
      mobileReaderUrl: string;
    };
    expect(createdPayload.document.title).toBe('Apuntes MCP');
    expect(createdPayload.mobileReaderUrl).toContain('&mode=reflow');

    // Call search, fetch, list_documents, upload_pdf_from_url
    const searchCall = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'search', arguments: { query: 'MCPSEARCHTOKEN77' } },
      });
    const searchData = JSON.parse(searchCall.body.result.content[0].text) as {
      results: Array<{ id: string }>;
    };
    expect(searchData.results[0]?.id).toBe(createdPayload.document.id);

    const fetchCall = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'fetch', arguments: { id: createdPayload.document.id } },
      });
    const fetchData = JSON.parse(fetchCall.body.result.content[0].text) as {
      id: string;
      text: string;
    };
    expect(fetchData.id).toBe(createdPayload.document.id);
    expect(fetchData.text).toContain('MCPSEARCHTOKEN77');

    const urlCall = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'upload_pdf_from_url',
          arguments: { pdfUrl: 'https://example.org/mcp.pdf', title: 'Remoto MCP' },
        },
      });
    expect(urlCall.body.result.isError).toBeUndefined();

    const listDocsCall = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'list_documents', arguments: { limit: 10 } },
      });
    const listData = JSON.parse(listDocsCall.body.result.content[0].text) as {
      documents: Array<{ id: string; mobileReaderUrl: string }>;
    };
    expect(listData.documents).toHaveLength(2);
    expect(listData.documents[0]?.mobileReaderUrl).toContain('&mode=reflow');

    // Unknown tool returns MCP tool error cleanly
    const unknownCall = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'non_existent_tool', arguments: {} },
      });
    expect(unknownCall.status).toBe(200);
    expect(unknownCall.body.result.isError).toBe(true);
  });
});
