import { createPdfFromMarkdown } from '@omnipdf/pdf-engine';
import { MAX_PDF_BYTES, type ChatGptUploadParsed, type Document } from '@omnipdf/shared';
import { badRequest, toBadRequest } from '../errors.js';
import {
  attachTagsByNames,
  createDocumentFromPdf,
  createShareLinkRecord,
  requireDocumentById,
  resolveOrCreateCollectionId,
  resolveOrCreateWorkspaceId,
  type AppContext,
} from './documents.js';
import { fetchRemotePdfBytes } from './remoteFetch.js';

export interface ChatGptIngestResult {
  document: Document;
  documents: Document[];
  readerUrl: string;
  mobileReaderUrl: string;
  shareUrl?: string;
}

function decodeBase64Pdf(rawBase64: string): Uint8Array {
  const stripped = rawBase64
    .trim()
    .replace(/^data:application\/pdf(?:;[^;,]+)*;base64,/i, '')
    .replace(/\s+/g, '');

  if (
    stripped.length === 0 ||
    stripped.length % 4 === 1 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(stripped)
  ) {
    throw badRequest('Invalid pdfBase64 payload');
  }

  const bytes = Buffer.from(stripped, 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) {
    throw badRequest(`Decoded PDF size must be between 1 and ${MAX_PDF_BYTES} bytes`);
  }
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function deriveFilenameFromTitle(title: string | undefined, fallback: string): string {
  if (!title || title.trim().length === 0) {
    return fallback;
  }
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug.length > 0 ? `${slug}.pdf` : fallback;
}

export async function ingestFromChatGptPayload(
  ctx: AppContext,
  input: ChatGptUploadParsed,
  publicOrigin: string,
): Promise<ChatGptIngestResult> {
  const workspaceId = resolveOrCreateWorkspaceId(ctx.db, input.workspaceId, input.workspaceName);
  const collectionId = resolveOrCreateCollectionId(
    ctx.db,
    workspaceId,
    input.collectionId,
    input.collectionName,
  );
  const fetcher = ctx.remotePdfFetcher ?? fetchRemotePdfBytes;

  const createdDocs: Document[] = [];

  const finalizeDocument = (doc: Document): Document => {
    if (input.tagNames && input.tagNames.length > 0) {
      attachTagsByNames(ctx.db, doc.id, input.tagNames);
      return requireDocumentById(ctx.db, doc.id);
    }
    return doc;
  };

  if (input.openaiFileIdRefs && input.openaiFileIdRefs.length > 0) {
    for (let idx = 0; idx < input.openaiFileIdRefs.length; idx += 1) {
      const ref = input.openaiFileIdRefs[idx];
      if (!ref) continue;
      let fetched;
      try {
        fetched = await fetcher(ref.download_link, { maxBytes: MAX_PDF_BYTES });
      } catch (err) {
        throw toBadRequest(err, 'Failed to download ChatGPT file reference');
      }
      const docTitle =
        input.openaiFileIdRefs.length === 1
          ? input.title
          : input.title
            ? `${input.title} (${idx + 1})`
            : undefined;
      const doc = await createDocumentFromPdf(ctx, {
        bytes: fetched.bytes,
        originalFilename:
          input.filename ?? ref.name ?? fetched.filename ?? `chatgpt-upload-${idx + 1}.pdf`,
        ...(docTitle !== undefined ? { title: docTitle } : {}),
        workspaceId,
        ...(collectionId !== undefined ? { collectionId } : {}),
        operation: 'chatgpt-file',
        note: ref.id ? `Uploaded from ChatGPT file ${ref.id}` : 'Uploaded from ChatGPT',
      });
      createdDocs.push(finalizeDocument(doc));
    }
  } else if (input.pdfUrl) {
    let fetched;
    try {
      fetched = await fetcher(input.pdfUrl, { maxBytes: MAX_PDF_BYTES });
    } catch (err) {
      throw toBadRequest(err, 'Failed to download PDF from pdfUrl');
    }
    const doc = await createDocumentFromPdf(ctx, {
      bytes: fetched.bytes,
      originalFilename: input.filename ?? fetched.filename ?? 'chatgpt-remote.pdf',
      ...(input.title !== undefined ? { title: input.title } : {}),
      workspaceId,
      ...(collectionId !== undefined ? { collectionId } : {}),
      operation: 'chatgpt-url',
      note: 'Uploaded from URL via ChatGPT',
    });
    createdDocs.push(finalizeDocument(doc));
  } else if (input.pdfBase64) {
    const bytes = decodeBase64Pdf(input.pdfBase64);
    const doc = await createDocumentFromPdf(ctx, {
      bytes,
      originalFilename:
        input.filename ?? deriveFilenameFromTitle(input.title, 'chatgpt-upload.pdf'),
      ...(input.title !== undefined ? { title: input.title } : {}),
      workspaceId,
      ...(collectionId !== undefined ? { collectionId } : {}),
      operation: 'chatgpt-base64',
      note: 'Uploaded as Base64 via ChatGPT',
    });
    createdDocs.push(finalizeDocument(doc));
  } else {
    const content = input.markdown ?? input.text ?? '';
    const effectiveTitle = input.title ?? 'Lectura enviada desde ChatGPT';
    const pdfBytes = await createPdfFromMarkdown(content, {
      title: effectiveTitle,
      author: 'ChatGPT -> OmniPDF',
      mobileFriendly: input.mobileOptimized ?? true,
    });
    const doc = await createDocumentFromPdf(ctx, {
      bytes: pdfBytes,
      originalFilename:
        input.filename ?? deriveFilenameFromTitle(effectiveTitle, 'chatgpt-reading.pdf'),
      title: effectiveTitle,
      workspaceId,
      ...(collectionId !== undefined ? { collectionId } : {}),
      operation: 'chatgpt-markdown',
      note: 'Generated mobile-friendly PDF from ChatGPT content',
    });
    createdDocs.push(finalizeDocument(doc));
  }

  const primary = createdDocs[0];
  if (!primary) {
    throw badRequest('No PDF document could be created from the provided payload');
  }

  let shareUrl: string | undefined;
  if (input.createShareLink) {
    const share = createShareLinkRecord(ctx.db, {
      documentId: primary.id,
      title: primary.title,
      allowAnnotations: false,
      allowDownload: true,
    });
    shareUrl = `${publicOrigin}/share/${encodeURIComponent(share.token)}`;
  }

  return {
    document: primary,
    documents: createdDocs,
    readerUrl: `${publicOrigin}/?doc=${encodeURIComponent(primary.id)}`,
    mobileReaderUrl: `${publicOrigin}/?doc=${encodeURIComponent(primary.id)}&mode=reflow`,
    ...(shareUrl !== undefined ? { shareUrl } : {}),
  };
}
