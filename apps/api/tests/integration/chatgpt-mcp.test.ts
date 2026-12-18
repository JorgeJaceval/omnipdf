import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSamplePdf, extractPdfText } from '@omnipdf/pdf-engine';
import { normalizeClientIp } from '../../src/app.js';
import { createTestApp, type TestAppContext } from './helpers.js';

describe('@omnipdf/api ChatGPT Connector & MCP integration', () => {
  const contexts: TestAppContext[] = [];
  const tempDirs: string[] = [];
  const originalToken = process.env.OMNIPDF_CHATGPT_TOKEN;
  const originalApiKey = process.env.OMNIPDF_API_KEY;

  afterEach(() => {
    while (contexts.length > 0) {
      contexts.pop()?.cleanup();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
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
    expect(publicRes.body.document.title).toBe(uploadRes.body.document.title);
    expect(publicRes.body.document).not.toHaveProperty('id');
    expect(publicRes.headers['cache-control']).toBe('no-store');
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

  it('implements Streamable HTTP MCP discovery, CORS, 405 on GET SSE, 404 on .well-known with static SPA, tool annotations, sessions, batch RPC, and Azure IP normalization', async () => {
    delete process.env.OMNIPDF_CHATGPT_TOKEN;
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-mcp-static-'));
    tempDirs.push(staticDir);
    fs.writeFileSync(
      path.join(staticDir, 'index.html'),
      '<!doctype html><html><body>OmniPDF SPA</body></html>',
      'utf-8',
    );

    const ctx = createTestApp({ staticDir });
    contexts.push(ctx);

    // .well-known OAuth probes must return 404 JSON even when staticDir has index.html
    for (const wellKnownPath of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
      '/.well-known/oauth-authorization-server',
    ]) {
      const res = await request(ctx.app).get(wellKnownPath);
      expect(res.status, `Expected 404 for ${wellKnownPath}`).toBe(404);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(res.body.error).toBe('Not found');
    }

    // GET /mcp with Accept: text/event-stream -> 405 Method Not Allowed + Allow header
    const sseGet = await request(ctx.app).get('/mcp').set('Accept', 'text/event-stream');
    expect(sseGet.status).toBe(405);
    expect(sseGet.headers.allow).toContain('POST');

    // GET /mcp without text/event-stream -> 200 metadata
    const metaGet = await request(ctx.app).get('/mcp').set('Accept', 'application/json');
    expect(metaGet.status).toBe(200);
    expect(metaGet.body.transport).toBe('streamable-http');

    // OPTIONS /mcp CORS preflight for ChatGPT
    const preflight = await request(ctx.app)
      .options('/mcp')
      .set('Origin', 'https://chatgpt.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,mcp-session-id');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('*');
    expect(preflight.headers['access-control-allow-headers']).toContain('Mcp-Session-Id');
    expect(preflight.headers['cross-origin-resource-policy']).toBe('cross-origin');

    // DELETE /mcp -> 204
    const delRes = await request(ctx.app).delete('/mcp');
    expect(delRes.status).toBe(204);

    // initialize returns Mcp-Session-Id and MCP-Protocol-Version headers
    const initRes = await request(ctx.app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      });
    expect(initRes.status).toBe(200);
    expect(initRes.headers['mcp-session-id']).toBeTruthy();
    expect(initRes.headers['mcp-protocol-version']).toBe('2025-06-18');

    // tools/list returns MCP annotations on all 6 tools
    const listTools = await request(ctx.app)
      .post('/mcp')
      .set('Mcp-Session-Id', initRes.headers['mcp-session-id'] as string)
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(listTools.status).toBe(200);
    expect(listTools.headers['mcp-session-id']).toBe(initRes.headers['mcp-session-id']);
    const tools = listTools.body.result.tools as Array<{
      name: string;
      annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
        openWorldHint?: boolean;
      };
    }>;
    expect(tools).toHaveLength(6);
    for (const tool of tools) {
      expect(typeof tool.annotations?.readOnlyHint).toBe('boolean');
      expect(tool.annotations?.destructiveHint).toBe(false);
      expect(typeof tool.annotations?.openWorldHint).toBe('boolean');
    }

    // resources/list & prompts/list + JSON-RPC batch array
    const batchRes = await request(ctx.app)
      .post('/mcp')
      .send([
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 10, method: 'resources/list' },
        { jsonrpc: '2.0', id: 11, method: 'prompts/list' },
        { jsonrpc: '2.0', id: 12, method: 'resources/templates/list' },
      ]);
    expect(batchRes.status).toBe(200);
    expect(Array.isArray(batchRes.body)).toBe(true);
    expect(batchRes.body).toEqual([
      { jsonrpc: '2.0', id: 10, result: { resources: [] } },
      { jsonrpc: '2.0', id: 11, result: { prompts: [] } },
      { jsonrpc: '2.0', id: 12, result: { resourceTemplates: [] } },
    ]);

    // normalizeClientIp handles Azure App Service X-Forwarded-For IP:port cleanly
    expect(normalizeClientIp('181.43.212.18:35112')).toBe('181.43.212.18');
    expect(normalizeClientIp('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(normalizeClientIp('::1')).toBe('::1');
  });

  it('supports MCP 2026-07-28 server/discover, resultType complete payloads, SSE negotiation, and Mcp-Name/Mcp-Method CORS headers', async () => {
    delete process.env.OMNIPDF_CHATGPT_TOKEN;
    const ctx = createTestApp();
    contexts.push(ctx);

    const preflight = await request(ctx.app)
      .options('/mcp')
      .set('Origin', 'https://chatgpt.com')
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'content-type,mcp-name,mcp-method,mcp-protocol-version',
      );
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-headers']).toContain('Mcp-Name');
    expect(preflight.headers['access-control-allow-headers']).toContain('Mcp-Method');

    const discoverRes = await request(ctx.app)
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 'disc-1', method: 'server/discover' });
    expect(discoverRes.status).toBe(200);
    expect(discoverRes.headers['mcp-protocol-version']).toBe('2026-07-28');
    expect(discoverRes.body.result.resultType).toBe('complete');
    expect(discoverRes.body.result.supportedVersions).toContain('2026-07-28');
    expect(discoverRes.body.result.capabilities.tools).toBeDefined();
    expect(discoverRes.body.result._meta['io.modelcontextprotocol/serverInfo']).toMatchObject({
      name: 'OmniPDF',
    });

    const listTools2026 = await request(ctx.app)
      .post('/mcp')
      .set('MCP-Protocol-Version', '2026-07-28')
      .send({ jsonrpc: '2.0', id: 20, method: 'tools/list' });
    expect(listTools2026.status).toBe(200);
    expect(listTools2026.headers['mcp-protocol-version']).toBe('2026-07-28');
    expect(listTools2026.body.result.resultType).toBe('complete');
    expect(listTools2026.body.result.tools).toHaveLength(6);

    const call2026 = await request(ctx.app)
      .post('/mcp')
      .set('MCP-Protocol-Version', '2026-07-28')
      .send({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'list_documents', arguments: { limit: 5 } },
      });
    expect(call2026.status).toBe(200);
    expect(call2026.body.result.resultType).toBe('complete');

    // SSE-only Accept framing on POST /mcp
    const ssePost = await request(ctx.app)
      .post('/mcp')
      .set('Accept', 'text/event-stream')
      .send({ jsonrpc: '2.0', id: 22, method: 'ping' });
    expect(ssePost.status).toBe(200);
    expect(ssePost.headers['content-type']).toContain('text/event-stream');
    expect(ssePost.headers['cache-control']).toContain('no-store');
    expect(ssePost.text).toContain('event: message\n');
    const dataLine = ssePost.text.split('\n').find((line) => line.startsWith('data: '));
    expect(dataLine).toBeDefined();
    expect(JSON.parse((dataLine ?? '').slice('data: '.length))).toEqual({
      jsonrpc: '2.0',
      id: 22,
      result: {},
    });
  });
});
