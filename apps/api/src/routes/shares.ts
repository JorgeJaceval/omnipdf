import { Router } from 'express';
import { CreateShareLinkSchema, type ShareLink } from '@omnipdf/shared';
import { ApiError, asyncHandler, forbidden, gone, notFound, parseSchema } from '../errors.js';
import { buildContentDisposition, mapAnnotation, mapShareLink, type DbRow } from '../mappers.js';
import {
  createShareLinkRecord,
  readDocumentBytes,
  requireDocumentById,
  type AppContext,
} from '../services/documents.js';
import { extractDocumentTextWithStats, getParam, isDownloadFlag } from './helpers.js';

function resolveActiveShareByToken(ctx: AppContext, token: string): ShareLink {
  const row = ctx.db.prepare('SELECT * FROM share_links WHERE token = ?').get(token) as
    DbRow | undefined;
  if (!row) {
    throw notFound('Share link not found');
  }

  const share = mapShareLink(row);
  if (share.revokedAt !== undefined) {
    throw gone('Share link has been revoked');
  }

  if (share.expiresAt !== undefined) {
    const expiresMs = Date.parse(share.expiresAt);
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      throw gone('Share link has expired');
    }
  }

  return share;
}

export function createSharesRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/documents/:id/shares',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      requireDocumentById(ctx.db, id);
      const rows = ctx.db
        .prepare('SELECT * FROM share_links WHERE document_id = ? ORDER BY created_at DESC')
        .all(id) as DbRow[];
      res.json({ shares: rows.map(mapShareLink) });
    }),
  );

  router.post(
    '/documents/:id/shares',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const input = parseSchema(CreateShareLinkSchema, req.body ?? {});
      const share = createShareLinkRecord(ctx.db, {
        documentId: id,
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
        allowAnnotations: input.allowAnnotations,
        allowDownload: input.allowDownload,
      });
      res.status(201).json({ share });
    }),
  );

  router.delete(
    '/shares/:shareId',
    asyncHandler((req, res) => {
      const shareId = getParam(req, 'shareId');
      const existing = ctx.db.prepare('SELECT * FROM share_links WHERE id = ?').get(shareId) as
        DbRow | undefined;
      if (!existing) {
        throw notFound(`Share link not found: ${shareId}`);
      }

      const now = new Date().toISOString();
      ctx.db
        .prepare('UPDATE share_links SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?')
        .run(now, shareId);

      res.json({ revoked: true });
    }),
  );

  router.get(
    '/public/shares/:token',
    asyncHandler((req, res) => {
      const token = getParam(req, 'token');
      const share = resolveActiveShareByToken(ctx, token);
      const document = requireDocumentById(ctx.db, share.documentId);

      const annotations = share.allowAnnotations
        ? (
            ctx.db
              .prepare(
                'SELECT * FROM annotations WHERE document_id = ? ORDER BY page_number ASC, created_at ASC',
              )
              .all(document.id) as DbRow[]
          ).map((row, index) => {
            const annotation = mapAnnotation(row);
            return {
              id: `annotation-${index + 1}`,
              pageNumber: annotation.pageNumber,
              type: annotation.type,
              color: annotation.color,
              ...(annotation.rect !== undefined ? { rect: annotation.rect } : {}),
              ...(annotation.points !== undefined ? { points: annotation.points } : {}),
              ...(annotation.content !== undefined ? { content: annotation.content } : {}),
            };
          })
        : [];

      res.json({
        share: {
          ...(share.title !== undefined ? { title: share.title } : {}),
          allowAnnotations: share.allowAnnotations,
          allowDownload: share.allowDownload,
        },
        document: { title: document.title, pageCount: document.pageCount },
        annotations,
      });
    }),
  );

  router.get(
    '/public/shares/:token/file',
    asyncHandler((req, res) => {
      const token = getParam(req, 'token');
      const share = resolveActiveShareByToken(ctx, token);
      const download = isDownloadFlag(req.query.download);

      if (download && !share.allowDownload) {
        throw forbidden('Download is disabled for this share link');
      }

      const document = requireDocumentById(ctx.db, share.documentId);
      const bytes = readDocumentBytes(ctx, document.sha256);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(bytes.byteLength));
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(document.title || 'document.pdf', download),
      );
      res.send(Buffer.from(bytes));
    }),
  );

  router.get(
    '/public/shares/:token/text',
    asyncHandler(async (req, res) => {
      const token = getParam(req, 'token');
      const share = resolveActiveShareByToken(ctx, token);
      const document = requireDocumentById(ctx.db, share.documentId);
      const bytes = readDocumentBytes(ctx, document.sha256);
      const payload = await extractDocumentTextWithStats(document, bytes);
      const currentShare = resolveActiveShareByToken(ctx, token);
      const currentDocument = requireDocumentById(ctx.db, currentShare.documentId);
      if (
        currentShare.documentId !== share.documentId ||
        currentDocument.sha256 !== document.sha256
      ) {
        throw new ApiError(409, 'The shared document changed while text was being prepared');
      }
      res.json(payload);
    }),
  );

  return router;
}
