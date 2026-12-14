import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { DocumentSchema, DocumentVersionSchema, SearchResultSchema } from '@omnipdf/shared';
import { createBlobStorage } from '../../src/storage.js';
import { createTestApp, uploadTestPdf, type TestAppContext } from './helpers.js';

describe('@omnipdf/api documents, FTS5 search, versions, and blob ref-counting', () => {
  let ctx: TestAppContext;

  beforeEach(() => {
    ctx = createTestApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('uploads PDFs, rejects invalid files, sanitizes Content-Disposition, and filters documents', async () => {
    const wsRes = await request(ctx.app).get('/api/workspaces');
    const wsId = wsRes.body.workspaces[0].id as string;

    const colRes = await request(ctx.app)
      .post('/api/collections')
      .send({ workspaceId: wsId, name: 'Physics' });
    const colId = colRes.body.collection.id as string;

    const tagRes = await request(ctx.app)
      .post('/api/tags')
      .send({ name: 'Quantum', color: '#bbf7d0' });
    const tagId = tagRes.body.tag.id as string;

    // Reject missing file
    const missingFileRes = await request(ctx.app).post('/api/documents');
    expect(missingFileRes.status).toBe(400);

    // Reject fake non-PDF buffer
    const fakePdfRes = await request(ctx.app)
      .post('/api/documents')
      .attach('file', Buffer.from('not a real pdf payload'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(fakePdfRes.status).toBe(400);

    // Upload valid PDF with hazardous filename characters
    const pdfBytes = await createSamplePdf([
      'Quantum entanglement and superconductivity research notes.',
      'Second page discusses photon interference experiments.',
    ]);

    const uploadRes = await uploadTestPdf(ctx.app, pdfBytes, {
      filename: 'evil"..\r\n/../../quantum-report.pdf',
      title: 'Quantum Report',
      workspaceId: wsId,
      collectionId: colId,
    });
    expect(uploadRes.status).toBe(201);
    const doc = DocumentSchema.parse(uploadRes.body.document);
    expect(doc.pageCount).toBe(2);
    expect(doc.title).toBe('Quantum Report');
    expect(doc.collectionId).toBe(colId);

    // Verify blob exists on disk
    const blobPath = path.join(ctx.dataDir, 'blobs', `${doc.sha256}.pdf`);
    expect(fs.existsSync(blobPath)).toBe(true);

    // Verify file streaming & sanitized Content-Disposition
    const inlineRes = await request(ctx.app).get(`/api/documents/${doc.id}/file`);
    expect(inlineRes.status).toBe(200);
    expect(inlineRes.headers['content-type']).toContain('application/pdf');
    expect(inlineRes.headers['content-disposition']).toMatch(/^inline; filename="[^"\r\n/\\]+"$/);

    const downloadRes = await request(ctx.app).get(`/api/documents/${doc.id}/file?download=1`);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['content-disposition']).toMatch(
      /^attachment; filename="[^"\r\n/\\]+"$/,
    );

    // Verify text extraction endpoint
    const textRes = await request(ctx.app).get(`/api/documents/${doc.id}/text`);
    expect(textRes.status).toBe(200);
    expect(textRes.body.pages).toHaveLength(2);
    expect(textRes.body.fullText).toContain('superconductivity');

    // Update metadata and tags
    const patchRes = await request(ctx.app)
      .patch(`/api/documents/${doc.id}`)
      .send({
        title: 'Updated Quantum Paper',
        favorite: true,
        readerTheme: 'sepia',
        zoom: 1.5,
        currentPage: 2,
        protectImages: true,
        tagIds: [tagId],
      });
    expect(patchRes.status).toBe(200);
    const updated = DocumentSchema.parse(patchRes.body.document);
    expect(updated.title).toBe('Updated Quantum Paper');
    expect(updated.favorite).toBe(true);
    expect(updated.readerTheme).toBe('sepia');
    expect(updated.tags).toHaveLength(1);
    expect(updated.tags[0]?.id).toBe(tagId);

    // Detail endpoint
    const detailRes = await request(ctx.app).get(`/api/documents/${doc.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.versions).toHaveLength(1);
    expect(detailRes.body.annotationsCount).toBe(0);
    expect(detailRes.body.notesCount).toBe(0);

    // Filtering by tag, favorite, collection, q, empty q, and operator-only q
    const byTag = await request(ctx.app).get(
      `/api/documents?workspaceId=${wsId}&collectionId=${colId}&tagId=${tagId}&favorite=true&archived=false&q=superconductivity`,
    );
    expect(byTag.status).toBe(200);
    expect(byTag.body.total).toBe(1);

    const emptyQ = await request(ctx.app).get('/api/documents?q=');
    expect(emptyQ.status).toBe(200);
    expect(emptyQ.body.total).toBe(1);

    // Operator-only / punctuation-only FTS query MUST NOT throw SQLite MATCH '' error
    const punctuationDocs = await request(ctx.app).get('/api/documents?q=AND%20OR%20!!!');
    expect(punctuationDocs.status).toBe(200);
    expect(punctuationDocs.body).toEqual({ documents: [], total: 0 });

    const searchOk = await request(ctx.app).get(
      `/api/search?q=superconductivity&workspaceId=${wsId}`,
    );
    expect(searchOk.status).toBe(200);
    expect(searchOk.body.results).toHaveLength(1);
    const hit = SearchResultSchema.parse(searchOk.body.results[0]);
    expect(hit.documentId).toBe(doc.id);

    const searchUpdatedTitle = await request(ctx.app).get('/api/search?q=Updated');
    expect(searchUpdatedTitle.status).toBe(200);
    expect(searchUpdatedTitle.body.results).toHaveLength(1);

    const searchOperators = await request(ctx.app).get('/api/search?q=AND%20NOT%20???');
    expect(searchOperators.status).toBe(200);
    expect(searchOperators.body).toEqual({ results: [], query: 'AND NOT ???' });
  });

  it('tracks immutable versions, restores previous versions, and reindexes FTS5', async () => {
    const pdfBytes = await createSamplePdf([
      'PageOneAlphaToken stays on page one.',
      'PageTwoBetaToken lives exclusively on page two.',
    ]);
    const uploadRes = await uploadTestPdf(ctx.app, pdfBytes, { title: 'Versioned Doc' });
    const docId = uploadRes.body.document.id as string;

    const initialVersionsRes = await request(ctx.app).get(`/api/documents/${docId}/versions`);
    expect(initialVersionsRes.status).toBe(200);
    expect(initialVersionsRes.body.versions).toHaveLength(1);
    const v1 = DocumentVersionSchema.parse(initialVersionsRes.body.versions[0]);
    expect(v1.versionNumber).toBe(1);

    // Confirm Beta token is initially searchable
    const beforeDropSearch = await request(ctx.app).get('/api/search?q=PageTwoBetaToken');
    expect(beforeDropSearch.body.results).toHaveLength(1);

    // Drop page 2 using Page Studio -> creates version 2
    const studioRes = await request(ctx.app)
      .post(`/api/documents/${docId}/pages/studio`)
      .send({ operations: [{ page: 1 }], note: 'Drop second page' });
    expect(studioRes.status).toBe(200);
    expect(studioRes.body.document.pageCount).toBe(1);
    expect(studioRes.body.version.versionNumber).toBe(2);

    // Beta token should no longer appear in FTS5 search
    const afterDropSearch = await request(ctx.app).get('/api/search?q=PageTwoBetaToken');
    expect(afterDropSearch.status).toBe(200);
    expect(afterDropSearch.body.results).toHaveLength(0);

    // Restore v1 -> creates version 3 with operation 'restore' and reindexes FTS5
    const restoreRes = await request(ctx.app).post(
      `/api/documents/${docId}/versions/${v1.id}/restore`,
    );
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.document.pageCount).toBe(2);
    expect(restoreRes.body.document.sha256).toBe(v1.sha256);
    const restoredVersion = DocumentVersionSchema.parse(restoreRes.body.version);
    expect(restoredVersion.versionNumber).toBe(3);
    expect(restoredVersion.operation).toBe('restore');

    const afterRestoreSearch = await request(ctx.app).get('/api/search?q=PageTwoBetaToken');
    expect(afterRestoreSearch.status).toBe(200);
    expect(afterRestoreSearch.body.results).toHaveLength(1);
    expect(afterRestoreSearch.body.results[0].documentId).toBe(docId);
  });

  it('reference-counts blobs across documents and versions when deleting documents', async () => {
    const sharedBytes = await createSamplePdf(['Identical shared content for deduplication.']);

    const upA = await uploadTestPdf(ctx.app, sharedBytes, { title: 'Shared A' });
    const upB = await uploadTestPdf(ctx.app, sharedBytes, { title: 'Shared B' });
    const docAId = upA.body.document.id as string;
    const docBId = upB.body.document.id as string;
    const sharedSha = upA.body.document.sha256 as string;
    expect(upB.body.document.sha256).toBe(sharedSha);

    // Mutate Doc A so it creates a unique v2 blob while keeping v1 referencing sharedSha
    const wmRes = await request(ctx.app)
      .post(`/api/documents/${docAId}/workbench/watermark`)
      .send({ text: 'DOC A ONLY' });
    expect(wmRes.status).toBe(200);
    const uniqueShaA = wmRes.body.document.sha256 as string;
    expect(uniqueShaA).not.toBe(sharedSha);

    const sharedBlobPath = path.join(ctx.dataDir, 'blobs', `${sharedSha}.pdf`);
    const uniqueBlobPathA = path.join(ctx.dataDir, 'blobs', `${uniqueShaA}.pdf`);
    expect(fs.existsSync(sharedBlobPath)).toBe(true);
    expect(fs.existsSync(uniqueBlobPathA)).toBe(true);

    // Delete Doc A -> uniqueShaA must be deleted, sharedSha MUST survive because Doc B still uses it
    const delA = await request(ctx.app).delete(`/api/documents/${docAId}`);
    expect(delA.status).toBe(200);
    expect(delA.body).toEqual({ deleted: true });
    expect(fs.existsSync(uniqueBlobPathA)).toBe(false);
    expect(fs.existsSync(sharedBlobPath)).toBe(true);

    // Delete Doc B -> sharedSha now has 0 references and MUST be deleted
    const delB = await request(ctx.app).delete(`/api/documents/${docBId}`);
    expect(delB.status).toBe(200);
    expect(delB.body).toEqual({ deleted: true });
    expect(fs.existsSync(sharedBlobPath)).toBe(false);
  });

  it('prevents path traversal and invalid SHA-256 hashes in blob storage', () => {
    const storage = createBlobStorage(ctx.dataDir);
    expect(() => storage.resolveBlobPath('../../etc/passwd')).toThrow();
    expect(() => storage.resolveBlobPath('not-a-sha256')).toThrow();
    expect(() => storage.resolveBlobPath('g'.repeat(64))).toThrow();
    const validPath = storage.resolveBlobPath('a'.repeat(64));
    expect(validPath.startsWith(storage.blobsDir)).toBe(true);
  });
});
