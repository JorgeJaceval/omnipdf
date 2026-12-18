import { randomUUID } from 'node:crypto';
import type { SQLInputValue } from 'node:sqlite';
import type { IncomingHttpHeaders } from 'node:http';
import { Router } from 'express';
import { z } from 'zod';
import { extractPdfText } from '@omnipdf/pdf-engine';
import {
  ChatGptUploadSchema,
  OMNIPDF_APP_NAME,
  OMNIPDF_VERSION,
  sanitizeFtsQuery,
} from '@omnipdf/shared';
import { badRequest, parseSchema } from '../errors.js';
import { mapDocument, mapSearchResult, type DbRow } from '../mappers.js';
import { requireChatGptAuth, resolvePublicOrigin } from '../services/chatgptAuth.js';
import { ingestFromChatGptPayload } from '../services/chatgptUpload.js';
import {
  getTagsForDocuments,
  readDocumentBytes,
  requireDocumentById,
  type AppContext,
} from '../services/documents.js';

const McpRpcRequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
});

const MCP_TOOLS = [
  {
    name: 'create_pdf_from_markdown',
    description:
      'Converts Markdown or structured text from ChatGPT into a mobile-optimized PDF in OmniPDF and returns direct reading links for smartphone.',
    annotations: {
      title: 'Create Mobile PDF from Markdown',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['markdown'],
      properties: {
        markdown: {
          type: 'string',
          description: 'Markdown or plain text content to convert to PDF.',
        },
        title: { type: 'string', description: 'Document title shown in the OmniPDF library.' },
        workspaceName: {
          type: 'string',
          description: 'Optional workspace name (defaults to Personal).',
        },
        collectionName: { type: 'string', description: 'Optional collection folder name.' },
        tagNames: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional tags to attach.',
        },
        mobileOptimized: {
          type: 'boolean',
          description:
            'Use phone-friendly portrait dimensions and readable typography (default true).',
        },
        createShareLink: {
          type: 'boolean',
          description: 'Also generate a public read-only share URL.',
        },
      },
    },
  },
  {
    name: 'upload_pdf_from_url',
    description:
      'Downloads a PDF from a public HTTPS URL and saves it to the OmniPDF library for comfortable mobile reading.',
    annotations: {
      title: 'Import PDF from HTTPS URL',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: {
      type: 'object',
      required: ['pdfUrl'],
      properties: {
        pdfUrl: { type: 'string', format: 'uri', description: 'Public HTTPS URL to a PDF file.' },
        title: { type: 'string', description: 'Optional document title.' },
        workspaceName: { type: 'string' },
        collectionName: { type: 'string' },
        tagNames: { type: 'array', items: { type: 'string' } },
        createShareLink: { type: 'boolean' },
      },
    },
  },
  {
    name: 'upload_pdf_base64',
    description: 'Uploads a Base64-encoded PDF file directly into OmniPDF.',
    annotations: {
      title: 'Upload Base64 PDF',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['pdfBase64'],
      properties: {
        pdfBase64: { type: 'string', description: 'Base64-encoded PDF binary.' },
        filename: { type: 'string' },
        title: { type: 'string' },
        workspaceName: { type: 'string' },
        collectionName: { type: 'string' },
        tagNames: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'search',
    description: 'Full-text search across indexed PDFs in OmniPDF.',
    annotations: {
      title: 'Search OmniPDF Library',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Search terms.' },
      },
    },
  },
  {
    name: 'fetch',
    description: 'Fetches metadata and full extracted text for an OmniPDF document by ID.',
    annotations: {
      title: 'Fetch OmniPDF Document Text',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Document ID.' },
      },
    },
  },
  {
    name: 'list_documents',
    description: 'Lists documents saved in OmniPDF with reading progress and direct mobile URLs.',
    annotations: {
      title: 'List OmniPDF Documents',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Optional text filter.' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
  },
];

async function executeMcpTool(
  ctx: AppContext,
  toolName: string,
  args: Record<string, unknown>,
  origin: string,
): Promise<unknown> {
  if (toolName === 'create_pdf_from_markdown') {
    const payload = parseSchema(ChatGptUploadSchema, {
      markdown: args.markdown,
      title: args.title,
      workspaceName: args.workspaceName,
      collectionName: args.collectionName,
      tagNames: args.tagNames,
      mobileOptimized: args.mobileOptimized,
      createShareLink: args.createShareLink,
    });
    return ingestFromChatGptPayload(ctx, payload, origin);
  }

  if (toolName === 'upload_pdf_from_url') {
    const payload = parseSchema(ChatGptUploadSchema, {
      pdfUrl: args.pdfUrl,
      title: args.title,
      workspaceName: args.workspaceName,
      collectionName: args.collectionName,
      tagNames: args.tagNames,
      createShareLink: args.createShareLink,
    });
    return ingestFromChatGptPayload(ctx, payload, origin);
  }

  if (toolName === 'upload_pdf_base64') {
    const payload = parseSchema(ChatGptUploadSchema, {
      pdfBase64: args.pdfBase64,
      filename: args.filename,
      title: args.title,
      workspaceName: args.workspaceName,
      collectionName: args.collectionName,
      tagNames: args.tagNames,
    });
    return ingestFromChatGptPayload(ctx, payload, origin);
  }

  if (toolName === 'search') {
    const rawQuery = typeof args.query === 'string' ? args.query : '';
    const ftsQuery = sanitizeFtsQuery(rawQuery);
    if (!ftsQuery) {
      return { results: [] };
    }
    const rows = ctx.db
      .prepare(
        `
        SELECT d.id AS document_id, d.title AS title, snippet(documents_fts, -1, '[', ']', '...', 24) AS snippet,
               bm25(documents_fts) AS rank, d.page_count AS page_count, d.updated_at AS updated_at
        FROM documents_fts
        INNER JOIN documents d ON d.id = documents_fts.document_id
        WHERE documents_fts MATCH ?
        ORDER BY rank ASC, d.updated_at DESC
        LIMIT 25
      `,
      )
      .all(ftsQuery) as DbRow[];

    return {
      results: rows.map((row) => {
        const hit = mapSearchResult(row);
        return {
          id: hit.documentId,
          title: hit.title,
          text: hit.snippet,
          url: `${origin}/?doc=${encodeURIComponent(hit.documentId)}`,
        };
      }),
    };
  }

  if (toolName === 'fetch') {
    const id = typeof args.id === 'string' ? args.id.trim() : '';
    if (!id) {
      throw badRequest('Tool "fetch" requires "id"');
    }
    const doc = requireDocumentById(ctx.db, id);
    const bytes = readDocumentBytes(ctx, doc.sha256);
    const extracted = await extractPdfText(bytes);
    const text =
      extracted.fullText.trim().length > 0 ? extracted.fullText : (doc.extractedText ?? '');
    return {
      id: doc.id,
      title: doc.title,
      text,
      url: `${origin}/?doc=${encodeURIComponent(doc.id)}`,
      metadata: {
        pageCount: doc.pageCount,
        currentPage: doc.currentPage,
        sizeBytes: doc.sizeBytes,
        updatedAt: doc.updatedAt,
      },
    };
  }

  if (toolName === 'list_documents') {
    const rawQ = typeof args.q === 'string' ? args.q : '';
    const ftsQuery = rawQ.trim().length > 0 ? sanitizeFtsQuery(rawQ) : '';
    const limit =
      typeof args.limit === 'number' && Number.isInteger(args.limit)
        ? Math.max(1, Math.min(50, args.limit))
        : 20;

    if (rawQ.trim().length > 0 && ftsQuery.length === 0) {
      return { documents: [] };
    }

    const params: SQLInputValue[] = [];
    const sql = ftsQuery
      ? `SELECT d.* FROM documents d INNER JOIN documents_fts ON documents_fts.document_id = d.id WHERE documents_fts MATCH ? ORDER BY bm25(documents_fts) ASC, d.updated_at DESC LIMIT ?`
      : `SELECT d.* FROM documents d ORDER BY d.updated_at DESC LIMIT ?`;

    if (ftsQuery) params.push(ftsQuery);
    params.push(limit);

    const rows = ctx.db.prepare(sql).all(...params) as DbRow[];
    const docIds = rows
      .map((r) => (typeof r.id === 'string' ? r.id : ''))
      .filter((id) => id.length > 0);
    const tagsByDoc = getTagsForDocuments(ctx.db, docIds);
    return {
      documents: rows.map((row) => {
        const doc = mapDocument(row, tagsByDoc.get(typeof row.id === 'string' ? row.id : '') ?? []);
        return {
          ...doc,
          readerUrl: `${origin}/?doc=${encodeURIComponent(doc.id)}`,
          mobileReaderUrl: `${origin}/?doc=${encodeURIComponent(doc.id)}&mode=reflow`,
        };
      }),
    };
  }

  throw badRequest(`Unknown MCP tool: ${toolName}`);
}

type McpRpcRequest = z.infer<typeof McpRpcRequestSchema>;

const MCP_SUPPORTED_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'] as const;
const MCP_SERVER_INSTRUCTIONS =
  'Use create_pdf_from_markdown for ChatGPT-authored reports, bulletins, or guides (mobileOptimized=true), upload_pdf_from_url for public HTTPS PDF links, upload_pdf_base64 for small PDF files, and search/fetch/list_documents to query OmniPDF.';

function isMcpLoggingEnabled(): boolean {
  return process.env.NODE_ENV !== 'test' && !process.env.VITEST;
}

function isStateless2026Protocol(headers: IncomingHttpHeaders, rpc: McpRpcRequest): boolean {
  if (rpc.method === 'server/discover') {
    return true;
  }
  const headerVersion = headers['mcp-protocol-version'];
  if (typeof headerVersion === 'string' && headerVersion.trim() === '2026-07-28') {
    return true;
  }
  const meta = rpc.params?._meta;
  if (meta && typeof meta === 'object') {
    const metaVersion = (meta as Record<string, unknown>)[
      'io.modelcontextprotocol/protocolVersion'
    ];
    if (metaVersion === '2026-07-28') {
      return true;
    }
  }
  return false;
}

interface RpcDispatchResult {
  response?: Record<string, unknown>;
  isInitialize?: boolean;
  protocolVersion?: string;
}

async function handleRpcMessage(
  ctx: AppContext,
  rpc: McpRpcRequest,
  origin: string,
  is2026: boolean,
): Promise<RpcDispatchResult> {
  const isNotification = rpc.method.startsWith('notifications/') || rpc.id === undefined;
  if (isNotification) {
    return {};
  }

  if (rpc.method === 'server/discover') {
    return {
      protocolVersion: '2026-07-28',
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          resultType: 'complete',
          supportedVersions: [...MCP_SUPPORTED_VERSIONS],
          capabilities: { tools: { listChanged: false } },
          _meta: {
            'io.modelcontextprotocol/serverInfo': {
              name: OMNIPDF_APP_NAME,
              title: OMNIPDF_APP_NAME,
              version: OMNIPDF_VERSION,
            },
          },
          instructions: MCP_SERVER_INSTRUCTIONS,
          ttlMs: 3_600_000,
          cacheScope: 'public',
        },
      },
    };
  }

  if (rpc.method === 'initialize') {
    const requestedVersion =
      typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '2025-03-26';
    return {
      isInitialize: true,
      protocolVersion: requestedVersion,
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: OMNIPDF_APP_NAME, version: OMNIPDF_VERSION },
          instructions: MCP_SERVER_INSTRUCTIONS,
        },
      },
    };
  }

  if (rpc.method === 'ping') {
    return { response: { jsonrpc: '2.0', id: rpc.id, result: {} } };
  }

  const listMetaFields = is2026
    ? { resultType: 'complete', ttlMs: 300_000, cacheScope: 'public' }
    : {};

  if (rpc.method === 'tools/list') {
    return {
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: { ...listMetaFields, tools: MCP_TOOLS },
      },
    };
  }

  if (rpc.method === 'resources/list') {
    return {
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: { ...listMetaFields, resources: [] },
      },
    };
  }

  if (rpc.method === 'resources/templates/list') {
    return {
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: { ...listMetaFields, resourceTemplates: [] },
      },
    };
  }

  if (rpc.method === 'prompts/list') {
    return {
      response: {
        jsonrpc: '2.0',
        id: rpc.id,
        result: { ...listMetaFields, prompts: [] },
      },
    };
  }

  if (rpc.method === 'tools/call') {
    const toolName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';
    const toolArgs =
      rpc.params?.arguments && typeof rpc.params.arguments === 'object'
        ? (rpc.params.arguments as Record<string, unknown>)
        : {};

    try {
      const result = await executeMcpTool(ctx, toolName, toolArgs, origin);
      return {
        response: {
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            ...(is2026 ? { resultType: 'complete' } : {}),
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        },
      };
    } catch (err) {
      return {
        response: {
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            ...(is2026 ? { resultType: 'complete' } : {}),
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : 'Tool execution error',
              },
            ],
          },
        },
      };
    }
  }

  return {
    response: {
      jsonrpc: '2.0',
      id: rpc.id,
      error: { code: -32601, message: `Method not found: ${rpc.method}` },
    },
  };
}

export function createMcpRouter(ctx: AppContext): Router {
  const router = Router();

  router.use('/mcp', (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });

  router.get('/mcp', (req, res) => {
    const accept = (req.headers.accept ?? '').toLowerCase();
    if (accept.includes('text/event-stream')) {
      if (isMcpLoggingEnabled()) {
        console.info(
          `[OmniPDF MCP] GET /mcp -> 405 accept="${accept.slice(0, 80)}" ua="${String(req.headers['user-agent'] ?? '').slice(0, 80)}"`,
        );
      }
      res.setHeader('Allow', 'POST, OPTIONS, DELETE');
      res.status(405).json({ error: 'SSE stream not supported on GET /mcp; use POST /mcp' });
      return;
    }

    if (isMcpLoggingEnabled()) {
      console.info(
        `[OmniPDF MCP] GET /mcp -> 200 accept="${accept.slice(0, 80)}" ua="${String(req.headers['user-agent'] ?? '').slice(0, 80)}"`,
      );
    }
    res.json({
      name: OMNIPDF_APP_NAME,
      version: OMNIPDF_VERSION,
      transport: 'streamable-http',
      protocol: 'mcp-jsonrpc-2.0',
      supportedVersions: [...MCP_SUPPORTED_VERSIONS],
      tools: MCP_TOOLS.map((t) => t.name),
    });
  });

  router.delete('/mcp', requireChatGptAuth, (req, res) => {
    if (isMcpLoggingEnabled()) {
      console.info(
        `[OmniPDF MCP] DELETE /mcp -> 204 ua="${String(req.headers['user-agent'] ?? '').slice(0, 80)}"`,
      );
    }
    res.status(204).end();
  });

  router.post('/mcp', requireChatGptAuth, async (req, res) => {
    const isBatch = Array.isArray(req.body);
    if (isBatch && (req.body as unknown[]).length === 0) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 batch request' },
      });
      return;
    }

    const items: unknown[] = isBatch ? (req.body as unknown[]) : [req.body];
    if (!isBatch) {
      const singleParsed = McpRpcRequestSchema.safeParse(items[0]);
      if (!singleParsed.success) {
        if (isMcpLoggingEnabled()) {
          console.info(
            `[OmniPDF MCP] POST /mcp -> 400 invalid JSON-RPC accept="${String(req.headers.accept ?? '').slice(0, 80)}"`,
          );
        }
        res.status(400).json({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
        });
        return;
      }
    }

    const origin = resolvePublicOrigin(req);
    const incomingSessionIdHeader = req.headers['mcp-session-id'];
    const incomingSessionId =
      typeof incomingSessionIdHeader === 'string' && incomingSessionIdHeader.trim().length > 0
        ? incomingSessionIdHeader.trim().slice(0, 128)
        : undefined;
    const rawHeaderVersion = req.headers['mcp-protocol-version'];
    const validHeaderVersion =
      typeof rawHeaderVersion === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawHeaderVersion.trim())
        ? rawHeaderVersion.trim()
        : undefined;

    const responses: Array<Record<string, unknown>> = [];
    const calledMethods: string[] = [];
    let hasInitialize = false;
    let negotiatedVersion: string | undefined;

    for (const rawItem of items) {
      const parsed = McpRpcRequestSchema.safeParse(rawItem);
      if (!parsed.success) {
        responses.push({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
        });
        continue;
      }

      calledMethods.push(parsed.data.method);
      const is2026 = isStateless2026Protocol(req.headers, parsed.data);
      const dispatched = await handleRpcMessage(ctx, parsed.data, origin, is2026);
      if (dispatched.isInitialize) {
        hasInitialize = true;
      }
      if (dispatched.protocolVersion) {
        negotiatedVersion = dispatched.protocolVersion;
      }
      if (dispatched.response) {
        responses.push(dispatched.response);
      }
    }

    const responseVersion = negotiatedVersion ?? validHeaderVersion;
    if (hasInitialize) {
      res.setHeader('Mcp-Session-Id', incomingSessionId ?? randomUUID());
    } else if (incomingSessionId) {
      res.setHeader('Mcp-Session-Id', incomingSessionId);
    }
    if (responseVersion) {
      res.setHeader('MCP-Protocol-Version', responseVersion);
    }

    const accept = (req.headers.accept ?? '').toLowerCase();
    const statusOut = responses.length === 0 ? 202 : 200;
    if (isMcpLoggingEnabled()) {
      console.info(
        `[OmniPDF MCP] POST /mcp -> ${statusOut} methods=[${calledMethods.join(',')}] proto="${responseVersion ?? ''}" accept="${accept.slice(0, 80)}" ua="${String(req.headers['user-agent'] ?? '').slice(0, 80)}"`,
      );
    }

    if (responses.length === 0) {
      res.status(202).end();
      return;
    }

    const payload = isBatch ? responses : responses[0];
    const prefersSseOnly =
      accept.includes('text/event-stream') &&
      !accept.includes('application/json') &&
      !accept.includes('*/*');

    if (prefersSseOnly) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store');
      res.status(200).send(`event: message\ndata: ${JSON.stringify(payload)}\n\n`);
      return;
    }

    res.json(payload);
  });

  return router;
}
