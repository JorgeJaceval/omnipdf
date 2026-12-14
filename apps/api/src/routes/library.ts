import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { CreateCollectionSchema, CreateTagSchema, CreateWorkspaceSchema } from '@omnipdf/shared';
import { asyncHandler, notFound, parseSchema } from '../errors.js';
import { mapCollection, mapTag, mapWorkspace, type DbRow } from '../mappers.js';
import {
  deleteWorkspaceWithCleanup,
  ensureCollectionExists,
  ensureWorkspaceExists,
  type AppContext,
} from '../services/documents.js';
import { getParam, getQueryString } from './helpers.js';

export function createLibraryRouter(ctx: AppContext): Router {
  const router = Router();

  // Workspaces
  router.get(
    '/workspaces',
    asyncHandler((_req, res) => {
      const rows = ctx.db
        .prepare('SELECT * FROM workspaces ORDER BY created_at ASC')
        .all() as DbRow[];
      res.json({ workspaces: rows.map(mapWorkspace) });
    }),
  );

  router.post(
    '/workspaces',
    asyncHandler((req, res) => {
      const input = parseSchema(CreateWorkspaceSchema, req.body);
      const id = randomUUID();
      const now = new Date().toISOString();
      ctx.db
        .prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)')
        .run(id, input.name, now);
      const row = ctx.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as DbRow;
      res.status(201).json({ workspace: mapWorkspace(row) });
    }),
  );

  router.delete(
    '/workspaces/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      deleteWorkspaceWithCleanup(ctx, id);
      res.json({ deleted: true });
    }),
  );

  // Collections
  router.get(
    '/collections',
    asyncHandler((req, res) => {
      const workspaceId = getQueryString(req.query.workspaceId)?.trim();
      const rows =
        workspaceId && workspaceId.length > 0
          ? (ctx.db
              .prepare('SELECT * FROM collections WHERE workspace_id = ? ORDER BY created_at ASC')
              .all(workspaceId) as DbRow[])
          : (ctx.db.prepare('SELECT * FROM collections ORDER BY created_at ASC').all() as DbRow[]);
      res.json({ collections: rows.map(mapCollection) });
    }),
  );

  router.post(
    '/collections',
    asyncHandler((req, res) => {
      const input = parseSchema(CreateCollectionSchema, req.body);
      ensureWorkspaceExists(ctx.db, input.workspaceId);
      if (input.parentId !== undefined) {
        ensureCollectionExists(ctx.db, input.parentId, input.workspaceId);
      }
      const id = randomUUID();
      const now = new Date().toISOString();
      ctx.db
        .prepare(
          'INSERT INTO collections (id, workspace_id, name, parent_id, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(id, input.workspaceId, input.name, input.parentId ?? null, now);
      const row = ctx.db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as DbRow;
      res.status(201).json({ collection: mapCollection(row) });
    }),
  );

  router.delete(
    '/collections/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const existing = ctx.db.prepare('SELECT id FROM collections WHERE id = ?').get(id);
      if (!existing) {
        throw notFound(`Collection not found: ${id}`);
      }
      ctx.db.prepare('DELETE FROM collections WHERE id = ?').run(id);
      res.json({ deleted: true });
    }),
  );

  // Tags
  router.get(
    '/tags',
    asyncHandler((_req, res) => {
      const rows = ctx.db
        .prepare('SELECT * FROM tags ORDER BY name ASC, created_at ASC')
        .all() as DbRow[];
      res.json({ tags: rows.map(mapTag) });
    }),
  );

  router.post(
    '/tags',
    asyncHandler((req, res) => {
      const input = parseSchema(CreateTagSchema, req.body);
      const id = randomUUID();
      const now = new Date().toISOString();
      ctx.db
        .prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)')
        .run(id, input.name, input.color, now);
      const row = ctx.db.prepare('SELECT * FROM tags WHERE id = ?').get(id) as DbRow;
      res.status(201).json({ tag: mapTag(row) });
    }),
  );

  router.delete(
    '/tags/:id',
    asyncHandler((req, res) => {
      const id = getParam(req, 'id');
      const existing = ctx.db.prepare('SELECT id FROM tags WHERE id = ?').get(id);
      if (!existing) {
        throw notFound(`Tag not found: ${id}`);
      }
      ctx.db.prepare('DELETE FROM tags WHERE id = ?').run(id);
      res.json({ deleted: true });
    }),
  );

  return router;
}
