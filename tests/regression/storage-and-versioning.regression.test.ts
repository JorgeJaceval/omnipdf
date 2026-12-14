import fs from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeSha256, createSamplePdf } from '@omnipdf/pdf-engine';
import { DocumentSchema, DocumentVersionSchema, SearchResultSchema } from '@omnipdf/shared';
import {
  createRegressionApp,
  getBlobPath,
  uploadPdf,
  type RegressionAppContext,
} from './helpers.js';

describe('Regression — SHA-256 deduplication, version ref-counting, and FTS5 reindexing', () => {
  let ctx: RegressionAppContext;

  beforeEach(() => {
    ctx = createRegressionApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('deduplicates identical PDFs by SHA-256 and only removes the physical blob when the last reference is deleted', async () => {
    const identicalBytes = await createSamplePdf(
      ['Documento identico para prueba de deduplicacion SHA256.'],
      { title: 'Shared Binary' },
    );
    const expectedSha = computeSha256(identicalBytes);

    const firstRes = await uploadPdf(ctx.app, identicalBytes, {
      filename: 'copy-one.pdf',
      title: 'Copy One',
    });
    expect(firstRes.status).toBe(201);
    const firstDoc = DocumentSchema.parse(firstRes.body.document);

    const secondRes = await uploadPdf(ctx.app, identicalBytes, {
      filename: 'copy-two.pdf',
      title: 'Copy Two',
    });
    expect(secondRes.status).toBe(201);
    const secondDoc = DocumentSchema.parse(secondRes.body.document);

    expect(firstDoc.id).not.toBe(secondDoc.id);
    expect(firstDoc.sha256).toBe(expectedSha);
    expect(secondDoc.sha256).toBe(expectedSha);

    const blobPath = getBlobPath(ctx.blobsDir, expectedSha);
    expect(fs.existsSync(blobPath)).toBe(true);
    expect(fs.readdirSync(ctx.blobsDir).filter((f) => f.endsWith('.pdf'))).toEqual([
      `${expectedSha}.pdf`,
    ]);

    // Deleting the first document MUST preserve the physical blob and keep the second intact
    const delFirst = await request(ctx.app).delete(`/api/documents/${firstDoc.id}`);
    expect(delFirst.status).toBe(200);
    expect(delFirst.body).toEqual({ deleted: true });
    expect(fs.existsSync(blobPath)).toBe(true);

    const downloadSecond = await request(ctx.app)
      .get(`/api/documents/${secondDoc.id}/file?download=1`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(downloadSecond.status).toBe(200);
    const downloadedBytes = new Uint8Array(downloadSecond.body as Buffer);
    expect(downloadedBytes.byteLength).toBe(identicalBytes.byteLength);
    expect(computeSha256(downloadedBytes)).toBe(expectedSha);

    // Deleting the second document drops references to 0 -> physical blob MUST be removed
    const delSecond = await request(ctx.app).delete(`/api/documents/${secondDoc.id}`);
    expect(delSecond.status).toBe(200);
    expect(delSecond.body).toEqual({ deleted: true });
    expect(fs.existsSync(blobPath)).toBe(false);
    expect(fs.readdirSync(ctx.blobsDir).filter((f) => f.endsWith('.pdf'))).toHaveLength(0);
  });

  it('deletes all unshared historical version blobs when a mutated document is deleted', async () => {
    const v1Bytes = await createSamplePdf(['Contenido original v1 sin compartir.'], {
      title: 'Standalone Versioned',
    });
    const upRes = await uploadPdf(ctx.app, v1Bytes, { title: 'Standalone Versioned' });
    expect(upRes.status).toBe(201);
    const doc = DocumentSchema.parse(upRes.body.document);
    const shaV1 = doc.sha256;

    // Mutate v1 -> v2 via watermark
    const wmRes = await request(ctx.app)
      .post(`/api/documents/${doc.id}/workbench/watermark`)
      .send({ text: 'BORRADOR V2' });
    expect(wmRes.status).toBe(200);
    const shaV2 = wmRes.body.document.sha256 as string;
    expect(shaV2).not.toBe(shaV1);

    const blobV1 = getBlobPath(ctx.blobsDir, shaV1);
    const blobV2 = getBlobPath(ctx.blobsDir, shaV2);
    expect(fs.existsSync(blobV1)).toBe(true);
    expect(fs.existsSync(blobV2)).toBe(true);

    // Deleting the document must cascade document_versions and purge both blobs
    const delRes = await request(ctx.app).delete(`/api/documents/${doc.id}`);
    expect(delRes.status).toBe(200);
    expect(fs.existsSync(blobV1)).toBe(false);
    expect(fs.existsSync(blobV2)).toBe(false);
  });

  it('preserves a historical v1 blob when another document shares v1 while deleting unique v2 blobs', async () => {
    const sharedV1Bytes = await createSamplePdf(['Hash v1 compartido entre dos documentos.'], {
      title: 'Shared V1 Base',
    });
    const upA = await uploadPdf(ctx.app, sharedV1Bytes, { title: 'Doc Alpha' });
    const upB = await uploadPdf(ctx.app, sharedV1Bytes, { title: 'Doc Beta' });
    expect(upA.status).toBe(201);
    expect(upB.status).toBe(201);

    const docAId = upA.body.document.id as string;
    const docBId = upB.body.document.id as string;
    const shaV1 = upA.body.document.sha256 as string;
    expect(upB.body.document.sha256).toBe(shaV1);

    // Mutate Doc Alpha twice (v1 -> v2 -> v3)
    const v2Res = await request(ctx.app)
      .post(`/api/documents/${docAId}/workbench/watermark`)
      .send({ text: 'ALPHA V2' });
    expect(v2Res.status).toBe(200);
    const shaV2 = v2Res.body.document.sha256 as string;

    const v3Res = await request(ctx.app)
      .post(`/api/documents/${docAId}/workbench/page-numbers`)
      .send({ position: 'bottom-right', prefix: 'P.' });
    expect(v3Res.status).toBe(200);
    const shaV3 = v3Res.body.document.sha256 as string;

    expect(new Set([shaV1, shaV2, shaV3]).size).toBe(3);

    const blobV1 = getBlobPath(ctx.blobsDir, shaV1);
    const blobV2 = getBlobPath(ctx.blobsDir, shaV2);
    const blobV3 = getBlobPath(ctx.blobsDir, shaV3);
    expect(fs.existsSync(blobV1)).toBe(true);
    expect(fs.existsSync(blobV2)).toBe(true);
    expect(fs.existsSync(blobV3)).toBe(true);

    // Delete Doc Alpha -> unique v2 and v3 disappear, shared v1 survives for Doc Beta
    const delA = await request(ctx.app).delete(`/api/documents/${docAId}`);
    expect(delA.status).toBe(200);
    expect(fs.existsSync(blobV2)).toBe(false);
    expect(fs.existsSync(blobV3)).toBe(false);
    expect(fs.existsSync(blobV1)).toBe(true);

    // Doc Beta remains downloadable and readable
    const betaFileRes = await request(ctx.app).get(`/api/documents/${docBId}/file`);
    expect(betaFileRes.status).toBe(200);

    // Delete Doc Beta -> now v1 is unreferenced and must disappear
    const delB = await request(ctx.app).delete(`/api/documents/${docBId}`);
    expect(delB.status).toBe(200);
    expect(fs.existsSync(blobV1)).toBe(false);
  });

  it('reindexes FTS5 when mutating pages and immediately restores searchability after restoring v1', async () => {
    const pdfBytes = await createSamplePdf(
      [
        'Seccion inicial con marcador ALFA_UNICO exclusivo de la pagina uno.',
        'Seccion permanente con marcador OMEGA_ESTABLE en la pagina dos.',
      ],
      { title: 'Informe Tecnico Trimestral' },
    );

    const upRes = await uploadPdf(ctx.app, pdfBytes, { title: 'Informe Tecnico Trimestral' });
    expect(upRes.status).toBe(201);
    const doc = DocumentSchema.parse(upRes.body.document);
    expect(doc.pageCount).toBe(2);

    const versionsV1Res = await request(ctx.app).get(`/api/documents/${doc.id}/versions`);
    expect(versionsV1Res.status).toBe(200);
    expect(versionsV1Res.body.versions).toHaveLength(1);
    const v1 = DocumentVersionSchema.parse(versionsV1Res.body.versions[0]);
    expect(v1.versionNumber).toBe(1);

    // Before mutation, FTS5 MUST find ALFA_UNICO via both /api/search and /api/documents?q=
    const initialSearch = await request(ctx.app).get('/api/search?q=ALFA_UNICO');
    expect(initialSearch.status).toBe(200);
    expect(initialSearch.body.results).toHaveLength(1);
    expect(SearchResultSchema.parse(initialSearch.body.results[0]).documentId).toBe(doc.id);

    const initialDocsQuery = await request(ctx.app).get('/api/documents?q=ALFA_UNICO');
    expect(initialDocsQuery.status).toBe(200);
    expect(initialDocsQuery.body.total).toBe(1);

    // Remove page 1 (which contains ALFA_UNICO) via Page Studio -> v2 has only page 2
    const studioRes = await request(ctx.app)
      .post(`/api/documents/${doc.id}/pages/studio`)
      .send({ operations: [{ page: 2 }], note: 'Eliminar pagina 1 con ALFA_UNICO' });
    expect(studioRes.status).toBe(200);
    expect(studioRes.body.document.pageCount).toBe(1);
    expect(studioRes.body.version.versionNumber).toBe(2);

    // After deleting page 1, FTS5 MUST NOT find ALFA_UNICO, while OMEGA_ESTABLE remains indexed
    const afterMutationSearch = await request(ctx.app).get('/api/search?q=ALFA_UNICO');
    expect(afterMutationSearch.status).toBe(200);
    expect(afterMutationSearch.body.results).toHaveLength(0);

    const afterMutationDocsQuery = await request(ctx.app).get('/api/documents?q=ALFA_UNICO');
    expect(afterMutationDocsQuery.status).toBe(200);
    expect(afterMutationDocsQuery.body.total).toBe(0);

    const stableSearch = await request(ctx.app).get('/api/search?q=OMEGA_ESTABLE');
    expect(stableSearch.status).toBe(200);
    expect(stableSearch.body.results).toHaveLength(1);

    // Restore v1 -> creates v3 and reindexes FTS5 immediately
    const restoreRes = await request(ctx.app).post(
      `/api/documents/${doc.id}/versions/${v1.id}/restore`,
    );
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.document.pageCount).toBe(2);
    expect(restoreRes.body.document.sha256).toBe(v1.sha256);
    const restoredVersion = DocumentVersionSchema.parse(restoreRes.body.version);
    expect(restoredVersion.versionNumber).toBe(3);
    expect(restoredVersion.operation).toBe('restore');

    const afterRestoreSearch = await request(ctx.app).get('/api/search?q=ALFA_UNICO');
    expect(afterRestoreSearch.status).toBe(200);
    expect(afterRestoreSearch.body.results).toHaveLength(1);
    expect(SearchResultSchema.parse(afterRestoreSearch.body.results[0]).documentId).toBe(doc.id);

    const textRes = await request(ctx.app).get(`/api/documents/${doc.id}/text`);
    expect(textRes.status).toBe(200);
    expect(textRes.body.fullText).toContain('ALFA_UNICO');
    expect(textRes.body.fullText).toContain('OMEGA_ESTABLE');
  });
});
