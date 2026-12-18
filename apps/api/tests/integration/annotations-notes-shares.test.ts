import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSamplePdf } from '@omnipdf/pdf-engine';
import { AnnotationSchema, NoteSchema, ShareLinkSchema } from '@omnipdf/shared';
import { createTestApp, uploadTestPdf, type TestAppContext } from './helpers.js';

describe('@omnipdf/api annotations, bidirectional notes, and share links', () => {
  let ctx: TestAppContext;

  beforeEach(() => {
    ctx = createTestApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('supports annotations CRUD, JSON/Markdown export, and burning into PDF', async () => {
    const pdfBytes = await createSamplePdf(['First page content.', 'Second page content.']);
    const up = await uploadTestPdf(ctx.app, pdfBytes, { title: 'Annotated Paper' });
    const docId = up.body.document.id as string;
    const originalSha = up.body.document.sha256 as string;

    // Create highlight and sticky annotations
    const ann1Res = await request(ctx.app)
      .post(`/api/documents/${docId}/annotations`)
      .send({
        pageNumber: 1,
        type: 'highlight',
        color: '#fef08a',
        rect: { x: 0.1, y: 0.1, width: 0.4, height: 0.05 },
        content: 'Key hypothesis',
        author: 'Alice',
      });
    expect(ann1Res.status).toBe(201);
    const ann1 = AnnotationSchema.parse(ann1Res.body.annotation);

    const ann2Res = await request(ctx.app)
      .post(`/api/documents/${docId}/annotations`)
      .send({
        pageNumber: 2,
        type: 'sticky',
        color: '#bbf7d0',
        rect: { x: 0.2, y: 0.2, width: 0.25, height: 0.1 },
        content: 'Follow up reference',
      });
    expect(ann2Res.status).toBe(201);
    const ann2 = AnnotationSchema.parse(ann2Res.body.annotation);

    // Out-of-bounds page should fail with 400
    const badPageRes = await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 9,
      type: 'text',
      content: 'Out of bounds',
    });
    expect(badPageRes.status).toBe(400);

    // List & update
    const listRes = await request(ctx.app).get(`/api/documents/${docId}/annotations`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.annotations).toHaveLength(2);

    const patchRes = await request(ctx.app)
      .patch(`/api/annotations/${ann1.id}`)
      .send({ content: 'Updated hypothesis', color: '#bfdbfe' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.annotation.content).toBe('Updated hypothesis');
    expect(patchRes.body.annotation.color).toBe('#bfdbfe');

    // Export JSON
    const exportJson = await request(ctx.app).get(
      `/api/documents/${docId}/annotations/export?format=json`,
    );
    expect(exportJson.status).toBe(200);
    expect(exportJson.body.documentId).toBe(docId);
    expect(exportJson.body.annotations).toHaveLength(2);

    // Export Markdown
    const exportMd = await request(ctx.app).get(
      `/api/documents/${docId}/annotations/export?format=markdown`,
    );
    expect(exportMd.status).toBe(200);
    expect(exportMd.headers['content-type']).toContain('text/markdown');
    expect(exportMd.text).toContain('# Annotations — Annotated Paper');
    expect(exportMd.text).toContain('Updated hypothesis');

    // Burn annotations into PDF
    const burnRes = await request(ctx.app).post(`/api/documents/${docId}/annotations/burn`);
    expect(burnRes.status).toBe(200);
    expect(burnRes.body.version.operation).toBe('burn-annotations');
    expect(burnRes.body.version.versionNumber).toBe(2);
    expect(burnRes.body.document.sha256).not.toBe(originalSha);

    // Delete annotation
    const delRes = await request(ctx.app).delete(`/api/annotations/${ann2.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true });

    const listAfterDel = await request(ctx.app).get(`/api/documents/${docId}/annotations`);
    expect(listAfterDel.body.annotations).toHaveLength(1);
  });

  it('supports bidirectional notes CRUD and accurate document backlinks', async () => {
    const pdf1 = await createSamplePdf(['Doc 1 text']);
    const pdf2 = await createSamplePdf(['Doc 2 text']);
    const up1 = await uploadTestPdf(ctx.app, pdf1, { title: 'Paper One' });
    const up2 = await uploadTestPdf(ctx.app, pdf2, { title: 'Paper Two' });
    const doc1Id = up1.body.document.id as string;
    const doc2Id = up2.body.document.id as string;

    const note1Res = await request(ctx.app)
      .post('/api/notes')
      .send({
        documentId: doc1Id,
        title: 'Synthesis Note',
        markdown: `Compare [[pdf:${doc1Id}#p=1|Intro]] with [[pdf:${doc2Id}|Target]].`,
      });
    expect(note1Res.status).toBe(201);
    const note1 = NoteSchema.parse(note1Res.body.note);
    expect(note1.links).toHaveLength(2);
    expect(note1.links[0]).toMatchObject({ documentId: doc1Id, page: 1, label: 'Intro' });

    const note2Res = await request(ctx.app)
      .post('/api/notes')
      .send({
        title: 'Standalone Note',
        markdown: `Cross reference only to [[pdf:${doc2Id}#p=1]].`,
      });
    expect(note2Res.status).toBe(201);
    const note2 = NoteSchema.parse(note2Res.body.note);

    // Filter notes by documentId
    const doc1Notes = await request(ctx.app).get(`/api/notes?documentId=${doc1Id}`);
    expect(doc1Notes.status).toBe(200);
    expect(doc1Notes.body.notes).toHaveLength(1);

    // Backlinks for doc2 should include BOTH notes
    const backlinks2 = await request(ctx.app).get(`/api/documents/${doc2Id}/backlinks`);
    expect(backlinks2.status).toBe(200);
    expect(backlinks2.body.notes).toHaveLength(2);

    // Backlinks for doc1 should include only note1
    const backlinks1 = await request(ctx.app).get(`/api/documents/${doc1Id}/backlinks`);
    expect(backlinks1.status).toBe(200);
    expect(backlinks1.body.notes).toHaveLength(1);
    expect(backlinks1.body.notes[0].id).toBe(note1.id);

    // Patch note1 to drop link to doc2 and detach documentId
    const patchNote = await request(ctx.app)
      .patch(`/api/notes/${note1.id}`)
      .send({
        documentId: null,
        markdown: `Now only links to [[pdf:${doc1Id}]].`,
      });
    expect(patchNote.status).toBe(200);
    expect(patchNote.body.note.documentId).toBeUndefined();
    expect(patchNote.body.note.links).toHaveLength(1);

    const backlinks2After = await request(ctx.app).get(`/api/documents/${doc2Id}/backlinks`);
    expect(backlinks2After.body.notes).toHaveLength(1);
    expect(backlinks2After.body.notes[0].id).toBe(note2.id);

    // Delete note
    const delNote = await request(ctx.app).delete(`/api/notes/${note2.id}`);
    expect(delNote.status).toBe(200);
    expect(delNote.body).toEqual({ deleted: true });
  });

  it('enforces share link permissions, expiration, and revocation', async () => {
    const pdfBytes = await createSamplePdf(['Confidential share content']);
    const up = await uploadTestPdf(ctx.app, pdfBytes, { title: 'Shared Spec' });
    const docId = up.body.document.id as string;

    await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 1,
      type: 'sticky',
      content: 'Private review note',
    });

    // Share 1: allows annotations, disallows download
    const share1Res = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      title: 'Read-only preview',
      allowAnnotations: true,
      allowDownload: false,
    });
    expect(share1Res.status).toBe(201);
    const share1 = ShareLinkSchema.parse(share1Res.body.share);
    expect(share1.token.length).toBeGreaterThanOrEqual(32);

    // Share 2: disallows annotations, allows download
    const share2Res = await request(ctx.app).post(`/api/documents/${docId}/shares`).send({
      title: 'Downloadable copy',
      allowAnnotations: false,
      allowDownload: true,
    });
    expect(share2Res.status).toBe(201);
    const share2 = ShareLinkSchema.parse(share2Res.body.share);

    // Share 3: already expired
    const expiredRes = await request(ctx.app)
      .post(`/api/documents/${docId}/shares`)
      .send({
        title: 'Expired share',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      });
    expect(expiredRes.status).toBe(201);
    const expiredShare = ShareLinkSchema.parse(expiredRes.body.share);

    // List shares
    const listShares = await request(ctx.app).get(`/api/documents/${docId}/shares`);
    expect(listShares.status).toBe(200);
    expect(listShares.body.shares).toHaveLength(3);

    // Unknown token -> 404
    const unknownShare = await request(ctx.app).get('/api/public/shares/nonexistent-token-12345');
    expect(unknownShare.status).toBe(404);

    // Share 1 public metadata includes annotations
    const pub1 = await request(ctx.app).get(`/api/public/shares/${share1.token}`);
    expect(pub1.status).toBe(200);
    expect(pub1.body.document).toEqual({ title: 'Shared Spec', pageCount: 1 });
    expect(pub1.body.annotations).toHaveLength(1);
    expect(pub1.body.annotations[0].documentId).toBeUndefined();
    expect(pub1.body.annotations[0].author).toBeUndefined();
    expect(pub1.body.annotations[0].id).toBe('annotation-1');
    expect(pub1.body.share.id).toBeUndefined();
    expect(pub1.body.share.token).toBeUndefined();
    expect(pub1.headers['cache-control']).toBe('no-store');

    // Share 1 file: inline allowed, download=1 forbidden (403)
    const pub1Inline = await request(ctx.app).get(`/api/public/shares/${share1.token}/file`);
    expect(pub1Inline.status).toBe(200);
    expect(pub1Inline.headers['content-type']).toContain('application/pdf');

    const pub1Download = await request(ctx.app).get(
      `/api/public/shares/${share1.token}/file?download=1`,
    );
    expect(pub1Download.status).toBe(403);

    // Share 2 public metadata hides annotations; download=1 succeeds
    const pub2 = await request(ctx.app).get(`/api/public/shares/${share2.token}`);
    expect(pub2.status).toBe(200);
    expect(pub2.body.annotations).toEqual([]);

    const publicText = await request(ctx.app).get(`/api/public/shares/${share2.token}/text`);
    expect(publicText.status).toBe(200);
    expect(publicText.headers['cache-control']).toBe('no-store');
    expect(publicText.body.fullText).toContain('Confidential share content');

    const pub2Download = await request(ctx.app).get(
      `/api/public/shares/${share2.token}/file?download=1`,
    );
    expect(pub2Download.status).toBe(200);
    expect(pub2Download.headers['content-disposition']).toMatch(/^attachment;/);

    // Expired share -> 410 Gone
    const pubExpired = await request(ctx.app).get(`/api/public/shares/${expiredShare.token}`);
    expect(pubExpired.status).toBe(410);
    const pubExpiredFile = await request(ctx.app).get(
      `/api/public/shares/${expiredShare.token}/file`,
    );
    expect(pubExpiredFile.status).toBe(410);

    // Revoke share 1 -> 200 { revoked: true }, then 410 Gone
    const revokeRes = await request(ctx.app).delete(`/api/shares/${share1.id}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body).toEqual({ revoked: true });

    const pub1Revoked = await request(ctx.app).get(`/api/public/shares/${share1.token}`);
    expect(pub1Revoked.status).toBe(410);
    const pub1RevokedFile = await request(ctx.app).get(`/api/public/shares/${share1.token}/file`);
    expect(pub1RevokedFile.status).toBe(410);
  });

  it('revokes only restricted shares when annotations are burned or restored from a burned version', async () => {
    const up = await uploadTestPdf(ctx.app, await createSamplePdf(['Share-safe source']), {
      title: 'Mutation share',
    });
    const docId = up.body.document.id as string;
    await request(ctx.app).post(`/api/documents/${docId}/annotations`).send({
      pageNumber: 1,
      type: 'sticky',
      content: 'burned private note',
    });
    const restricted = (
      await request(ctx.app)
        .post(`/api/documents/${docId}/shares`)
        .send({ allowAnnotations: false, allowDownload: true })
    ).body.share as ShareLink;
    const authorized = (
      await request(ctx.app)
        .post(`/api/documents/${docId}/shares`)
        .send({ allowAnnotations: true, allowDownload: true })
    ).body.share as ShareLink;

    const burn = await request(ctx.app).post(`/api/documents/${docId}/annotations/burn`);
    expect(burn.status).toBe(200);
    const watermarked = await request(ctx.app)
      .post(`/api/documents/${docId}/workbench/watermark`)
      .send({ text: 'COPY', opacity: 0.3, color: '#ef4444' });
    expect(watermarked.status).toBe(200);
    expect((await request(ctx.app).get(`/api/public/shares/${restricted.token}`)).status).toBe(410);
    expect((await request(ctx.app).get(`/api/public/shares/${authorized.token}`)).status).toBe(200);

    const afterBurnRestricted = (
      await request(ctx.app)
        .post(`/api/documents/${docId}/shares`)
        .send({ allowAnnotations: false, allowDownload: true })
    ).body.share as ShareLink;
    const afterBurnAuthorized = (
      await request(ctx.app)
        .post(`/api/documents/${docId}/shares`)
        .send({ allowAnnotations: true, allowDownload: true })
    ).body.share as ShareLink;
    const versions = await request(ctx.app).get(`/api/documents/${docId}/versions`);
    const burnedVersionId = versions.body.versions.find(
      (version: { operation: string }) => version.operation === 'watermark',
    ).id as string;
    const cleanVersionId = versions.body.versions.find(
      (version: { versionNumber: number }) => version.versionNumber === 1,
    ).id as string;
    const restoreClean = await request(ctx.app).post(
      `/api/documents/${docId}/versions/${cleanVersionId}/restore`,
    );
    expect(restoreClean.status).toBe(200);
    expect(
      (await request(ctx.app).get(`/api/public/shares/${afterBurnRestricted.token}`)).status,
    ).toBe(200);

    const restore = await request(ctx.app).post(
      `/api/documents/${docId}/versions/${burnedVersionId}/restore`,
    );
    expect(restore.status).toBe(200);
    expect(
      (await request(ctx.app).get(`/api/public/shares/${afterBurnRestricted.token}`)).status,
    ).toBe(410);
    expect(
      (await request(ctx.app).get(`/api/public/shares/${afterBurnAuthorized.token}`)).status,
    ).toBe(200);
  });
});
