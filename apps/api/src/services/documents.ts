import { randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  assertValidPdfBuffer,
  extractPdfText,
  inspectPdf,
  type OcrRecognizer,
  type PdfInspectionResult,
} from '@omnipdf/pdf-engine';
import {
  ANNOTATION_COLORS,
  type Document,
  type DocumentVersion,
  type ShareLink,
  type Tag,
} from '@omnipdf/shared';
import { deleteDocumentFts, upsertDocumentFts, withTransaction } from '../db.js';
import { badRequest, notFound, toBadRequest } from '../errors.js';
import {
  mapDocument,
  mapDocumentVersion,
  mapShareLink,
  mapTag,
  sanitizeFilename,
  type DbRow,
} from '../mappers.js';
import type { BlobStorage } from '../storage.js';
import type { RemotePdfFetcher } from './remoteFetch.js';

export interface AppContext {
  readonly db: DatabaseSync;
  readonly storage: BlobStorage;
  readonly ocrRecognizer?: OcrRecognizer;
  readonly remotePdfFetcher?: RemotePdfFetcher;
}

export interface CreateDocumentFromPdfParams {
  bytes: Uint8Array;
  originalFilename: string;
  title?: string;
  workspaceId?: string;
  collectionId?: string;
  operation: string;
  note?: string;
}

export interface CommitDocumentMutationParams {
  documentId: string;
  bytes: Uint8Array;
  operation: string;
  note?: string;
  revokeRestrictedShares?: boolean;
}

export function getDefaultWorkspaceId(db: DatabaseSync): string {
  const row = db.prepare('SELECT id FROM workspaces ORDER BY created_at ASC LIMIT 1').get() as
    DbRow | undefined;
  if (!row || typeof row.id !== 'string') {
    throw notFound('No workspace available');
  }
  return row.id;
}

export function ensureWorkspaceExists(db: DatabaseSync, workspaceId: string): void {
  const row = db.prepare('SELECT id FROM workspaces WHERE id = ?').get(workspaceId);
  if (!row) {
    throw notFound(`Workspace not found: ${workspaceId}`);
  }
}

export function ensureCollectionExists(
  db: DatabaseSync,
  collectionId: string,
  expectedWorkspaceId?: string,
): void {
  const row = db
    .prepare('SELECT id, workspace_id FROM collections WHERE id = ?')
    .get(collectionId) as DbRow | undefined;
  if (!row) {
    throw notFound(`Collection not found: ${collectionId}`);
  }
  if (expectedWorkspaceId !== undefined && row.workspace_id !== expectedWorkspaceId) {
    throw badRequest('Collection does not belong to the target workspace');
  }
}

export function getTagsForDocument(db: DatabaseSync, documentId: string): Tag[] {
  const rows = db
    .prepare(
      `
      SELECT t.id, t.name, t.color, t.created_at
      FROM tags t
      INNER JOIN document_tags dt ON dt.tag_id = t.id
      WHERE dt.document_id = ?
      ORDER BY t.name ASC, t.created_at ASC
    `,
    )
    .all(documentId) as DbRow[];

  return rows.map(mapTag);
}

export function getTagsForDocuments(db: DatabaseSync, documentIds: string[]): Map<string, Tag[]> {
  const result = new Map<string, Tag[]>();
  if (documentIds.length === 0) {
    return result;
  }

  for (const id of documentIds) {
    result.set(id, []);
  }

  const placeholders = documentIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `
      SELECT dt.document_id, t.id, t.name, t.color, t.created_at
      FROM document_tags dt
      INNER JOIN tags t ON t.id = dt.tag_id
      WHERE dt.document_id IN (${placeholders})
      ORDER BY t.name ASC, t.created_at ASC
    `,
    )
    .all(...documentIds) as DbRow[];

  for (const row of rows) {
    const docId = typeof row.document_id === 'string' ? row.document_id : '';
    const list = result.get(docId);
    if (list) {
      list.push(mapTag(row));
    }
  }

  return result;
}

export function getDocumentById(db: DatabaseSync, documentId: string): Document | undefined {
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as
    DbRow | undefined;
  if (!row) {
    return undefined;
  }
  const tags = getTagsForDocument(db, documentId);
  return mapDocument(row, tags);
}

export function requireDocumentById(db: DatabaseSync, documentId: string): Document {
  const doc = getDocumentById(db, documentId);
  if (!doc) {
    throw notFound(`Document not found: ${documentId}`);
  }
  return doc;
}

export function getDocumentVersions(db: DatabaseSync, documentId: string): DocumentVersion[] {
  const rows = db
    .prepare('SELECT * FROM document_versions WHERE document_id = ? ORDER BY version_number DESC')
    .all(documentId) as DbRow[];
  return rows.map(mapDocumentVersion);
}

export function readDocumentBytes(ctx: AppContext, sha256: string): Uint8Array {
  const bytes = ctx.storage.readBlob(sha256);
  if (!bytes) {
    throw notFound('PDF binary blob not found in storage');
  }
  return bytes;
}

async function validateAndInspectPdf(bytes: Uint8Array): Promise<PdfInspectionResult> {
  try {
    assertValidPdfBuffer(bytes);
    return await inspectPdf(bytes);
  } catch (error) {
    throw toBadRequest(error, 'Invalid PDF file');
  }
}

async function safeExtractPdfText(bytes: Uint8Array): Promise<string> {
  try {
    const extracted = await extractPdfText(bytes);
    return extracted.fullText;
  } catch (error) {
    console.warn(
      '[OmniPDF API] Failed to extract PDF text during indexing:',
      error instanceof Error ? error.message : String(error),
    );
    return '';
  }
}

function resolveDocumentTitle(
  explicitTitle: string | undefined,
  inspectionTitle: string | undefined,
  originalFilename: string,
): string {
  const trimmedExplicit = explicitTitle?.trim();
  if (trimmedExplicit && trimmedExplicit.length > 0) {
    return trimmedExplicit.slice(0, 255);
  }
  const trimmedMeta = inspectionTitle?.trim();
  if (trimmedMeta && trimmedMeta.length > 0) {
    return trimmedMeta.slice(0, 255);
  }
  const stripped = originalFilename.replace(/\.pdf$/i, '').trim();
  if (stripped.length > 0) {
    return stripped.slice(0, 255);
  }
  return 'Untitled Document';
}

export async function createDocumentFromPdf(
  ctx: AppContext,
  params: CreateDocumentFromPdfParams,
): Promise<Document> {
  const inspection = await validateAndInspectPdf(params.bytes);
  const extractedText = await safeExtractPdfText(params.bytes);

  const workspaceId =
    params.workspaceId && params.workspaceId.trim().length > 0
      ? params.workspaceId.trim()
      : getDefaultWorkspaceId(ctx.db);
  ensureWorkspaceExists(ctx.db, workspaceId);

  const collectionId =
    params.collectionId && params.collectionId.trim().length > 0
      ? params.collectionId.trim()
      : undefined;
  if (collectionId) {
    ensureCollectionExists(ctx.db, collectionId, workspaceId);
  }

  const originalFilename = sanitizeFilename(params.originalFilename, 'document.pdf');
  const title = resolveDocumentTitle(params.title, inspection.title, originalFilename);
  const now = new Date().toISOString();
  const documentId = randomUUID();
  const versionId = randomUUID();

  ctx.storage.writeBlob(inspection.sha256, params.bytes);

  withTransaction(ctx.db, () => {
    ctx.db
      .prepare(
        `
        INSERT INTO documents (
          id, workspace_id, collection_id, title, original_filename,
          sha256, size_bytes, page_count, current_page, zoom,
          reader_theme, protect_images, favorite, archived,
          extracted_text, ocr_applied, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'light', 0, 0, 0, ?, 0, ?, ?)
      `,
      )
      .run(
        documentId,
        workspaceId,
        collectionId ?? null,
        title,
        originalFilename,
        inspection.sha256,
        inspection.sizeBytes,
        inspection.pageCount,
        extractedText,
        now,
        now,
      );

    ctx.db
      .prepare(
        `
        INSERT INTO document_versions (
          id, document_id, version_number, sha256, size_bytes, page_count, operation, note, created_at
        ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        versionId,
        documentId,
        inspection.sha256,
        inspection.sizeBytes,
        inspection.pageCount,
        params.operation,
        params.note ?? null,
        now,
      );

    upsertDocumentFts(ctx.db, documentId, title, extractedText);
  });

  return requireDocumentById(ctx.db, documentId);
}

export async function commitDocumentMutation(
  ctx: AppContext,
  params: CommitDocumentMutationParams,
): Promise<{ document: Document; version: DocumentVersion }> {
  const existing = requireDocumentById(ctx.db, params.documentId);
  const inspection = await validateAndInspectPdf(params.bytes);
  const extractedText = await safeExtractPdfText(params.bytes);
  const now = new Date().toISOString();
  const versionId = randomUUID();

  ctx.storage.writeBlob(inspection.sha256, params.bytes);

  const versionRow = withTransaction(ctx.db, () => {
    const maxRow = ctx.db
      .prepare(
        'SELECT COALESCE(MAX(version_number), 0) AS max_version FROM document_versions WHERE document_id = ?',
      )
      .get(existing.id) as DbRow | undefined;
    const nextVersionNumber = Number(maxRow?.max_version ?? 0) + 1;
    const nextCurrentPage = Math.max(1, Math.min(existing.currentPage, inspection.pageCount));

    ctx.db
      .prepare(
        `
        INSERT INTO document_versions (
          id, document_id, version_number, sha256, size_bytes, page_count, operation, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        versionId,
        existing.id,
        nextVersionNumber,
        inspection.sha256,
        inspection.sizeBytes,
        inspection.pageCount,
        params.operation,
        params.note ?? null,
        now,
      );

    ctx.db
      .prepare(
        `
        UPDATE documents
        SET sha256 = ?, size_bytes = ?, page_count = ?, current_page = ?, extracted_text = ?, updated_at = ?
        WHERE id = ?
      `,
      )
      .run(
        inspection.sha256,
        inspection.sizeBytes,
        inspection.pageCount,
        nextCurrentPage,
        extractedText,
        now,
        existing.id,
      );

    upsertDocumentFts(ctx.db, existing.id, existing.title, extractedText);

    if (params.revokeRestrictedShares) {
      ctx.db
        .prepare(
          `UPDATE share_links SET revoked_at = COALESCE(revoked_at, ?)
           WHERE document_id = ? AND allow_annotations = 0 AND revoked_at IS NULL`,
        )
        .run(now, existing.id);
    }

    return ctx.db.prepare('SELECT * FROM document_versions WHERE id = ?').get(versionId) as DbRow;
  });

  const document = requireDocumentById(ctx.db, existing.id);
  const version = mapDocumentVersion(versionRow);
  return { document, version };
}

export function cleanupUnreferencedBlobs(
  ctx: AppContext,
  candidateHashes: Iterable<string>,
): number {
  const uniqueHashes = new Set<string>();
  for (const hash of candidateHashes) {
    if (typeof hash === 'string' && hash.length === 64) {
      uniqueHashes.add(hash.toLowerCase());
    }
  }

  let deletedCount = 0;
  const checkStmt = ctx.db.prepare(`
    SELECT 1 AS ref FROM documents WHERE sha256 = ?
    UNION
    SELECT 1 AS ref FROM document_versions WHERE sha256 = ?
    LIMIT 1
  `);

  for (const hash of uniqueHashes) {
    const stillReferenced = checkStmt.get(hash, hash);
    if (!stillReferenced) {
      if (ctx.storage.deleteBlobIfExists(hash)) {
        deletedCount += 1;
      }
    }
  }

  return deletedCount;
}

export function deleteDocumentWithRefCount(ctx: AppContext, documentId: string): void {
  const existing = requireDocumentById(ctx.db, documentId);

  const versionRows = ctx.db
    .prepare('SELECT DISTINCT sha256 FROM document_versions WHERE document_id = ?')
    .all(documentId) as DbRow[];

  const candidateHashes = new Set<string>([existing.sha256]);
  for (const row of versionRows) {
    if (typeof row.sha256 === 'string') {
      candidateHashes.add(row.sha256);
    }
  }

  withTransaction(ctx.db, () => {
    deleteDocumentFts(ctx.db, documentId);
    ctx.db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
  });

  cleanupUnreferencedBlobs(ctx, candidateHashes);
}

export function deleteWorkspaceWithCleanup(ctx: AppContext, workspaceId: string): void {
  ensureWorkspaceExists(ctx.db, workspaceId);

  const countRow = ctx.db.prepare('SELECT COUNT(*) AS count FROM workspaces').get() as
    DbRow | undefined;
  if (Number(countRow?.count ?? 0) <= 1) {
    throw badRequest('Cannot delete the last remaining workspace');
  }

  const docRows = ctx.db
    .prepare('SELECT id, sha256 FROM documents WHERE workspace_id = ?')
    .all(workspaceId) as DbRow[];

  const documentIds: string[] = [];
  const candidateHashes = new Set<string>();

  for (const row of docRows) {
    if (typeof row.id === 'string') {
      documentIds.push(row.id);
    }
    if (typeof row.sha256 === 'string') {
      candidateHashes.add(row.sha256);
    }
  }

  if (documentIds.length > 0) {
    const placeholders = documentIds.map(() => '?').join(', ');
    const versionRows = ctx.db
      .prepare(
        `SELECT DISTINCT sha256 FROM document_versions WHERE document_id IN (${placeholders})`,
      )
      .all(...documentIds) as DbRow[];
    for (const row of versionRows) {
      if (typeof row.sha256 === 'string') {
        candidateHashes.add(row.sha256);
      }
    }
  }

  withTransaction(ctx.db, () => {
    for (const docId of documentIds) {
      deleteDocumentFts(ctx.db, docId);
    }
    ctx.db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspaceId);
  });

  cleanupUnreferencedBlobs(ctx, candidateHashes);
}

export function resolveOrCreateWorkspaceId(
  db: DatabaseSync,
  workspaceId?: string,
  workspaceName?: string,
): string {
  if (workspaceId && workspaceId.trim().length > 0) {
    const trimmed = workspaceId.trim();
    ensureWorkspaceExists(db, trimmed);
    return trimmed;
  }

  if (workspaceName && workspaceName.trim().length > 0) {
    const trimmedName = workspaceName.trim().slice(0, 120);
    const existing = db
      .prepare(
        'SELECT id FROM workspaces WHERE LOWER(name) = LOWER(?) ORDER BY created_at ASC LIMIT 1',
      )
      .get(trimmedName) as DbRow | undefined;
    if (existing && typeof existing.id === 'string') {
      return existing.id;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)').run(
      id,
      trimmedName,
      now,
    );
    return id;
  }

  return getDefaultWorkspaceId(db);
}

export function resolveOrCreateCollectionId(
  db: DatabaseSync,
  workspaceId: string,
  collectionId?: string,
  collectionName?: string,
): string | undefined {
  if (collectionId && collectionId.trim().length > 0) {
    const trimmed = collectionId.trim();
    ensureCollectionExists(db, trimmed, workspaceId);
    return trimmed;
  }

  if (collectionName && collectionName.trim().length > 0) {
    const trimmedName = collectionName.trim().slice(0, 120);
    const existing = db
      .prepare(
        'SELECT id FROM collections WHERE workspace_id = ? AND LOWER(name) = LOWER(?) ORDER BY created_at ASC LIMIT 1',
      )
      .get(workspaceId, trimmedName) as DbRow | undefined;
    if (existing && typeof existing.id === 'string') {
      return existing.id;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO collections (id, workspace_id, name, parent_id, created_at) VALUES (?, ?, ?, NULL, ?)',
    ).run(id, workspaceId, trimmedName, now);
    return id;
  }

  return undefined;
}

export function attachTagsByNames(db: DatabaseSync, documentId: string, tagNames: string[]): void {
  const uniqueNames: string[] = [];
  const seen = new Set<string>();
  for (const raw of tagNames) {
    const trimmed = raw.trim().slice(0, 64);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueNames.push(trimmed);
    }
  }

  if (uniqueNames.length === 0) {
    return;
  }

  const now = new Date().toISOString();
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM tags').get() as DbRow | undefined;
  let colorIndex = Number(countRow?.count ?? 0);

  withTransaction(db, () => {
    for (const name of uniqueNames) {
      const row = db
        .prepare('SELECT id FROM tags WHERE LOWER(name) = LOWER(?) ORDER BY created_at ASC LIMIT 1')
        .get(name) as DbRow | undefined;
      let tagId = typeof row?.id === 'string' ? row.id : undefined;

      if (!tagId) {
        tagId = randomUUID();
        const color = ANNOTATION_COLORS[colorIndex % ANNOTATION_COLORS.length] ?? '#fef08a';
        colorIndex += 1;
        db.prepare('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)').run(
          tagId,
          name,
          color,
          now,
        );
      }

      db.prepare('INSERT OR IGNORE INTO document_tags (document_id, tag_id) VALUES (?, ?)').run(
        documentId,
        tagId,
      );
    }
  });
}

export function createShareLinkRecord(
  db: DatabaseSync,
  params: {
    documentId: string;
    title?: string;
    expiresAt?: string;
    allowAnnotations?: boolean;
    allowDownload?: boolean;
  },
): ShareLink {
  requireDocumentById(db, params.documentId);
  if (params.expiresAt !== undefined && Number.isNaN(Date.parse(params.expiresAt))) {
    throw badRequest('Invalid expiresAt timestamp');
  }

  const shareId = randomUUID();
  const token = randomBytes(24).toString('base64url');
  const now = new Date().toISOString();

  db.prepare(
    `
    INSERT INTO share_links (
      id, document_id, token, title, expires_at, revoked_at, allow_annotations, allow_download, created_at
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `,
  ).run(
    shareId,
    params.documentId,
    token,
    params.title ?? null,
    params.expiresAt ?? null,
    params.allowAnnotations ? 1 : 0,
    (params.allowDownload ?? true) ? 1 : 0,
    now,
  );

  const row = db.prepare('SELECT * FROM share_links WHERE id = ?').get(shareId) as DbRow;
  return mapShareLink(row);
}
