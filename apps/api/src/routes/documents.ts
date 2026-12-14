import type { SQLInputValue } from 'node:sqlite';
import { Router } from 'express';
import multer from 'multer';
import { extractPdfText } from '@omnipdf/pdf-engine';
import { MAX_PDF_BYTES, sanitizeFtsQuery, UpdateDocumentSchema } from '@omnipdf/shared';
import { upsertDocumentFts, withTransaction } from '../db.js';
import { asyncHandler, badRequest, notFound, parseSchema, toBadRequest } from '../errors.js';
import {
  buildContentDisposition,
  mapDocument,
  mapDocumentVersion,
  mapSearchResult,
  type DbRow,
} from '../mappers.js';
import {
  commitDocumentMutation,
  createDocumentFromPdf,
  deleteDocumentWithRefCount,
  ensureCollectionExists,
  ensureWorkspaceExists,
  getDocumentVersions,
  getTagsForDocuments,
  readDocumentBytes,
  requireDocumentById,
  type AppContext,
} from '../services/documents.js';
import { getParam, getQueryString, isDownloadFlag, parseOptionalBooleanQuery } from './helpers.js';

export function createDocumentsRouter(ctx: AppContext): Router {
  const router = Router();
  const uploadPdf = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES, files: 1 },
  });

  // Full-text search endpoint
  router.get(
    '/search',
    asyncHandler((req, res) => {
      const rawQuery = getQueryString(req.query.q) ?? '';
      const workspaceId = getQueryString(req.query.workspaceId)?.trim();
      const ftsQuery = sanitizeFtsQuery(rawQuery);

      if (ftsQuery.length === 0) {
        res.json({ results: [], query: rawQuery });
        return;
      }

      const conditions = ['documents_fts MATCH ?'];
      const params: SQLInputValue[] = [ftsQuery];

      if (workspaceId && workspaceId.length > 0) {
        conditions.push('d.workspace_id = ?');
        params.push(workspaceId);
      }

      const sql = `
        SELECT
          d.id AS document_id,
          d.title AS title,
          snippet(documents_fts, -1, '[', ']', '...', 24) AS snippet,
          bm25(documents_fts) AS rank,
          d.page_count AS page_count,
          d.updated_at AS updated_at
        FROM documents_fts
        INNER JOIN documents d ON d.id = documents_fts.document_id
        WHERE ${conditions.join(' AND ')}
        ORDER BY rank ASC, d.updated_at DESC
        LIMIT 100
      `;

      const rows = ctx.db.prepare(sql).all(...params) as DbRow[];
      res.json({
        results: rows.map(mapSearchResult),
        query: rawQuery,
      });
    }),
  );

  // List & filter documents
  router.get(
    '/documents',
    asyncHandler((req, res) => {
      const workspaceId = getQueryString(req.query.workspaceId)?.trim();
      const collectionId = getQueryString(req.query.collectionId)?.trim();
      const tagId = getQueryString(req.query.tagId)?.trim();
      const favorite = parseOptionalBooleanQuery(req.query.favorite, 'favorite');
      const archived = parseOptionalBooleanQuery(req.query.archived, 'archived');
      const rawQ = getQueryString(req.query.q);

      const hasQueryText = rawQ !== undefined && rawQ.trim().length > 0;
      const ftsQuery = hasQueryText ? sanitizeFtsQuery(rawQ) : '';

      if (hasQueryText && ftsQuery.length === 0) {
        res.json({ documents: [], total: 0 });
        return;
      }

      const joins: string[] = [];
      const where: string[] = [];
      const params: SQLInputValue[] = [];

      if (ftsQuery.length > 0) {
        joins.push('INNER JOIN documents_fts ON documents_fts.document_id = d.id');
        where.push('documents_fts MATCH ?');
        params.push(ftsQuery);
      }

      if (workspaceId && workspaceId.length > 0) {
        where.push('d.workspace_id = ?');
        params.push(workspaceId);
      }

      if (collectionId && collectionId.length > 0) {
        where.push('d.collection_id = ?');
        params.push(collectionId);
      }

      if (tagId && tagId.length > 0) {
        where.push(
          'EXISTS (SELECT 1 FROM document_tags dt WHERE dt.document_id = d.id AND dt.tag_id = ?)',
        );
        params.push(tagId);
      }

      if (favorite !== undefined) {
        where.push('d.favorite = ?');
        params.push(favorite ? 1 : 0);
      }

      if (archived !== undefined) {
        where.push('d.archived = ?');
        params.push(archived ? 1 : 0);
      }

      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const orderBySql =
        ftsQuery.length > 0
          ? 'ORDER BY bm25(documents_fts) ASC, d.updated_at DESC'
          : 'ORDER BY d.updated_at DESC';

      const rows = ctx.db
        .prepare(`SELECT d.* FROM documents d ${joins.join(' ')} ${whereSql} ${orderBySql}`)
        .all(...params) as DbRow[];

      const docIds = rows
        .map((r) => (typeof r.id === 'string' ? r.id : ''))
        .filter((id) => id.length > 0);
      const tagsByDoc = getTagsForDocuments(ctx.db, docIds);
      const documents = rows.map((row) => {
        const id = typeof row.id === 'string' ? row.id : '';
        return mapDocument(row, tagsByDoc.get(id) ?? []);
      });

      res.json({ documents, total: documents.length });
    }),
  );

  // Upload PDF document
  router.post(
    '/documents',
    uploadPdf.single('file'),
    asyncHandler(async (req, res) => {
      if (!req.file) {
        throw badRequest('PDF file is required in multipart field "file"');
      }

      const bytes = new Uint8Array(
        req.file.buffer.buffer,
        req.file.buffer.byteOffset,
        req.file.buffer.byteLength,
      );

      const body = (req.body ?? {}) as Record<string, unknown>;
      const title = typeof body.title === 'string' ? body.title : undefined;
      const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : undefined;
      const collectionId = typeof body.collectionId === 'string' ? body.collectionId : undefined;

      const document = await createDocumentFromPdf(ctx, {
        bytes,
        originalFilename: req.file.originalname || 'document.pdf',
        ...(title !== undefined ? { title } : {}),
        ...(workspaceId !== undefined ? { workspaceId } : {}),
        ...(collectionId !== undefined ? { collectionId } : {}),
        operation: 'upload',
        note: 'Initial upload',
      });

      res.status(201).json({ document });
    }),
  );

  // Get single document details
  router.get(
    '/documents/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const document = requireDocumentById(ctx.db, id);
      const versions = getDocumentVersions(ctx.db, id);

      const annCountRow = ctx.db
        .prepare('SELECT COUNT(*) AS count FROM annotations WHERE document_id = ?')
        .get(id) as DbRow | undefined;
      const notesCountRow = ctx.db
        .prepare('SELECT COUNT(*) AS count FROM notes WHERE document_id = ?')
        .get(id) as DbRow | undefined;

      res.json({
        document,
        versions,
        annotationsCount: Number(annCountRow?.count ?? 0),
        notesCount: Number(notesCountRow?.count ?? 0),
      });
    }),
  );

  // Update document metadata
  router.patch(
    '/documents/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const existing = requireDocumentById(ctx.db, id);
      const input = parseSchema(UpdateDocumentSchema, req.body);

      const targetWorkspaceId = input.workspaceId ?? existing.workspaceId;
      if (input.workspaceId !== undefined) {
        ensureWorkspaceExists(ctx.db, input.workspaceId);
      }
      if (input.collectionId !== undefined && input.collectionId !== null) {
        ensureCollectionExists(ctx.db, input.collectionId, targetWorkspaceId);
      }

      if (input.tagIds !== undefined) {
        const uniqueTagIds = [...new Set(input.tagIds)];
        if (uniqueTagIds.length > 0) {
          const placeholders = uniqueTagIds.map(() => '?').join(', ');
          const found = ctx.db
            .prepare(`SELECT id FROM tags WHERE id IN (${placeholders})`)
            .all(...uniqueTagIds) as DbRow[];
          if (found.length !== uniqueTagIds.length) {
            throw notFound('One or more tagIds do not exist');
          }
        }
      }

      const now = new Date().toISOString();
      const setClauses: string[] = ['updated_at = ?'];
      const params: SQLInputValue[] = [now];

      if (input.title !== undefined) {
        setClauses.push('title = ?');
        params.push(input.title);
      }
      if (input.workspaceId !== undefined) {
        setClauses.push('workspace_id = ?');
        params.push(input.workspaceId);
        // Clear collection if moving to a different workspace and collectionId wasn't explicitly set.
        if (
          input.workspaceId !== existing.workspaceId &&
          input.collectionId === undefined &&
          existing.collectionId !== undefined
        ) {
          setClauses.push('collection_id = NULL');
        }
      }
      if (input.collectionId !== undefined) {
        setClauses.push('collection_id = ?');
        params.push(input.collectionId);
      }
      if (input.currentPage !== undefined) {
        setClauses.push('current_page = ?');
        params.push(input.currentPage);
      }
      if (input.zoom !== undefined) {
        setClauses.push('zoom = ?');
        params.push(input.zoom);
      }
      if (input.readerTheme !== undefined) {
        setClauses.push('reader_theme = ?');
        params.push(input.readerTheme);
      }
      if (input.protectImages !== undefined) {
        setClauses.push('protect_images = ?');
        params.push(input.protectImages ? 1 : 0);
      }
      if (input.favorite !== undefined) {
        setClauses.push('favorite = ?');
        params.push(input.favorite ? 1 : 0);
      }
      if (input.archived !== undefined) {
        setClauses.push('archived = ?');
        params.push(input.archived ? 1 : 0);
      }

      withTransaction(ctx.db, () => {
        params.push(id);
        ctx.db.prepare(`UPDATE documents SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);

        if (input.tagIds !== undefined) {
          ctx.db.prepare('DELETE FROM document_tags WHERE document_id = ?').run(id);
          const uniqueTagIds = [...new Set(input.tagIds)];
          const insertTag = ctx.db.prepare(
            'INSERT INTO document_tags (document_id, tag_id) VALUES (?, ?)',
          );
          for (const tagId of uniqueTagIds) {
            insertTag.run(id, tagId);
          }
        }

        if (input.title !== undefined && input.title !== existing.title) {
          upsertDocumentFts(ctx.db, id, input.title, existing.extractedText ?? '');
        }
      });

      const document = requireDocumentById(ctx.db, id);
      res.json({ document });
    }),
  );

  // Delete document with blob reference counting
  router.delete(
    '/documents/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      deleteDocumentWithRefCount(ctx, id);
      res.json({ deleted: true });
    }),
  );

  // Stream / download PDF file
  router.get(
    '/documents/:id/file',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const bytes = readDocumentBytes(ctx, doc.sha256);
      const download = isDownloadFlag(req.query.download);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', String(bytes.byteLength));
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(doc.originalFilename || doc.title, download),
      );
      res.send(Buffer.from(bytes));
    }),
  );

  // Extract per-page and full text
  router.get(
    '/documents/:id/text',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const bytes = readDocumentBytes(ctx, doc.sha256);

      let extracted;
      try {
        extracted = await extractPdfText(bytes);
      } catch (error) {
        throw toBadRequest(error, 'Failed to extract text from PDF');
      }

      if (
        extracted.fullText.trim().length === 0 &&
        doc.ocrApplied &&
        doc.extractedText &&
        doc.extractedText.trim().length > 0
      ) {
        const fallbackPages =
          extracted.pages.length > 0
            ? extracted.pages.map((p, idx) =>
                idx === 0 ? { pageNumber: p.pageNumber, text: doc.extractedText ?? '' } : p,
              )
            : [{ pageNumber: 1, text: doc.extractedText }];
        res.json({ pages: fallbackPages, fullText: doc.extractedText });
        return;
      }

      res.json({
        pages: extracted.pages,
        fullText: extracted.fullText,
      });
    }),
  );

  // List document versions
  router.get(
    '/documents/:id/versions',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      requireDocumentById(ctx.db, id);
      const versions = getDocumentVersions(ctx.db, id);
      res.json({ versions });
    }),
  );

  // Restore a document version
  router.post(
    '/documents/:id/versions/:versionId/restore',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const versionId = getParam(req, 'versionId');
      requireDocumentById(ctx.db, id);

      const row = ctx.db
        .prepare('SELECT * FROM document_versions WHERE id = ? AND document_id = ?')
        .get(versionId, id) as DbRow | undefined;
      if (!row) {
        throw notFound(`Document version not found: ${versionId}`);
      }

      const targetVersion = mapDocumentVersion(row);
      const bytes = readDocumentBytes(ctx, targetVersion.sha256);

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: id,
        bytes,
        operation: 'restore',
        note: `Restored from version ${targetVersion.versionNumber}`,
      });

      res.json({ document, version });
    }),
  );

  return router;
}
