import { randomUUID } from 'node:crypto';
import type { SQLInputValue } from 'node:sqlite';
import { Router } from 'express';
import { CreateNoteSchema, UpdateNoteSchema } from '@omnipdf/shared';
import { asyncHandler, notFound, parseSchema } from '../errors.js';
import { mapNote, type DbRow } from '../mappers.js';
import { requireDocumentById, type AppContext } from '../services/documents.js';
import { getParam, getQueryString } from './helpers.js';

export function createNotesRouter(ctx: AppContext): Router {
  const router = Router();

  router.get(
    '/notes',
    asyncHandler((req, res) => {
      const documentId = getQueryString(req.query.documentId)?.trim();
      const rows =
        documentId && documentId.length > 0
          ? (ctx.db
              .prepare('SELECT * FROM notes WHERE document_id = ? ORDER BY updated_at DESC')
              .all(documentId) as DbRow[])
          : (ctx.db.prepare('SELECT * FROM notes ORDER BY updated_at DESC').all() as DbRow[]);

      res.json({ notes: rows.map(mapNote) });
    }),
  );

  router.post(
    '/notes',
    asyncHandler((req, res) => {
      const input = parseSchema(CreateNoteSchema, req.body);
      if (input.documentId !== undefined) {
        requireDocumentById(ctx.db, input.documentId);
      }

      const id = randomUUID();
      const now = new Date().toISOString();
      ctx.db
        .prepare(
          'INSERT INTO notes (id, document_id, title, markdown, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(id, input.documentId ?? null, input.title, input.markdown, now, now);

      const row = ctx.db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as DbRow;
      res.status(201).json({ note: mapNote(row) });
    }),
  );

  router.patch(
    '/notes/:noteId',
    asyncHandler((req, res) => {
      const noteId = getParam(req, 'noteId');
      const existing = ctx.db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as
        DbRow | undefined;
      if (!existing) {
        throw notFound(`Note not found: ${noteId}`);
      }

      const input = parseSchema(UpdateNoteSchema, req.body);
      if (input.documentId !== undefined && input.documentId !== null) {
        requireDocumentById(ctx.db, input.documentId);
      }

      const now = new Date().toISOString();
      const setClauses: string[] = ['updated_at = ?'];
      const params: SQLInputValue[] = [now];

      if (input.documentId !== undefined) {
        setClauses.push('document_id = ?');
        params.push(input.documentId);
      }
      if (input.title !== undefined) {
        setClauses.push('title = ?');
        params.push(input.title);
      }
      if (input.markdown !== undefined) {
        setClauses.push('markdown = ?');
        params.push(input.markdown);
      }

      params.push(noteId);
      ctx.db.prepare(`UPDATE notes SET ${setClauses.join(', ')} WHERE id = ?`).run(...params);

      const updated = ctx.db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as DbRow;
      res.json({ note: mapNote(updated) });
    }),
  );

  router.delete(
    '/notes/:noteId',
    asyncHandler((req, res) => {
      const noteId = getParam(req, 'noteId');
      const existing = ctx.db.prepare('SELECT id FROM notes WHERE id = ?').get(noteId);
      if (!existing) {
        throw notFound(`Note not found: ${noteId}`);
      }
      ctx.db.prepare('DELETE FROM notes WHERE id = ?').run(noteId);
      res.json({ deleted: true });
    }),
  );

  router.get(
    '/documents/:id/backlinks',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      requireDocumentById(ctx.db, id);

      const candidateRows = ctx.db
        .prepare('SELECT * FROM notes WHERE instr(markdown, ?) > 0 ORDER BY updated_at DESC')
        .all(`[[pdf:${id}`) as DbRow[];

      const notes = candidateRows
        .map(mapNote)
        .filter((note) => note.links.some((link) => link.documentId === id));

      res.json({ notes });
    }),
  );

  return router;
}
