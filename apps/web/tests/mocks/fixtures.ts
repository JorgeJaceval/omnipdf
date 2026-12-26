import { vi } from 'vitest';
import type {
  Annotation,
  Collection,
  DiffResult,
  Document,
  DocumentVersion,
  Note,
  SearchResult,
  ShareLink,
  Tag,
  Workspace,
} from '@omnipdf/shared';

export const SHA_A = 'a'.repeat(64);
export const SHA_B = 'b'.repeat(64);

export const sampleWorkspace: Workspace = {
  id: 'ws-1',
  name: 'Investigación',
  createdAt: '2026-01-10T10:00:00.000Z',
};

export const sampleCollection: Collection = {
  id: 'col-1',
  workspaceId: 'ws-1',
  name: 'Papers IA',
  createdAt: '2026-01-10T10:05:00.000Z',
};

export const sampleTag: Tag = {
  id: 'tag-1',
  name: 'Urgente',
  color: '#fef08a',
  createdAt: '2026-01-10T10:10:00.000Z',
};

export const sampleDoc1: Document = {
  id: 'doc-1',
  workspaceId: 'ws-1',
  collectionId: 'col-1',
  title: 'Manual Arquitectura OmniPDF',
  originalFilename: 'manual-arquitectura.pdf',
  sha256: SHA_A,
  sizeBytes: 240_000,
  pageCount: 4,
  currentPage: 1,
  zoom: 1,
  readerTheme: 'light',
  protectImages: false,
  favorite: false,
  archived: false,
  tags: [sampleTag],
  extractedText: 'Arquitectura modular OmniPDF con búsqueda FTS5.',
  ocrApplied: false,
  createdAt: '2026-01-11T10:00:00.000Z',
  updatedAt: '2026-01-11T12:00:00.000Z',
};

export const sampleDoc2: Document = {
  id: 'doc-2',
  workspaceId: 'ws-1',
  title: 'Informe Seguridad 2026',
  originalFilename: 'seguridad-2026.pdf',
  sha256: SHA_B,
  sizeBytes: 120_000,
  pageCount: 2,
  currentPage: 1,
  zoom: 1,
  readerTheme: 'dark',
  protectImages: true,
  favorite: true,
  archived: false,
  tags: [],
  extractedText: 'Auditoría de seguridad sin XSS ni inyección.',
  ocrApplied: false,
  createdAt: '2026-01-12T09:00:00.000Z',
  updatedAt: '2026-01-12T09:30:00.000Z',
};

export const sampleVersions: DocumentVersion[] = [
  {
    id: 'ver-2',
    documentId: 'doc-1',
    versionNumber: 2,
    sha256: SHA_B,
    sizeBytes: 235_000,
    pageCount: 4,
    operation: 'watermark',
    note: 'Marca de agua borrador',
    createdAt: '2026-01-11T12:00:00.000Z',
  },
  {
    id: 'ver-1',
    documentId: 'doc-1',
    versionNumber: 1,
    sha256: SHA_A,
    sizeBytes: 240_000,
    pageCount: 4,
    operation: 'upload',
    note: 'Versión inicial',
    createdAt: '2026-01-11T10:00:00.000Z',
  },
];

export const sampleAnnotation: Annotation = {
  id: 'ann-1',
  documentId: 'doc-1',
  pageNumber: 1,
  type: 'highlight',
  color: '#fef08a',
  rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.05 },
  content: 'Punto clave sobre FTS5',
  createdAt: '2026-01-11T11:00:00.000Z',
  updatedAt: '2026-01-11T11:00:00.000Z',
};

export const sampleNote: Note = {
  id: 'note-1',
  documentId: 'doc-1',
  title: 'Resumen arquitectura',
  markdown: 'Ver detalle en [[pdf:doc-1#p=3]] para la capa de almacenamiento.',
  links: [{ raw: '[[pdf:doc-1#p=3]]', documentId: 'doc-1', page: 3 }],
  createdAt: '2026-01-11T11:30:00.000Z',
  updatedAt: '2026-01-11T11:30:00.000Z',
};

export const sampleShareActive: ShareLink = {
  id: 'share-1',
  documentId: 'doc-1',
  token: 'tok_active_123456',
  title: 'Revisión externa',
  allowAnnotations: true,
  allowDownload: true,
  createdAt: '2026-01-11T13:00:00.000Z',
};

export const sampleSearchResults: SearchResult[] = [
  {
    documentId: 'doc-2',
    title: 'Informe Seguridad 2026',
    snippet: 'Auditoría de <mark>seguridad</mark> sin XSS',
    rank: -1.5,
    pageCount: 2,
    updatedAt: '2026-01-12T09:30:00.000Z',
  },
];

export const sampleDiffResult: DiffResult = {
  leftPageCount: 4,
  rightPageCount: 2,
  addedLines: 1,
  removedLines: 1,
  unchangedLines: 1,
  hunks: [
    { type: 'unchanged', value: 'Línea común del informe' },
    { type: 'removed', value: 'Versión anterior obsoleta' },
    { type: 'added', value: 'Nueva cláusula verificada 2026' },
  ],
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function createPdfJsMock() {
  return {
    GlobalWorkerOptions: { workerSrc: '' },
    getDocument: vi.fn(() => ({
      promise: Promise.resolve({
        numPages: 4,
        destroy: vi.fn().mockResolvedValue(undefined),
        getPage: vi.fn().mockResolvedValue({
          rotate: 0,
          getViewport: vi.fn(({ scale = 1 }: { scale?: number }) => ({
            width: Math.round(600 * scale),
            height: Math.round(800 * scale),
          })),
          render: vi.fn(() => ({ promise: Promise.resolve() })),
        }),
      }),
    })),
  };
}
