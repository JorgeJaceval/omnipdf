import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface DatabaseHandle {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  close(): void;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collections_workspace_id ON collections(workspace_id);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  collection_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  current_page INTEGER NOT NULL DEFAULT 1,
  zoom REAL NOT NULL DEFAULT 1,
  reader_theme TEXT NOT NULL DEFAULT 'light',
  protect_images INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  extracted_text TEXT,
  ocr_applied INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_workspace_id ON documents(workspace_id);
CREATE INDEX IF NOT EXISTS idx_documents_collection_id ON documents(collection_id);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);
CREATE INDEX IF NOT EXISTS idx_documents_updated_at ON documents(updated_at);

CREATE TABLE IF NOT EXISTS document_tags (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_document_tags_tag_id ON document_tags(tag_id);

CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_count INTEGER NOT NULL,
  operation TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_document_versions_document_id ON document_versions(document_id);
CREATE INDEX IF NOT EXISTS idx_document_versions_sha256 ON document_versions(sha256);

CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  type TEXT NOT NULL,
  color TEXT NOT NULL,
  rect_json TEXT,
  points_json TEXT,
  content TEXT,
  author TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_annotations_document_id ON annotations(document_id);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  markdown TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_document_id ON notes(document_id);

CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  title TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  allow_annotations INTEGER NOT NULL DEFAULT 0,
  allow_download INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_links_document_id ON share_links(document_id);

CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
  document_id UNINDEXED,
  title,
  extracted_text
);
`;

export function resolveJournalMode(resolvedDir: string): 'WAL' | 'DELETE' {
  const explicit = process.env.OMNIPDF_SQLITE_JOURNAL?.trim().toUpperCase();
  if (explicit === 'DELETE') {
    return 'DELETE';
  }
  if (explicit === 'WAL') {
    return 'WAL';
  }
  if (Boolean(process.env.WEBSITE_SITE_NAME) && resolvedDir.startsWith('/home')) {
    return 'DELETE';
  }
  return 'WAL';
}

export function initDatabase(dataDir: string): DatabaseHandle {
  const resolvedDir = path.resolve(dataDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const dbPath = path.join(resolvedDir, 'omnipdf.sqlite');

  const journalMode = resolveJournalMode(resolvedDir);
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode = ${journalMode};`);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);

  // Auto-seed default "Personal" workspace if none exists.
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM workspaces').get();
  const workspaceCount = Number(countRow?.count ?? 0);
  if (workspaceCount === 0) {
    const now = new Date().toISOString();
    db.prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)').run(
      randomUUID(),
      'Personal',
      now,
    );
  }

  let closed = false;
  function close(): void {
    if (closed || !db.isOpen) {
      return;
    }
    closed = true;
    if (journalMode === 'WAL') {
      try {
        db.exec('PRAGMA busy_timeout = 10000;');
      } catch {
        // Ignore busy_timeout update errors during shutdown.
      }
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          break;
        } catch {
          // Retry transient WAL checkpoint locks on Windows before closing.
        }
      }
    }
    db.close();
  }

  return { db, dbPath, close };
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if SQLite already rolled back.
      }
    }
    throw error;
  }
}

export function upsertDocumentFts(
  db: DatabaseSync,
  documentId: string,
  title: string,
  extractedText: string,
): void {
  db.prepare('DELETE FROM documents_fts WHERE document_id = ?').run(documentId);
  db.prepare('INSERT INTO documents_fts (document_id, title, extracted_text) VALUES (?, ?, ?)').run(
    documentId,
    title,
    extractedText,
  );
}

export function deleteDocumentFts(db: DatabaseSync, documentId: string): void {
  db.prepare('DELETE FROM documents_fts WHERE document_id = ?').run(documentId);
}
