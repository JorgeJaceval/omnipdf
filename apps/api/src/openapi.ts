import { OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '@omnipdf/shared';

export function buildOpenApiSpec(): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: `${OMNIPDF_APP_NAME} REST API`,
      version: OMNIPDF_VERSION,
      description:
        'OmniPDF REST API for document library, full-text search (FTS5), versioned PDF storage, annotations, bidirectional notes, share links, Page Studio, and PDF Workbench.',
    },
    servers: [{ url: '/' }],
    tags: [
      { name: 'System' },
      { name: 'Library' },
      { name: 'Documents' },
      { name: 'Annotations' },
      { name: 'Notes' },
      { name: 'Shares' },
      { name: 'PageStudio' },
      { name: 'Workbench' },
    ],
    paths: {
      '/api/health': {
        get: {
          tags: ['System'],
          summary: 'Health check',
          responses: { '200': { description: 'Service and database are healthy' } },
        },
      },
      '/api/openapi.json': {
        get: {
          tags: ['System'],
          summary: 'OpenAPI 3.1 specification',
          responses: { '200': { description: 'OpenAPI 3.1 JSON document' } },
        },
      },
      '/api/workspaces': {
        get: {
          tags: ['Library'],
          summary: 'List workspaces',
          responses: { '200': { description: 'List of workspaces' } },
        },
        post: {
          tags: ['Library'],
          summary: 'Create workspace',
          responses: { '201': { description: 'Workspace created' } },
        },
      },
      '/api/workspaces/{id}': {
        delete: {
          tags: ['Library'],
          summary: 'Delete workspace (fails with 400 if it is the last remaining workspace)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Workspace deleted' },
            '400': { description: 'Cannot delete last workspace' },
            '404': { description: 'Workspace not found' },
          },
        },
      },
      '/api/collections': {
        get: {
          tags: ['Library'],
          summary: 'List collections',
          parameters: [{ name: 'workspaceId', in: 'query', schema: { type: 'string' } }],
          responses: { '200': { description: 'List of collections' } },
        },
        post: {
          tags: ['Library'],
          summary: 'Create collection',
          responses: { '201': { description: 'Collection created' } },
        },
      },
      '/api/collections/{id}': {
        delete: {
          tags: ['Library'],
          summary: 'Delete collection',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Collection deleted' } },
        },
      },
      '/api/tags': {
        get: {
          tags: ['Library'],
          summary: 'List tags',
          responses: { '200': { description: 'List of tags' } },
        },
        post: {
          tags: ['Library'],
          summary: 'Create tag',
          responses: { '201': { description: 'Tag created' } },
        },
      },
      '/api/tags/{id}': {
        delete: {
          tags: ['Library'],
          summary: 'Delete tag',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Tag deleted' } },
        },
      },
      '/api/documents': {
        get: {
          tags: ['Documents'],
          summary: 'List and filter documents',
          parameters: [
            { name: 'workspaceId', in: 'query', schema: { type: 'string' } },
            { name: 'collectionId', in: 'query', schema: { type: 'string' } },
            { name: 'tagId', in: 'query', schema: { type: 'string' } },
            { name: 'favorite', in: 'query', schema: { type: 'boolean' } },
            { name: 'archived', in: 'query', schema: { type: 'boolean' } },
            { name: 'q', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Documents list and total count' } },
        },
        post: {
          tags: ['Documents'],
          summary: 'Upload PDF document',
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: { type: 'string', format: 'binary' },
                    title: { type: 'string' },
                    workspaceId: { type: 'string' },
                    collectionId: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Document uploaded and indexed' } },
        },
      },
      '/api/search': {
        get: {
          tags: ['Documents'],
          summary: 'Full-text search across indexed documents (SQLite FTS5)',
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'workspaceId', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Ranked search results with snippets' } },
        },
      },
      '/api/documents/{id}': {
        get: {
          tags: ['Documents'],
          summary: 'Get document metadata, versions, and counts',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Document details' } },
        },
        patch: {
          tags: ['Documents'],
          summary: 'Update document metadata, reader state, and tags',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document' } },
        },
        delete: {
          tags: ['Documents'],
          summary: 'Delete document and garbage-collect unreferenced content blobs',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Document deleted' } },
        },
      },
      '/api/documents/{id}/file': {
        get: {
          tags: ['Documents'],
          summary: 'Stream or download PDF binary',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'download', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'PDF binary stream',
              content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
            },
          },
        },
      },
      '/api/documents/{id}/text': {
        get: {
          tags: ['Documents'],
          summary: 'Extract per-page and full text from document PDF',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Extracted text' } },
        },
      },
      '/api/documents/{id}/versions': {
        get: {
          tags: ['Documents'],
          summary: 'List immutable document versions',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Version history' } },
        },
      },
      '/api/documents/{id}/versions/{versionId}/restore': {
        post: {
          tags: ['Documents'],
          summary: 'Restore a previous document version',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'versionId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Document restored as a new version' } },
        },
      },
      '/api/documents/{id}/annotations': {
        get: {
          tags: ['Annotations'],
          summary: 'List annotations for document',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Document annotations' } },
        },
        post: {
          tags: ['Annotations'],
          summary: 'Create annotation on document',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '201': { description: 'Annotation created' } },
        },
      },
      '/api/annotations/{annotationId}': {
        patch: {
          tags: ['Annotations'],
          summary: 'Update annotation',
          parameters: [
            { name: 'annotationId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Annotation updated' } },
        },
        delete: {
          tags: ['Annotations'],
          summary: 'Delete annotation',
          parameters: [
            { name: 'annotationId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Annotation deleted' } },
        },
      },
      '/api/documents/{id}/annotations/export': {
        get: {
          tags: ['Annotations'],
          summary: 'Export document annotations as JSON or Markdown',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            {
              name: 'format',
              in: 'query',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
          ],
          responses: { '200': { description: 'Exported annotations' } },
        },
      },
      '/api/documents/{id}/annotations/burn': {
        post: {
          tags: ['Annotations'],
          summary: 'Burn annotations into PDF binary and record a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/notes': {
        get: {
          tags: ['Notes'],
          summary: 'List bidirectional Markdown notes',
          parameters: [{ name: 'documentId', in: 'query', schema: { type: 'string' } }],
          responses: { '200': { description: 'List of notes with parsed links' } },
        },
        post: {
          tags: ['Notes'],
          summary: 'Create note',
          responses: { '201': { description: 'Note created' } },
        },
      },
      '/api/notes/{noteId}': {
        patch: {
          tags: ['Notes'],
          summary: 'Update note',
          parameters: [{ name: 'noteId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Note updated' } },
        },
        delete: {
          tags: ['Notes'],
          summary: 'Delete note',
          parameters: [{ name: 'noteId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Note deleted' } },
        },
      },
      '/api/documents/{id}/backlinks': {
        get: {
          tags: ['Notes'],
          summary: 'List all notes linking to this document via [[pdf:<id>...]]',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Backlinked notes' } },
        },
      },
      '/api/documents/{id}/shares': {
        get: {
          tags: ['Shares'],
          summary: 'List share links for document',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Document share links' } },
        },
        post: {
          tags: ['Shares'],
          summary: 'Create cryptographic share link for document',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '201': { description: 'Share link created' } },
        },
      },
      '/api/shares/{shareId}': {
        delete: {
          tags: ['Shares'],
          summary: 'Revoke share link',
          parameters: [{ name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Share link revoked' } },
        },
      },
      '/api/public/shares/{token}': {
        get: {
          tags: ['Shares'],
          summary: 'Inspect public share link metadata, document, and optional annotations',
          parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': { description: 'Shared document payload' },
            '404': { description: 'Share link not found' },
            '410': { description: 'Share link expired or revoked' },
          },
        },
      },
      '/api/public/shares/{token}/file': {
        get: {
          tags: ['Shares'],
          summary: 'Stream or download shared PDF file',
          parameters: [
            { name: 'token', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'download', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Shared PDF binary' },
            '403': { description: 'Download disabled on share link' },
            '404': { description: 'Share link not found' },
            '410': { description: 'Share link expired or revoked' },
          },
        },
      },
      '/api/documents/{id}/pages/studio': {
        post: {
          tags: ['PageStudio'],
          summary: 'Reorder, rotate, duplicate, or delete pages and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/documents/{id}/workbench/split': {
        post: {
          tags: ['Workbench'],
          summary: 'Split a page range into a new document',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '201': { description: 'New split document created' } },
        },
      },
      '/api/workbench/merge': {
        post: {
          tags: ['Workbench'],
          summary: 'Merge two or more documents into a new document',
          responses: { '201': { description: 'New merged document created' } },
        },
      },
      '/api/workbench/images-to-pdf': {
        post: {
          tags: ['Workbench'],
          summary: 'Convert uploaded PNG/JPEG images into a new PDF document',
          responses: { '201': { description: 'New PDF document created from images' } },
        },
      },
      '/api/documents/{id}/workbench/watermark': {
        post: {
          tags: ['Workbench'],
          summary: 'Apply text watermark and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/documents/{id}/workbench/page-numbers': {
        post: {
          tags: ['Workbench'],
          summary: 'Stamp page numbers and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/documents/{id}/workbench/sign': {
        post: {
          tags: ['Workbench'],
          summary: 'Apply visible signature box and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/documents/{id}/workbench/redact': {
        post: {
          tags: ['Workbench'],
          summary: 'Apply black redaction rectangle and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document and version' } },
        },
      },
      '/api/documents/{id}/workbench/compress': {
        post: {
          tags: ['Workbench'],
          summary: 'Compress PDF streams and commit a new version',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Updated document, version, and compression stats' } },
        },
      },
      '/api/documents/{id}/workbench/diff': {
        post: {
          tags: ['Workbench'],
          summary: 'Compare extracted text of two PDF documents',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Text diff result' } },
        },
      },
      '/api/documents/{id}/workbench/ocr': {
        post: {
          tags: ['Workbench'],
          summary: 'Run OCR / text extraction on document and reindex FTS5',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'OCR result and updated document' } },
        },
      },
    },
    components: {
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['error'],
          properties: {
            error: { type: 'string' },
            details: {},
          },
        },
        Workspace: {
          type: 'object',
          required: ['id', 'name', 'createdAt'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        Collection: {
          type: 'object',
          required: ['id', 'workspaceId', 'name', 'createdAt'],
          properties: {
            id: { type: 'string' },
            workspaceId: { type: 'string' },
            name: { type: 'string' },
            parentId: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        Tag: {
          type: 'object',
          required: ['id', 'name', 'color', 'createdAt'],
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            color: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        Document: {
          type: 'object',
          required: [
            'id',
            'workspaceId',
            'title',
            'originalFilename',
            'sha256',
            'sizeBytes',
            'pageCount',
            'currentPage',
            'zoom',
            'readerTheme',
            'protectImages',
            'favorite',
            'archived',
            'tags',
            'ocrApplied',
            'createdAt',
            'updatedAt',
          ],
          properties: {
            id: { type: 'string' },
            workspaceId: { type: 'string' },
            collectionId: { type: 'string' },
            title: { type: 'string' },
            originalFilename: { type: 'string' },
            sha256: { type: 'string' },
            sizeBytes: { type: 'integer' },
            pageCount: { type: 'integer' },
            currentPage: { type: 'integer' },
            zoom: { type: 'number' },
            readerTheme: { type: 'string', enum: ['light', 'sepia', 'dark', 'inverted'] },
            protectImages: { type: 'boolean' },
            favorite: { type: 'boolean' },
            archived: { type: 'boolean' },
            tags: { type: 'array', items: { $ref: '#/components/schemas/Tag' } },
            extractedText: { type: 'string' },
            ocrApplied: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        DocumentVersion: {
          type: 'object',
          required: [
            'id',
            'documentId',
            'versionNumber',
            'sha256',
            'sizeBytes',
            'pageCount',
            'operation',
            'createdAt',
          ],
          properties: {
            id: { type: 'string' },
            documentId: { type: 'string' },
            versionNumber: { type: 'integer' },
            sha256: { type: 'string' },
            sizeBytes: { type: 'integer' },
            pageCount: { type: 'integer' },
            operation: { type: 'string' },
            note: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        Annotation: {
          type: 'object',
          required: ['id', 'documentId', 'pageNumber', 'type', 'color', 'createdAt', 'updatedAt'],
          properties: {
            id: { type: 'string' },
            documentId: { type: 'string' },
            pageNumber: { type: 'integer' },
            type: {
              type: 'string',
              enum: ['highlight', 'sticky', 'area', 'freehand', 'text', 'signature'],
            },
            color: { type: 'string' },
            rect: { type: 'object' },
            points: { type: 'array', items: { type: 'object' } },
            content: { type: 'string' },
            author: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Note: {
          type: 'object',
          required: ['id', 'title', 'markdown', 'links', 'createdAt', 'updatedAt'],
          properties: {
            id: { type: 'string' },
            documentId: { type: 'string' },
            title: { type: 'string' },
            markdown: { type: 'string' },
            links: { type: 'array', items: { type: 'object' } },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        ShareLink: {
          type: 'object',
          required: ['id', 'documentId', 'token', 'allowAnnotations', 'allowDownload', 'createdAt'],
          properties: {
            id: { type: 'string' },
            documentId: { type: 'string' },
            token: { type: 'string' },
            title: { type: 'string' },
            expiresAt: { type: 'string', format: 'date-time' },
            revokedAt: { type: 'string', format: 'date-time' },
            allowAnnotations: { type: 'boolean' },
            allowDownload: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        SearchResult: {
          type: 'object',
          required: ['documentId', 'title', 'snippet', 'rank', 'pageCount', 'updatedAt'],
          properties: {
            documentId: { type: 'string' },
            title: { type: 'string' },
            snippet: { type: 'string' },
            rank: { type: 'number' },
            pageCount: { type: 'integer' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
  };
}
