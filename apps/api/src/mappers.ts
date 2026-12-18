import path from 'node:path';
import type { SQLOutputValue } from 'node:sqlite';
import {
  parseBidirectionalLinks,
  type Annotation,
  type AnnotationPoint,
  type AnnotationRect,
  type AnnotationType,
  type Collection,
  type Document,
  type DocumentVersion,
  type Note,
  type ReaderTheme,
  type SearchResult,
  type ShareLink,
  type Tag,
  type Workspace,
} from '@omnipdf/shared';

export type DbRow = Record<string, SQLOutputValue>;

function asString(value: SQLOutputValue | undefined): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function asOptionalString(value: SQLOutputValue | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asNumber(value: SQLOutputValue | undefined): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function asBoolean(value: SQLOutputValue | undefined): boolean {
  return Number(value ?? 0) !== 0;
}

export function mapWorkspace(row: DbRow): Workspace {
  return {
    id: asString(row.id),
    name: asString(row.name),
    createdAt: asString(row.created_at),
  };
}

export function mapCollection(row: DbRow): Collection {
  const parentId = asOptionalString(row.parent_id);
  return {
    id: asString(row.id),
    workspaceId: asString(row.workspace_id),
    name: asString(row.name),
    ...(parentId !== undefined ? { parentId } : {}),
    createdAt: asString(row.created_at),
  };
}

export function mapTag(row: DbRow): Tag {
  return {
    id: asString(row.id),
    name: asString(row.name),
    color: asString(row.color),
    createdAt: asString(row.created_at),
  };
}

export function mapDocument(row: DbRow, tags: Tag[]): Document {
  const collectionId = asOptionalString(row.collection_id);
  const extractedText = typeof row.extracted_text === 'string' ? row.extracted_text : undefined;
  return {
    id: asString(row.id),
    workspaceId: asString(row.workspace_id),
    ...(collectionId !== undefined ? { collectionId } : {}),
    title: asString(row.title),
    originalFilename: asString(row.original_filename),
    sha256: asString(row.sha256),
    sizeBytes: asNumber(row.size_bytes),
    pageCount: asNumber(row.page_count),
    currentPage: asNumber(row.current_page),
    zoom: asNumber(row.zoom),
    readerTheme: asString(row.reader_theme) as ReaderTheme,
    protectImages: asBoolean(row.protect_images),
    favorite: asBoolean(row.favorite),
    archived: asBoolean(row.archived),
    tags,
    ...(extractedText !== undefined ? { extractedText } : {}),
    ocrApplied: asBoolean(row.ocr_applied),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

export function mapDocumentVersion(row: DbRow): DocumentVersion {
  const note = asOptionalString(row.note);
  return {
    id: asString(row.id),
    documentId: asString(row.document_id),
    versionNumber: asNumber(row.version_number),
    sha256: asString(row.sha256),
    sizeBytes: asNumber(row.size_bytes),
    pageCount: asNumber(row.page_count),
    operation: asString(row.operation),
    ...(note !== undefined ? { note } : {}),
    createdAt: asString(row.created_at),
  };
}

export function mapAnnotation(row: DbRow): Annotation {
  const rectJson = asOptionalString(row.rect_json);
  const pointsJson = asOptionalString(row.points_json);
  const content = typeof row.content === 'string' ? row.content : undefined;
  const author = asOptionalString(row.author);

  let rect: AnnotationRect | undefined;
  if (rectJson) {
    try {
      rect = JSON.parse(rectJson) as AnnotationRect;
    } catch {
      rect = undefined;
    }
  }

  let points: AnnotationPoint[] | undefined;
  if (pointsJson) {
    try {
      points = JSON.parse(pointsJson) as AnnotationPoint[];
    } catch {
      points = undefined;
    }
  }

  return {
    id: asString(row.id),
    documentId: asString(row.document_id),
    pageNumber: asNumber(row.page_number),
    type: asString(row.type) as AnnotationType,
    color: asString(row.color),
    ...(rect !== undefined ? { rect } : {}),
    ...(points !== undefined ? { points } : {}),
    ...(content !== undefined ? { content } : {}),
    ...(author !== undefined ? { author } : {}),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

export function mapNote(row: DbRow): Note {
  const documentId = asOptionalString(row.document_id);
  const markdown = asString(row.markdown);
  return {
    id: asString(row.id),
    ...(documentId !== undefined ? { documentId } : {}),
    title: asString(row.title),
    markdown,
    links: parseBidirectionalLinks(markdown),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

export function mapShareLink(row: DbRow): ShareLink {
  const title = asOptionalString(row.title);
  const expiresAt = asOptionalString(row.expires_at);
  const revokedAt = asOptionalString(row.revoked_at);
  return {
    id: asString(row.id),
    documentId: asString(row.document_id),
    token: asString(row.token),
    ...(title !== undefined ? { title } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(revokedAt !== undefined ? { revokedAt } : {}),
    allowAnnotations: asBoolean(row.allow_annotations),
    allowDownload: asBoolean(row.allow_download),
    createdAt: asString(row.created_at),
  };
}

export function mapSearchResult(row: DbRow): SearchResult {
  return {
    documentId: asString(row.document_id),
    title: asString(row.title),
    snippet: asString(row.snippet),
    rank: asNumber(row.rank),
    pageCount: asNumber(row.page_count),
    updatedAt: asString(row.updated_at),
  };
}

function stripControlCharacters(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i] ?? '';
    }
  }
  return out;
}

export function sanitizeFilename(raw: string, fallback = 'document.pdf'): string {
  const normalized = raw.normalize('NFC').replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  const withoutControls = stripControlCharacters(normalized);
  const base = path.basename(withoutControls.replace(/\\/g, '/'));
  const cleaned = base
    .replace(/["'\\/:;*?<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length === 0) {
    return fallback;
  }

  return cleaned.slice(0, 255);
}

export function sanitizeContentDispositionFilename(raw: string): string {
  const cleaned = sanitizeFilename(raw, 'document.pdf');
  const withExt = cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
  if (withExt.length <= 180) {
    return withExt;
  }
  // Avoid cutting a UTF-16 surrogate pair; encodeURIComponent rejects lone surrogates.
  let stem = withExt.slice(0, 176);
  if (/[\uD800-\uDBFF]$/.test(stem)) {
    stem = stem.slice(0, -1);
  }
  return `${stem}.pdf`;
}

function encodeRfc5987ValueChars(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*!]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function buildContentDisposition(filename: string, asDownload: boolean): string {
  const safe = sanitizeContentDispositionFilename(filename);
  const disposition = asDownload ? 'attachment' : 'inline';
  const hasNonAscii = /[^\x20-\x7E]/.test(safe);
  if (!hasNonAscii) {
    return `${disposition}; filename="${safe}"`;
  }
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, '_');
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987ValueChars(safe)}`;
}
