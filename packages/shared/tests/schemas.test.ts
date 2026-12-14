import { describe, expect, it } from 'vitest';
import {
  ANNOTATION_COLORS,
  ANNOTATION_TYPES,
  AnnotationPointSchema,
  AnnotationRectSchema,
  AnnotationSchema,
  AnnotationTypeSchema,
  CollectionSchema,
  CompressPdfSchema,
  CreateAnnotationSchema,
  CreateCollectionSchema,
  CreateNoteSchema,
  CreateShareLinkSchema,
  CreateTagSchema,
  CreateWorkspaceSchema,
  DiffPdfsSchema,
  DiffResultSchema,
  DocumentSchema,
  DocumentVersionSchema,
  MAX_PAGES_LIMIT,
  MAX_PDF_BYTES,
  MergePdfsSchema,
  NoteSchema,
  OcrResultSchema,
  OMNIPDF_APP_NAME,
  OMNIPDF_VERSION,
  PageNumbersSchema,
  PageStudioApplySchema,
  PageStudioOperationSchema,
  PdfBidirectionalLinkSchema,
  READER_THEMES,
  ReaderThemeSchema,
  RedactPdfSchema,
  SearchResultSchema,
  ShareLinkSchema,
  SignPdfSchema,
  SplitPdfSchema,
  TagSchema,
  UpdateAnnotationSchema,
  UpdateDocumentSchema,
  UpdateNoteSchema,
  WatermarkSchema,
  WorkspaceSchema,
} from '../src/index.js';

const SAMPLE_SHA256 = 'a'.repeat(64);
const NOW = '2026-12-13T19:30:00.000Z';

describe('@omnipdf/shared constants and Zod schemas', () => {
  it('exports expected domain constants', () => {
    expect(OMNIPDF_APP_NAME).toBe('OmniPDF');
    expect(OMNIPDF_VERSION).toBe('1.0.0');
    expect(MAX_PDF_BYTES).toBe(50 * 1024 * 1024);
    expect(MAX_PAGES_LIMIT).toBe(5000);
    expect(READER_THEMES).toEqual(['light', 'sepia', 'dark', 'inverted']);
    expect(ANNOTATION_TYPES).toEqual([
      'highlight',
      'sticky',
      'area',
      'freehand',
      'text',
      'signature',
    ]);
    expect(ANNOTATION_COLORS).toEqual(['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa']);
  });

  it('validates workspace, collection, tag, and theme schemas', () => {
    expect(WorkspaceSchema.parse({ id: 'ws-1', name: 'Research', createdAt: NOW }).name).toBe(
      'Research',
    );
    expect(CreateWorkspaceSchema.parse({ name: '  Personal  ' }).name).toBe('Personal');
    expect(CreateWorkspaceSchema.safeParse({ name: '   ' }).success).toBe(false);

    expect(
      CollectionSchema.parse({
        id: 'col-1',
        workspaceId: 'ws-1',
        name: 'Papers',
        parentId: 'col-root',
        createdAt: NOW,
      }).parentId,
    ).toBe('col-root');
    expect(CreateCollectionSchema.safeParse({ workspaceId: '', name: 'A' }).success).toBe(false);

    const createdTag = CreateTagSchema.parse({ name: 'Important' });
    expect(createdTag.color).toBe(ANNOTATION_COLORS[0]);
    expect(
      TagSchema.parse({ id: 'tag-1', name: 'Read', color: '#bbf7d0', createdAt: NOW }).color,
    ).toBe('#bbf7d0');
    const badTag = TagSchema.safeParse({
      id: 'tag-1',
      name: 'Read',
      color: 'javascript:alert(1)',
      createdAt: NOW,
    });
    expect(badTag.success).toBe(false);
    if (!badTag.success) {
      expect(badTag.error.issues.length).toBeGreaterThan(0);
    }

    expect(ReaderThemeSchema.parse('sepia')).toBe('sepia');
    expect(ReaderThemeSchema.safeParse('neon').success).toBe(false);
  });

  it('validates document, update document, and document version schemas', () => {
    const doc = DocumentSchema.parse({
      id: 'doc-1',
      workspaceId: 'ws-1',
      collectionId: 'col-1',
      title: 'Attention Is All You Need',
      originalFilename: 'attention.pdf',
      sha256: SAMPLE_SHA256,
      sizeBytes: 1024,
      pageCount: 15,
      currentPage: 3,
      zoom: 1.25,
      readerTheme: 'dark',
      protectImages: true,
      favorite: true,
      archived: false,
      tags: [{ id: 'tag-1', name: 'ML', color: '#bfdbfe', createdAt: NOW }],
      extractedText: 'Transformer architecture',
      ocrApplied: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(doc.readerTheme).toBe('dark');

    const badDoc = DocumentSchema.safeParse({
      ...doc,
      sha256: 'not-a-sha256',
      sizeBytes: MAX_PDF_BYTES + 1,
    });
    expect(badDoc.success).toBe(false);
    if (!badDoc.success) {
      expect(badDoc.error.issues.length).toBeGreaterThanOrEqual(2);
    }

    expect(
      UpdateDocumentSchema.parse({
        collectionId: null,
        currentPage: 5,
        zoom: 1.5,
        favorite: false,
      }).collectionId,
    ).toBeNull();
    expect(UpdateDocumentSchema.safeParse({ zoom: 20 }).success).toBe(false);

    const version = DocumentVersionSchema.parse({
      id: 'ver-1',
      documentId: 'doc-1',
      versionNumber: 1,
      sha256: SAMPLE_SHA256,
      sizeBytes: 1024,
      pageCount: 15,
      operation: 'upload',
      note: 'Initial upload',
      createdAt: NOW,
    });
    expect(version.versionNumber).toBe(1);
  });

  it('validates annotation schemas and normalized coordinates', () => {
    expect(AnnotationRectSchema.parse({ x: 0.1, y: 0.2, width: 0.5, height: 0.1 }).width).toBe(0.5);
    expect(AnnotationRectSchema.safeParse({ x: -0.1, y: 0, width: 0.5, height: 0.1 }).success).toBe(
      false,
    );
    expect(AnnotationRectSchema.safeParse({ x: 0, y: 0, width: 1.2, height: 0.1 }).success).toBe(
      false,
    );

    expect(AnnotationPointSchema.parse({ x: 0, y: 1 }).y).toBe(1);
    expect(AnnotationPointSchema.safeParse({ x: 1.5, y: 0.5 }).success).toBe(false);
    expect(AnnotationTypeSchema.parse('freehand')).toBe('freehand');

    const ann = AnnotationSchema.parse({
      id: 'ann-1',
      documentId: 'doc-1',
      pageNumber: 2,
      type: 'highlight',
      color: '#fef08a',
      rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.05 },
      content: 'Key insight',
      author: 'Jorge',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(ann.type).toBe('highlight');

    const createAnn = CreateAnnotationSchema.parse({
      pageNumber: 1,
      type: 'sticky',
      content: 'Review section',
    });
    expect(createAnn.color).toBe(ANNOTATION_COLORS[0]);

    expect(UpdateAnnotationSchema.parse({ content: 'Updated note' }).content).toBe('Updated note');
    expect(UpdateAnnotationSchema.safeParse({ color: 'red' }).success).toBe(false);
  });

  it('validates note, bidirectional link, and share link schemas', () => {
    const link = PdfBidirectionalLinkSchema.parse({
      raw: '[[pdf:doc-1#p=2|Sec 1]]',
      documentId: 'doc-1',
      page: 2,
      label: 'Sec 1',
    });

    const note = NoteSchema.parse({
      id: 'note-1',
      documentId: 'doc-1',
      title: 'Reading Summary',
      markdown: 'Ref [[pdf:doc-1#p=2|Sec 1]]',
      links: [link],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(note.links).toHaveLength(1);

    expect(CreateNoteSchema.parse({ title: 'Draft' }).markdown).toBe('');
    expect(UpdateNoteSchema.parse({ documentId: null, title: 'Standalone' }).documentId).toBeNull();

    const share = ShareLinkSchema.parse({
      id: 'share-1',
      documentId: 'doc-1',
      token: 'tok_1234567890abcdef',
      title: 'Public Review',
      allowAnnotations: true,
      allowDownload: false,
      createdAt: NOW,
    });
    expect(share.allowDownload).toBe(false);
    expect(ShareLinkSchema.safeParse({ ...share, token: 'short' }).success).toBe(false);

    const createShare = CreateShareLinkSchema.parse({});
    expect(createShare.allowAnnotations).toBe(false);
    expect(createShare.allowDownload).toBe(true);
  });

  it('validates all workbench DTO and result schemas', () => {
    expect(PageStudioOperationSchema.parse({ page: 1, rotation: 90 }).rotation).toBe(90);
    expect(PageStudioOperationSchema.safeParse({ page: 1, rotation: 45 }).success).toBe(false);
    expect(
      PageStudioApplySchema.parse({
        operations: [{ page: 2 }, { page: 1, rotation: 180 }],
        note: 'Swap first two pages',
      }).operations,
    ).toHaveLength(2);
    expect(PageStudioApplySchema.safeParse({ operations: [] }).success).toBe(false);

    expect(SplitPdfSchema.parse({ range: '1-3, 5', title: 'Part 1' }).range).toBe('1-3, 5');
    expect(MergePdfsSchema.parse({ documentIds: ['d1', 'd2'] }).documentIds).toHaveLength(2);
    expect(MergePdfsSchema.safeParse({ documentIds: ['only-one'] }).success).toBe(false);

    expect(
      WatermarkSchema.parse({
        text: 'DRAFT',
        opacity: 0.3,
        fontSize: 40,
        angle: -45,
        color: '#ff0000',
      }).angle,
    ).toBe(-45);
    expect(WatermarkSchema.safeParse({ text: 'DRAFT', opacity: 2 }).success).toBe(false);

    expect(
      PageNumbersSchema.parse({ position: 'top-right', startFrom: 2, fontSize: 12, prefix: 'p.' })
        .position,
    ).toBe('top-right');
    expect(PageNumbersSchema.safeParse({ position: 'center' }).success).toBe(false);

    expect(
      SignPdfSchema.parse({ signerName: 'Ada', reason: 'Approved', pageNumber: 1 }).signerName,
    ).toBe('Ada');
    expect(
      RedactPdfSchema.parse({
        pageNumber: 1,
        rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.05 },
        label: 'REDACTED',
      }).label,
    ).toBe('REDACTED');
    expect(CompressPdfSchema.parse({ useObjectStreams: true }).useObjectStreams).toBe(true);
    expect(DiffPdfsSchema.parse({ targetDocumentId: 'doc-2' }).targetDocumentId).toBe('doc-2');

    expect(
      DiffResultSchema.parse({
        leftPageCount: 2,
        rightPageCount: 2,
        addedLines: 1,
        removedLines: 1,
        unchangedLines: 3,
        hunks: [
          { type: 'unchanged', value: 'Line 1\n' },
          { type: 'removed', value: 'Old\n' },
          { type: 'added', value: 'New\n' },
        ],
      }).hunks,
    ).toHaveLength(3);

    expect(
      OcrResultSchema.parse({
        pages: [{ pageNumber: 1, text: 'Hello', confidence: 95.5 }],
        fullText: 'Hello',
        language: 'eng',
        engine: 'pdfjs',
      }).engine,
    ).toBe('pdfjs');

    expect(
      SearchResultSchema.parse({
        documentId: 'doc-1',
        title: 'Report',
        snippet: 'matched <mark>term</mark>',
        rank: -1.25,
        pageCount: 4,
        updatedAt: NOW,
      }).documentId,
    ).toBe('doc-1');
  });
});
