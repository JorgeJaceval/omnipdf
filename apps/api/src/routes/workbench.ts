import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  addPageNumbers,
  addWatermark,
  compressPdf,
  diffPdfs,
  extractOrOcrPdf,
  imagesToPdf,
  mergePdfs,
  redactPdf,
  reorderAndRotatePages,
  signPdf,
  splitPdf,
  type ImageToPdfInput,
} from '@omnipdf/pdf-engine';
import {
  CompressPdfSchema,
  DiffPdfsSchema,
  MAX_PDF_BYTES,
  MergePdfsSchema,
  PageNumbersSchema,
  PageStudioApplySchema,
  RedactPdfSchema,
  SignPdfSchema,
  SplitPdfSchema,
  WatermarkSchema,
} from '@omnipdf/shared';
import { upsertDocumentFts, withTransaction } from '../db.js';
import { ApiError, asyncHandler, badRequest, parseSchema, toBadRequest } from '../errors.js';
import { sanitizeFilename } from '../mappers.js';
import {
  commitDocumentMutation,
  createDocumentFromPdf,
  ensureWorkspaceExists,
  readDocumentBytes,
  requireDocumentById,
  type AppContext,
} from '../services/documents.js';
import { getParam } from './helpers.js';

const OcrRequestSchema = z.object({
  language: z.string().trim().min(1).max(32).optional(),
});

function resolveImageMimeType(mimetype: string): 'image/png' | 'image/jpeg' {
  const normalized = mimetype.trim().toLowerCase();
  if (normalized === 'image/png') {
    return 'image/png';
  }
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return 'image/jpeg';
  }
  throw badRequest(`Unsupported image MIME type "${mimetype}"; expected image/png or image/jpeg`);
}

export function createWorkbenchRouter(ctx: AppContext): Router {
  const router = Router();
  const uploadImages = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 20 },
  });

  // Page Studio: reorder / rotate / duplicate / delete pages
  router.post(
    '/documents/:id/pages/studio',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(PageStudioApplySchema, req.body);
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let nextBytes: Uint8Array;
      try {
        nextBytes = await reorderAndRotatePages(currentBytes, input.operations);
      } catch (error) {
        throw toBadRequest(error, 'Failed to apply Page Studio operations');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: nextBytes,
        operation: 'page-studio',
        note: input.note ?? `Applied ${input.operations.length} page studio operation(s)`,
      });

      res.json({ document, version });
    }),
  );

  // Split pages into a new document
  router.post(
    '/documents/:id/workbench/split',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const source = requireDocumentById(ctx.db, id);
      const input = parseSchema(SplitPdfSchema, req.body);
      const sourceBytes = readDocumentBytes(ctx, source.sha256);

      let splitBytes: Uint8Array;
      try {
        splitBytes = await splitPdf(sourceBytes, input.range);
      } catch (error) {
        throw toBadRequest(error, 'Failed to split PDF');
      }

      const title = (input.title ?? `${source.title} (pages ${input.range})`).slice(0, 255);
      const document = await createDocumentFromPdf(ctx, {
        bytes: splitBytes,
        originalFilename: sanitizeFilename(`${title}.pdf`),
        title,
        workspaceId: source.workspaceId,
        ...(source.collectionId !== undefined ? { collectionId: source.collectionId } : {}),
        operation: 'split',
        note: `Split pages "${input.range}" from ${source.id}`,
      });

      res.status(201).json({ document });
    }),
  );

  // Merge multiple documents into a new document
  router.post(
    '/workbench/merge',
    asyncHandler(async (req, res) => {
      const input = parseSchema(MergePdfsSchema, req.body);

      const docs = input.documentIds.map((docId) => requireDocumentById(ctx.db, docId));
      const firstDoc = docs[0];
      if (!firstDoc) {
        throw badRequest('At least two documents are required to merge');
      }

      const targetWorkspaceId = input.workspaceId ?? firstDoc.workspaceId;
      ensureWorkspaceExists(ctx.db, targetWorkspaceId);

      const buffers = docs.map((doc) => readDocumentBytes(ctx, doc.sha256));

      let mergedBytes: Uint8Array;
      try {
        mergedBytes = await mergePdfs(buffers);
      } catch (error) {
        throw toBadRequest(error, 'Failed to merge PDF documents');
      }

      const title = (input.title ?? `Merged (${docs.length} documents)`).slice(0, 255);
      const document = await createDocumentFromPdf(ctx, {
        bytes: mergedBytes,
        originalFilename: sanitizeFilename(`${title}.pdf`),
        title,
        workspaceId: targetWorkspaceId,
        operation: 'merge',
        note: `Merged ${docs.length} documents`,
      });

      res.status(201).json({ document });
    }),
  );

  // Convert uploaded PNG/JPEG images to a new PDF document
  router.post(
    '/workbench/images-to-pdf',
    uploadImages.array('files', 20),
    asyncHandler(async (req, res) => {
      const files = Array.isArray(req.files) ? req.files : [];
      if (files.length === 0) {
        throw badRequest('At least one PNG or JPEG image is required in multipart field "files"');
      }

      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      if (totalBytes > MAX_PDF_BYTES) {
        throw new ApiError(413, 'Total uploaded images size exceeds maximum allowed limit');
      }

      const imageInputs: ImageToPdfInput[] = files.map((file) => ({
        bytes: new Uint8Array(file.buffer.buffer, file.buffer.byteOffset, file.buffer.byteLength),
        mimeType: resolveImageMimeType(file.mimetype),
      }));

      let pdfBytes: Uint8Array;
      try {
        pdfBytes = await imagesToPdf(imageInputs);
      } catch (error) {
        throw toBadRequest(error, 'Failed to convert images to PDF');
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
      const title = (rawTitle.length > 0 ? rawTitle : 'Images PDF').slice(0, 255);
      const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : undefined;

      const document = await createDocumentFromPdf(ctx, {
        bytes: pdfBytes,
        originalFilename: sanitizeFilename(`${title}.pdf`),
        title,
        ...(workspaceId !== undefined ? { workspaceId } : {}),
        operation: 'images-to-pdf',
        note: `Created from ${files.length} image(s)`,
      });

      res.status(201).json({ document });
    }),
  );

  // Apply watermark
  router.post(
    '/documents/:id/workbench/watermark',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(WatermarkSchema, req.body);
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let nextBytes: Uint8Array;
      try {
        nextBytes = await addWatermark(currentBytes, input);
      } catch (error) {
        throw toBadRequest(error, 'Failed to apply watermark');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: nextBytes,
        operation: 'watermark',
        note: `Watermark: ${input.text}`.slice(0, 500),
      });

      res.json({ document, version });
    }),
  );

  // Stamp page numbers
  router.post(
    '/documents/:id/workbench/page-numbers',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(PageNumbersSchema, req.body ?? {});
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let nextBytes: Uint8Array;
      try {
        nextBytes = await addPageNumbers(currentBytes, input);
      } catch (error) {
        throw toBadRequest(error, 'Failed to add page numbers');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: nextBytes,
        operation: 'page-numbers',
        note: `Page numbers (${input.position ?? 'bottom-center'})`,
      });

      res.json({ document, version });
    }),
  );

  // Sign PDF visually
  router.post(
    '/documents/:id/workbench/sign',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(SignPdfSchema, req.body);
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let nextBytes: Uint8Array;
      try {
        nextBytes = await signPdf(currentBytes, input);
      } catch (error) {
        throw toBadRequest(error, 'Failed to sign PDF');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: nextBytes,
        operation: 'sign',
        note: `Signed by ${input.signerName}`.slice(0, 500),
      });

      res.json({ document, version });
    }),
  );

  // Redact area on PDF page
  router.post(
    '/documents/:id/workbench/redact',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(RedactPdfSchema, req.body);
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let nextBytes: Uint8Array;
      try {
        nextBytes = await redactPdf(currentBytes, input);
      } catch (error) {
        throw toBadRequest(error, 'Failed to redact PDF');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: nextBytes,
        operation: 'redact',
        note: `Redacted page ${input.pageNumber}`,
      });

      res.json({ document, version });
    }),
  );

  // Compress PDF
  router.post(
    '/documents/:id/workbench/compress',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(CompressPdfSchema, req.body ?? {});
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let compressed;
      try {
        compressed = await compressPdf(currentBytes, input);
      } catch (error) {
        throw toBadRequest(error, 'Failed to compress PDF');
      }

      const { document, version } = await commitDocumentMutation(ctx, {
        documentId: doc.id,
        bytes: compressed.bytes,
        operation: 'compress',
        note: `Compressed (${compressed.originalBytes} -> ${compressed.compressedBytes} bytes)`,
      });

      res.json({
        document,
        version,
        stats: {
          originalBytes: compressed.originalBytes,
          compressedBytes: compressed.compressedBytes,
          savedBytes: compressed.savedBytes,
        },
      });
    }),
  );

  // Diff two PDFs
  router.post(
    '/documents/:id/workbench/diff',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const leftDoc = requireDocumentById(ctx.db, id);
      const input = parseSchema(DiffPdfsSchema, req.body);
      const rightDoc = requireDocumentById(ctx.db, input.targetDocumentId);

      const leftBytes = readDocumentBytes(ctx, leftDoc.sha256);
      const rightBytes = readDocumentBytes(ctx, rightDoc.sha256);

      let diff;
      try {
        diff = await diffPdfs(leftBytes, rightBytes);
      } catch (error) {
        throw toBadRequest(error, 'Failed to diff PDF documents');
      }

      res.json({ diff });
    }),
  );

  // OCR / text extraction + FTS5 reindex
  router.post(
    '/documents/:id/workbench/ocr',
    asyncHandler(async (req, res) => {
      const id = getParam(req, 'id');
      const doc = requireDocumentById(ctx.db, id);
      const input = parseSchema(OcrRequestSchema, req.body ?? {});
      const currentBytes = readDocumentBytes(ctx, doc.sha256);

      let ocr;
      try {
        ocr = await extractOrOcrPdf(currentBytes, {
          ...(input.language !== undefined ? { language: input.language } : {}),
          ...(ctx.ocrRecognizer !== undefined ? { recognizer: ctx.ocrRecognizer } : {}),
        });
      } catch (error) {
        throw toBadRequest(error, 'Failed to run OCR on PDF');
      }

      const now = new Date().toISOString();
      withTransaction(ctx.db, () => {
        ctx.db
          .prepare(
            'UPDATE documents SET extracted_text = ?, ocr_applied = 1, updated_at = ? WHERE id = ?',
          )
          .run(ocr.fullText, now, doc.id);
        upsertDocumentFts(ctx.db, doc.id, doc.title, ocr.fullText);
      });

      const document = requireDocumentById(ctx.db, doc.id);
      res.json({ ocr, document });
    }),
  );

  return router;
}
