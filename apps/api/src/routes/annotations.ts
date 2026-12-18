import { randomUUID } from 'node:crypto';
import type { SQLInputValue } from 'node:sqlite';
import { Router } from 'express';
import { burnAnnotations } from '@omnipdf/pdf-engine';
import { CreateAnnotationSchema, UpdateAnnotationSchema, type Annotation } from '@omnipdf/shared';
import { asyncHandler, badRequest, notFound, parseSchema, toBadRequest } from '../errors.js';
import { mapAnnotation, type DbRow } from '../mappers.js';
import {
  commitDocumentMutation,
  readDocumentBytes,
  requireDocumentById,
  type AppContext,
} from '../services/documents.js';
import { getParam, getQueryString } from './helpers.js';

function formatAnnotationsMarkdown(
  documentId: string,
  title: string,
  annotations: Annotation[],
): string {
  const lines: string[] = [
    `# Annotations — ${title}`,
    '',
    `- **Document ID:** \`${documentId}\``,
    `- **Total Annotations:** ${annotations.length}`,
    '',
  ];

  let currentPage: number | undefined;
  for (const ann of annotations) {
    if (ann.pageNumber !== currentPage) {
      currentPage = ann.pageNumber;
      lines.push(`## Page ${currentPage}`, '');
    }
    const textPart =
      ann.content && ann.content.trim().length > 0 ? ann.content.trim() : '(no text)';
    const authorPart = ann.author ? ` — _${ann.author}_` : '';
    lines.push(`- **[${ann.type}]** (\`${ann.color}\`) ${textPart}${authorPart}`);
  }

  lines.push('');
  return lines.join('\n');
}

export function createAnnotationsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/documents/:id/annotations',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      requireDocumentById(ctx.db, id);
      const rows = ctx.db
        .prepare(
          'SELECT * FROM annotations WHERE document_id = ? ORDER BY page_number ASC, created_at ASC',
        )
        .all(id) as DbRow[];
      res.json({ annotations: rows.map(mapAnnotation) });
    }),
  );

  router.post(
    '/documents/:id/annotations',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(CreateAnnotationSchema, req.body);

      if (input.documentId !== undefined && input.documentId !== doc.id) {
        throw badRequest('Annotation documentId does not match route document id');
      }

      if (input.pageNumber > doc.pageCount) {
        throw badRequest(
          `Annotation pageNumber (${input.pageNumber}) exceeds document pageCount (${doc.pageCount})`,
        );
      }

      const annId = randomUUID();
      const now = new Date().toISOString();

      ctx.db
        .prepare(
          `
          INSERT INTO annotations (
            id, document_id, page_number, type, color, rect_json, points_json, content, author, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        )
        .run(
          annId,
          doc.id,
          input.pageNumber,
          input.type,
          input.color,
          input.rect !== undefined ? JSON.stringify(input.rect) : null,
          input.points !== undefined ? JSON.stringify(input.points) : null,
          input.content ?? null,
          input.author ?? null,
          now,
          now,
        );

      const row = ctx.db.prepare('SELECT * FROM annotations WHERE id = ?').get(annId) as DbRow;
      res.status(201).json({ annotation: mapAnnotation(row) });
    }),
  );

  router.patch(
    '/annotations/:annotationId',
    asyncHandler((req, res) => {
      const annotationId = getParam(req, 'annotationId');
      const existing = ctx.db
        .prepare('SELECT * FROM annotations WHERE id = ?')
        .get(annotationId) as DbRow | undefined;
      if (!existing) {
        throw notFound(`Annotation not found: ${annotationId}`);
      }

      const input = parseSchema(UpdateAnnotationSchema, req.body);
      const now = new Date().toISOString();
      const setClauses: string[] = ['updated_at = ?'];
      const params: SQLInputValue[] = [now];

      if (input.color !== undefined) {
        setClauses.push('color = ?');
        params.push(input.color);
      }
      if (input.rect !== undefined) {
        setClauses.push('rect_json = ?');
        params.push(JSON.stringify(input.rect));
      }
      if (input.points !== undefined) {
        setClauses.push('points_json = ?');
        params.push(JSON.stringify(input.points));
      }
      if (input.content !== undefined) {
        setClauses.push('content = ?');
        params.push(input.content);
      }
      if (input.author !== undefined) {
        setClauses.push('author = ?');
        params.push(input.author);
      }

      params.push(annotationId);
      ctx.db.prepare(`UPDATE annotations SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);

      const updated = ctx.db
        .prepare('SELECT * FROM annotations WHERE id = ?')
        .get(annotationId) as DbRow;
      res.json({ annotation: mapAnnotation(updated) });
    }),
  );

  router.delete(
    '/annotations/:annotationId',
    asyncHandler((req, res) => {
      const annotationId = getParam(req, 'annotationId');
      const existing = ctx.db.prepare('SELECT id FROM annotations WHERE id = ?').get(annotationId);
      if (!existing) {
        throw notFound(`Annotation not found: ${annotationId}`);
      }
      ctx.db.prepare('DELETE FROM annotations WHERE id = ?').run(annotationId);
      res.json({ deleted: true });
    }),
  );

  router.get(
    '/documents/:id/annotations/export',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const format = (getQueryString(req.query.format) ?? 'json').trim().toLowerCase();

      if (format !== 'json' && format !== 'markdown') {
        throw badRequest('Unsupported export format; expected "json" or "markdown"');
      }

      const rows = ctx.db
        .prepare(
          'SELECT * FROM annotations WHERE document_id = ? ORDER BY page_number ASC, created_at ASC',
        )
        .all(doc.id) as DbRow[];
      const annotations = rows.map(mapAnnotation);

      if (format === 'markdown') {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.send(formatAnnotationsMarkdown(doc.id, doc.title, annotations));
        return;
      }

      res.json({
        documentId: doc.id,
        title: doc.title,
        exportedAt: new Date().toISOString(),
        annotations,
      });
    }),
  );

  router.post(
    '/documents/:id/annotations/burn',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const rows = ctx.db
        .prepare(
          'SELECT * FROM annotations WHERE document_id = ? ORDER BY page_number ASC, created_at ASC',
        )
        .all(doc.id) as DbRow[];
      const annotations = rows.map(mapAnnotation);
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let burnedBytes: Uint8Array;
      try {
        burnedBytes = await burnAnnotations(currentBytes, annotations);
      } catch (error) {
        throw toBadRequest(error, 'Failed to burn annotations into PDF');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: burnedBytes,
        operation: 'burn-annotations',
        note: `Burned ${annotations.length} annotation(s)`,
        revokeRestrictedShares: annotations.length > 0,
      });

      res.json({ document, version });
    }),
  );

  return router;
}
