import { z } from 'zod';
import {
  ANNOTATION_COLORS,
  ANNOTATION_TYPES,
  MAX_PAGES_LIMIT,
  MAX_PDF_BYTES,
  READER_THEMES,
} from './constants.js';

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex value');

export const ReaderThemeSchema = z.enum(READER_THEMES);
export type ReaderTheme = z.infer<typeof ReaderThemeSchema>;

export const WorkspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  createdAt: z.string().min(1),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
});
export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;

export const CollectionSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  parentId: z.string().min(1).optional(),
  createdAt: z.string().min(1),
});
export type Collection = z.infer<typeof CollectionSchema>;

export const CreateCollectionSchema = z.object({
  workspaceId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  parentId: z.string().min(1).optional(),
});
export type CreateCollectionInput = z.infer<typeof CreateCollectionSchema>;

export const TagSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(64),
  color: HexColorSchema,
  createdAt: z.string().min(1),
});
export type Tag = z.infer<typeof TagSchema>;

export const CreateTagSchema = z.object({
  name: z.string().trim().min(1).max(64),
  color: HexColorSchema.default(ANNOTATION_COLORS[0]),
});
export type CreateTagInput = z.input<typeof CreateTagSchema>;

export const DocumentSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  collectionId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(255),
  originalFilename: z.string().min(1).max(255),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/, 'sha256 must be a 64-character hex string'),
  sizeBytes: z.number().int().min(1).max(MAX_PDF_BYTES),
  pageCount: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  currentPage: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  zoom: z.number().min(0.25).max(5),
  readerTheme: ReaderThemeSchema,
  protectImages: z.boolean(),
  favorite: z.boolean(),
  archived: z.boolean(),
  tags: z.array(TagSchema),
  extractedText: z.string().optional(),
  ocrApplied: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Document = z.infer<typeof DocumentSchema>;

export const UpdateDocumentSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  workspaceId: z.string().min(1).optional(),
  collectionId: z.string().min(1).nullable().optional(),
  currentPage: z.number().int().min(1).max(MAX_PAGES_LIMIT).optional(),
  zoom: z.number().min(0.25).max(5).optional(),
  readerTheme: ReaderThemeSchema.optional(),
  protectImages: z.boolean().optional(),
  favorite: z.boolean().optional(),
  archived: z.boolean().optional(),
  tagIds: z.array(z.string().min(1)).optional(),
});
export type UpdateDocumentInput = z.infer<typeof UpdateDocumentSchema>;

export const DocumentVersionSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  versionNumber: z.number().int().min(1),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/, 'sha256 must be a 64-character hex string'),
  sizeBytes: z.number().int().min(1).max(MAX_PDF_BYTES),
  pageCount: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  operation: z.string().min(1).max(120),
  note: z.string().max(500).optional(),
  createdAt: z.string().min(1),
});
export type DocumentVersion = z.infer<typeof DocumentVersionSchema>;

export const AnnotationRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});
export type AnnotationRect = z.infer<typeof AnnotationRectSchema>;

export const AnnotationPointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export type AnnotationPoint = z.infer<typeof AnnotationPointSchema>;

export const AnnotationTypeSchema = z.enum(ANNOTATION_TYPES);
export type AnnotationType = z.infer<typeof AnnotationTypeSchema>;

export const AnnotationSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  pageNumber: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  type: AnnotationTypeSchema,
  color: HexColorSchema,
  rect: AnnotationRectSchema.optional(),
  points: z.array(AnnotationPointSchema).optional(),
  content: z.string().max(10_000).optional(),
  author: z.string().trim().min(1).max(120).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Annotation = z.infer<typeof AnnotationSchema>;

export const CreateAnnotationSchema = z.object({
  documentId: z.string().min(1).optional(),
  pageNumber: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  type: AnnotationTypeSchema,
  color: HexColorSchema.default(ANNOTATION_COLORS[0]),
  rect: AnnotationRectSchema.optional(),
  points: z.array(AnnotationPointSchema).optional(),
  content: z.string().max(10_000).optional(),
  author: z.string().trim().min(1).max(120).optional(),
});
export type CreateAnnotationInput = z.input<typeof CreateAnnotationSchema>;

export const UpdateAnnotationSchema = z.object({
  color: HexColorSchema.optional(),
  rect: AnnotationRectSchema.optional(),
  points: z.array(AnnotationPointSchema).optional(),
  content: z.string().max(10_000).optional(),
  author: z.string().trim().min(1).max(120).optional(),
});
export type UpdateAnnotationInput = z.infer<typeof UpdateAnnotationSchema>;

export const PdfBidirectionalLinkSchema = z.object({
  raw: z.string().min(1),
  documentId: z.string().min(1),
  page: z.number().int().min(1).max(MAX_PAGES_LIMIT).optional(),
  label: z.string().min(1).optional(),
});
export type PdfBidirectionalLink = z.infer<typeof PdfBidirectionalLinkSchema>;

export const NoteSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(200),
  markdown: z.string().max(200_000),
  links: z.array(PdfBidirectionalLinkSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Note = z.infer<typeof NoteSchema>;

export const CreateNoteSchema = z.object({
  documentId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(200),
  markdown: z.string().max(200_000).default(''),
});
export type CreateNoteInput = z.input<typeof CreateNoteSchema>;

export const UpdateNoteSchema = z.object({
  documentId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  markdown: z.string().max(200_000).optional(),
});
export type UpdateNoteInput = z.infer<typeof UpdateNoteSchema>;

export const ShareLinkSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  token: z.string().min(8).max(128),
  title: z.string().trim().min(1).max(200).optional(),
  expiresAt: z.string().min(1).optional(),
  revokedAt: z.string().min(1).optional(),
  allowAnnotations: z.boolean(),
  allowDownload: z.boolean(),
  createdAt: z.string().min(1),
});
export type ShareLink = z.infer<typeof ShareLinkSchema>;

export const CreateShareLinkSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  expiresAt: z.string().min(1).optional(),
  allowAnnotations: z.boolean().default(false),
  allowDownload: z.boolean().default(true),
});
export type CreateShareLinkInput = z.input<typeof CreateShareLinkSchema>;

export const PageStudioOperationSchema = z.object({
  page: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
});
export type PageStudioOperation = z.infer<typeof PageStudioOperationSchema>;

export const PageStudioApplySchema = z.object({
  operations: z.array(PageStudioOperationSchema).min(1).max(MAX_PAGES_LIMIT),
  note: z.string().max(500).optional(),
});
export type PageStudioApplyInput = z.infer<typeof PageStudioApplySchema>;

export const SplitPdfSchema = z.object({
  range: z.string().trim().min(1).max(1000),
  title: z.string().trim().min(1).max(255).optional(),
});
export type SplitPdfInput = z.infer<typeof SplitPdfSchema>;

export const MergePdfsSchema = z.object({
  documentIds: z.array(z.string().min(1)).min(2).max(100),
  title: z.string().trim().min(1).max(255).optional(),
  workspaceId: z.string().min(1).optional(),
});
export type MergePdfsInput = z.infer<typeof MergePdfsSchema>;

export const WatermarkSchema = z.object({
  text: z.string().trim().min(1).max(200),
  opacity: z.number().min(0.05).max(1).optional(),
  fontSize: z.number().min(8).max(144).optional(),
  angle: z.number().min(-180).max(180).optional(),
  color: HexColorSchema.optional(),
});
export type WatermarkInput = z.infer<typeof WatermarkSchema>;

export const PageNumbersSchema = z.object({
  position: z.enum(['bottom-center', 'bottom-right', 'top-right']).optional(),
  startFrom: z.number().int().min(1).max(MAX_PAGES_LIMIT).optional(),
  fontSize: z.number().min(6).max(48).optional(),
  prefix: z.string().max(32).optional(),
});
export type PageNumbersInput = z.infer<typeof PageNumbersSchema>;

export const SignPdfSchema = z.object({
  signerName: z.string().trim().min(1).max(120),
  reason: z.string().trim().max(250).optional(),
  pageNumber: z.number().int().min(1).max(MAX_PAGES_LIMIT).optional(),
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
});
export type SignPdfInput = z.infer<typeof SignPdfSchema>;

export const RedactPdfSchema = z.object({
  pageNumber: z.number().int().min(1).max(MAX_PAGES_LIMIT),
  rect: AnnotationRectSchema,
  label: z.string().trim().max(64).optional(),
});
export type RedactPdfInput = z.infer<typeof RedactPdfSchema>;

export const CompressPdfSchema = z.object({
  useObjectStreams: z.boolean().optional(),
});
export type CompressPdfInput = z.infer<typeof CompressPdfSchema>;

export const DiffPdfsSchema = z.object({
  targetDocumentId: z.string().min(1),
});
export type DiffPdfsInput = z.infer<typeof DiffPdfsSchema>;

export const DiffHunkSchema = z.object({
  type: z.enum(['added', 'removed', 'unchanged']),
  value: z.string(),
});
export type DiffHunk = z.infer<typeof DiffHunkSchema>;

export const DiffResultSchema = z.object({
  leftPageCount: z.number().int().min(0),
  rightPageCount: z.number().int().min(0),
  addedLines: z.number().int().min(0),
  removedLines: z.number().int().min(0),
  unchangedLines: z.number().int().min(0),
  hunks: z.array(DiffHunkSchema),
});
export type DiffResult = z.infer<typeof DiffResultSchema>;

export const OcrPageResultSchema = z.object({
  pageNumber: z.number().int().min(1),
  text: z.string(),
  confidence: z.number().min(0).max(100),
});
export type OcrPageResult = z.infer<typeof OcrPageResultSchema>;

export const OcrResultSchema = z.object({
  pages: z.array(OcrPageResultSchema),
  fullText: z.string(),
  language: z.string().min(1),
  engine: z.string().min(1),
});
export type OcrResult = z.infer<typeof OcrResultSchema>;

export const SearchResultSchema = z.object({
  documentId: z.string().min(1),
  title: z.string(),
  snippet: z.string(),
  rank: z.number(),
  pageCount: z.number().int().min(1),
  updatedAt: z.string().min(1),
});
export type SearchResult = z.infer<typeof SearchResultSchema>;

function emptyStringToUndefined(value: unknown): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value === 'string' && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

const OptionalTrimmedString = (maxLength: number) =>
  z.preprocess(emptyStringToUndefined, z.string().trim().min(1).max(maxLength).optional());

const OptionalUrlString = z.preprocess(
  emptyStringToUndefined,
  z.string().trim().url().max(4096).optional(),
);

export const OpenAiFileRefSchema = z.object({
  name: OptionalTrimmedString(255),
  id: OptionalTrimmedString(255),
  mime_type: OptionalTrimmedString(120),
  download_link: z.string().trim().url().max(4096),
});
export type OpenAiFileRef = z.infer<typeof OpenAiFileRefSchema>;

export const ChatGptUploadSchema = z
  .object({
    openaiFileIdRefs: z.array(OpenAiFileRefSchema).max(10).optional(),
    pdfUrl: OptionalUrlString,
    pdfBase64: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().min(16).max(20_000_000).optional(),
    ),
    markdown: z.preprocess(emptyStringToUndefined, z.string().min(1).max(500_000).optional()),
    text: z.preprocess(emptyStringToUndefined, z.string().min(1).max(500_000).optional()),
    title: OptionalTrimmedString(255),
    filename: OptionalTrimmedString(255),
    workspaceId: OptionalTrimmedString(120),
    workspaceName: OptionalTrimmedString(120),
    collectionId: OptionalTrimmedString(120),
    collectionName: OptionalTrimmedString(120),
    tagNames: z.array(z.string().trim().min(1).max(64)).max(15).optional(),
    createShareLink: z.boolean().optional(),
    mobileOptimized: z.boolean().optional(),
  })
  .refine(
    (data) =>
      Boolean(data.openaiFileIdRefs && data.openaiFileIdRefs.length > 0) ||
      Boolean(data.pdfUrl) ||
      Boolean(data.pdfBase64) ||
      Boolean(data.markdown) ||
      Boolean(data.text),
    {
      message:
        'Provide at least one upload source: openaiFileIdRefs, pdfUrl, pdfBase64, markdown, or text',
    },
  );
export type ChatGptUploadInput = z.input<typeof ChatGptUploadSchema>;
export type ChatGptUploadParsed = z.infer<typeof ChatGptUploadSchema>;
