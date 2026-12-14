import type { SQLInputValue } from 'node:sqlite';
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

export function createMcpRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/mcp', (_req, res) => {
    res.json({
      name: OMNIPDF_APP_NAME,
      version: OMNIPDF_VERSION,
      transport: 'streamable-http',
      protocol: 'mcp-jsonrpc-2.0',
      tools: MCP_TOOLS.map((t) => t.name),
    });
  });

  router.post('/mcp', requireChatGptAuth, async (req, res) => {
    const parsed = McpRpcRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
      });
      return;
    }

    const rpc = parsed.data;
    const isNotification = rpc.id === undefined;

    if (rpc.method === 'notifications/initialized' || isNotification) {
      res.status(202).end();
      return;
    }

    if (rpc.method === 'initialize') {
      const requestedVersion =
        typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '2025-03-26';
      res.json({
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: OMNIPDF_APP_NAME, version: OMNIPDF_VERSION },
        },
      });
      return;
    }

    if (rpc.method === 'ping') {
      res.json({ jsonrpc: '2.0', id: rpc.id, result: {} });
      return;
    }

    if (rpc.method === 'tools/list') {
      res.json({
        jsonrpc: '2.0',
        id: rpc.id,
        result: { tools: MCP_TOOLS },
      });
      return;
    }

    if (rpc.method === 'tools/call') {
      const toolName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';
      const toolArgs =
        rpc.params?.arguments && typeof rpc.params.arguments === 'object'
          ? (rpc.params.arguments as Record<string, unknown>)
          : {};
      const origin = resolvePublicOrigin(req);

      try {
        const result = await executeMcpTool(ctx, toolName, toolArgs, origin);
        res.json({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        });
      } catch (err) {
        res.json({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : 'Tool execution error',
              },
            ],
          },
        });
      }
      return;
    }

    res.json({
      jsonrpc: '2.0',
      id: rpc.id,
      error: { code: -32601, message: `Method not found: ${rpc.method}` },
    });
  });

  return router;
}
