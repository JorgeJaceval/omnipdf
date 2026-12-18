import type {
  Annotation,
  Collection,
  CompressPdfInput,
  CreateAnnotationInput,
  CreateCollectionInput,
  CreateNoteInput,
  CreateShareLinkInput,
  CreateTagInput,
  CreateWorkspaceInput,
  DiffPdfsInput,
  DiffResult,
  Document,
  DocumentVersion,
  MergePdfsInput,
  Note,
  OcrResult,
  PageNumbersInput,
  PageStudioApplyInput,
  RedactPdfInput,
  SearchResult,
  ShareLink,
  SignPdfInput,
  SplitPdfInput,
  Tag,
  UpdateAnnotationInput,
  UpdateDocumentInput,
  UpdateNoteInput,
  WatermarkInput,
  Workspace,
  ChatGptUploadInput,
} from '@omnipdf/shared';

export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export interface DocumentListFilters {
  workspaceId?: string;
  collectionId?: string;
  tagId?: string;
  favorite?: boolean;
  archived?: boolean;
  q?: string;
}

export interface DocumentDetailResponse {
  document: Document;
  versions: DocumentVersion[];
  annotationsCount: number;
  notesCount: number;
}

export interface ExtractedPageText {
  pageNumber: number;
  text: string;
}

export interface DocumentTextResponse {
  pages: ExtractedPageText[];
  fullText: string;
  wordCount?: number;
  estimatedReadingMinutes?: number;
}

export interface CompressPdfStats {
  originalBytes: number;
  compressedBytes: number;
  savedBytes: number;
}

export interface PublicShareResponse {
  share: { title?: string; allowAnnotations: boolean; allowDownload: boolean };
  document: { title: string; pageCount: number };
  annotations: Array<
    Pick<Annotation, 'id' | 'pageNumber' | 'type' | 'color'> &
      Partial<Pick<Annotation, 'rect' | 'points' | 'content'>>
  >;
}

export interface ChatGptStatusResponse {
  enabled: boolean;
  authRequired: boolean;
  openApiUrl: string;
  uploadUrl: string;
  mcpUrl: string;
  privacyUrl?: string;
}

export interface ChatGptUploadResponse {
  document: Document;
  documents: Document[];
  readerUrl: string;
  mobileReaderUrl: string;
  shareUrl?: string;
}

function buildQuery(params: Record<string, string | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') {
      continue;
    }
    sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let message = `Error HTTP ${response.status}`;
  let details: unknown;
  try {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as {
        error?: string;
        message?: string;
        details?: unknown;
      };
      message = payload.error ?? payload.message ?? message;
      details = payload.details ?? payload;
    } else {
      const text = await response.text();
      if (text.trim().length > 0) {
        message = text.trim();
      }
    }
  } catch {
    // Keep default status message when body cannot be parsed.
  }
  return new ApiError(message, response.status, details);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...init,
    headers,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function requestText(url: string, init?: RequestInit): Promise<string> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.text();
}

export const api = {
  // Workspaces
  listWorkspaces(): Promise<{ workspaces: Workspace[] }> {
    return requestJson('/api/workspaces');
  },

  createWorkspace(input: CreateWorkspaceInput): Promise<{ workspace: Workspace }> {
    return requestJson('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  deleteWorkspace(id: string): Promise<void> {
    return requestJson(`/api/workspaces/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Collections
  listCollections(workspaceId?: string): Promise<{ collections: Collection[] }> {
    return requestJson(`/api/collections${buildQuery({ workspaceId })}`);
  },

  createCollection(input: CreateCollectionInput): Promise<{ collection: Collection }> {
    return requestJson('/api/collections', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  deleteCollection(id: string): Promise<void> {
    return requestJson(`/api/collections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Tags
  listTags(): Promise<{ tags: Tag[] }> {
    return requestJson('/api/tags');
  },

  createTag(input: CreateTagInput): Promise<{ tag: Tag }> {
    return requestJson('/api/tags', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  deleteTag(id: string): Promise<void> {
    return requestJson(`/api/tags/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Documents
  listDocuments(
    filters: DocumentListFilters = {},
  ): Promise<{ documents: Document[]; total: number }> {
    const query = buildQuery({
      workspaceId: filters.workspaceId,
      collectionId: filters.collectionId,
      tagId: filters.tagId,
      favorite: filters.favorite,
      archived: filters.archived,
      q: filters.q,
    });
    return requestJson(`/api/documents${query}`);
  },

  uploadDocument(
    file: File,
    options?: { title?: string; workspaceId?: string; collectionId?: string },
  ): Promise<{ document: Document }> {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.title) {
      formData.append('title', options.title);
    }
    if (options?.workspaceId) {
      formData.append('workspaceId', options.workspaceId);
    }
    if (options?.collectionId) {
      formData.append('collectionId', options.collectionId);
    }
    return requestJson('/api/documents', {
      method: 'POST',
      body: formData,
    });
  },

  getDocument(id: string): Promise<DocumentDetailResponse> {
    return requestJson(`/api/documents/${encodeURIComponent(id)}`);
  },

  updateDocument(id: string, input: UpdateDocumentInput): Promise<{ document: Document }> {
    return requestJson(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteDocument(id: string): Promise<void> {
    return requestJson(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  getDocumentFileUrl(
    id: string,
    options?: { download?: boolean; cacheBust?: string | number },
  ): string {
    const sp = new URLSearchParams();
    if (options?.download) {
      sp.set('download', '1');
    }
    if (options?.cacheBust !== undefined) {
      sp.set('v', String(options.cacheBust));
    }
    const qs = sp.toString();
    return `/api/documents/${encodeURIComponent(id)}/file${qs ? `?${qs}` : ''}`;
  },

  getDocumentText(id: string): Promise<DocumentTextResponse> {
    return requestJson(`/api/documents/${encodeURIComponent(id)}/text`);
  },

  // Search FTS5
  searchDocuments(
    q: string,
    workspaceId?: string,
  ): Promise<{ results: SearchResult[]; query: string }> {
    return requestJson(`/api/search${buildQuery({ q, workspaceId })}`);
  },

  // Versions
  listVersions(documentId: string): Promise<{ versions: DocumentVersion[] }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/versions`);
  },

  restoreVersion(
    documentId: string,
    versionId: string,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(
      `/api/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' },
    );
  },

  // Annotations
  listAnnotations(documentId: string): Promise<{ annotations: Annotation[] }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/annotations`);
  },

  createAnnotation(
    documentId: string,
    input: CreateAnnotationInput,
  ): Promise<{ annotation: Annotation }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/annotations`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateAnnotation(
    annotationId: string,
    input: UpdateAnnotationInput,
  ): Promise<{ annotation: Annotation }> {
    return requestJson(`/api/annotations/${encodeURIComponent(annotationId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteAnnotation(annotationId: string): Promise<void> {
    return requestJson(`/api/annotations/${encodeURIComponent(annotationId)}`, {
      method: 'DELETE',
    });
  },

  exportAnnotations(documentId: string, format: 'json' | 'markdown'): Promise<string> {
    return requestText(
      `/api/documents/${encodeURIComponent(documentId)}/annotations/export?format=${encodeURIComponent(format)}`,
    );
  },

  getExportAnnotationsUrl(documentId: string, format: 'json' | 'markdown'): string {
    return `/api/documents/${encodeURIComponent(documentId)}/annotations/export?format=${encodeURIComponent(format)}`;
  },

  burnAnnotations(documentId: string): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/annotations/burn`, {
      method: 'POST',
    });
  },

  // Notes & Backlinks
  listNotes(documentId?: string): Promise<{ notes: Note[] }> {
    return requestJson(`/api/notes${buildQuery({ documentId })}`);
  },

  createNote(input: CreateNoteInput): Promise<{ note: Note }> {
    return requestJson('/api/notes', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateNote(noteId: string, input: UpdateNoteInput): Promise<{ note: Note }> {
    return requestJson(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteNote(noteId: string): Promise<void> {
    return requestJson(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: 'DELETE',
    });
  },

  listBacklinks(documentId: string): Promise<{ notes: Note[] }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/backlinks`);
  },

  // Shares
  listShares(documentId: string): Promise<{ shares: ShareLink[] }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/shares`);
  },

  createShare(documentId: string, input: CreateShareLinkInput): Promise<{ share: ShareLink }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/shares`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  deleteShare(shareId: string): Promise<void> {
    return requestJson(`/api/shares/${encodeURIComponent(shareId)}`, {
      method: 'DELETE',
    });
  },

  getPublicShare(token: string): Promise<PublicShareResponse> {
    return requestJson(`/api/public/shares/${encodeURIComponent(token)}`);
  },

  getPublicShareFileUrl(token: string, options?: { download?: boolean }): string {
    const query = options?.download ? '?download=1' : '';
    return `/api/public/shares/${encodeURIComponent(token)}/file${query}`;
  },

  getPublicShareText(token: string): Promise<DocumentTextResponse> {
    return requestJson(`/api/public/shares/${encodeURIComponent(token)}/text`);
  },

  // Page Studio & Workbench
  applyPageStudio(
    documentId: string,
    input: PageStudioApplyInput,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/pages/studio`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  splitPdf(documentId: string, input: SplitPdfInput): Promise<{ document: Document }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/split`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  mergePdfs(input: MergePdfsInput): Promise<{ document: Document }> {
    return requestJson('/api/workbench/merge', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  imagesToPdf(
    files: File[],
    options?: { title?: string; workspaceId?: string },
  ): Promise<{ document: Document }> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    if (options?.title) {
      formData.append('title', options.title);
    }
    if (options?.workspaceId) {
      formData.append('workspaceId', options.workspaceId);
    }
    return requestJson('/api/workbench/images-to-pdf', {
      method: 'POST',
      body: formData,
    });
  },

  watermarkPdf(
    documentId: string,
    input: WatermarkInput,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/watermark`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  addPageNumbers(
    documentId: string,
    input: PageNumbersInput,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/page-numbers`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  signPdf(
    documentId: string,
    input: SignPdfInput,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/sign`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  redactPdf(
    documentId: string,
    input: RedactPdfInput,
  ): Promise<{ document: Document; version: DocumentVersion }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/redact`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  compressPdf(
    documentId: string,
    input: CompressPdfInput = {},
  ): Promise<{ document: Document; version: DocumentVersion; stats: CompressPdfStats }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/compress`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  diffPdfs(documentId: string, input: DiffPdfsInput): Promise<{ diff: DiffResult }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/diff`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  ocrPdf(
    documentId: string,
    input: { language?: string } = {},
  ): Promise<{ ocr: OcrResult; document: Document }> {
    return requestJson(`/api/documents/${encodeURIComponent(documentId)}/workbench/ocr`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  // ChatGPT Connector
  getChatGptStatus(): Promise<ChatGptStatusResponse> {
    return requestJson('/api/chatgpt/status');
  },

  uploadViaChatGpt(input: ChatGptUploadInput, apiToken?: string): Promise<ChatGptUploadResponse> {
    const trimmedToken = apiToken?.trim();
    return requestJson('/api/chatgpt/upload', {
      method: 'POST',
      body: JSON.stringify(input),
      ...(trimmedToken ? { headers: { Authorization: `Bearer ${trimmedToken}` } } : {}),
    });
  },
};
