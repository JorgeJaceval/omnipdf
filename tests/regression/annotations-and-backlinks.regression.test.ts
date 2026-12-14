import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertValidPdfBuffer, createSamplePdf, inspectPdf } from '@omnipdf/pdf-engine';
import {
  AnnotationSchema,
  DocumentSchema,
  DocumentVersionSchema,
  NoteSchema,
} from '@omnipdf/shared';
import { createRegressionApp, uploadPdf, type RegressionAppContext } from './helpers.js';

describe('Regression — Annotation burning and bidirectional backlinks invariants', () => {
  let ctx: RegressionAppContext;

  beforeEach(() => {
    ctx = createRegressionApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('burns annotations into a valid new PDF version while keeping annotations readable and exportable', async () => {
    const pdfBytes = await createSamplePdf(
      ['Pagina uno para pruebas de quemado de anotaciones.', 'Pagina dos de referencia.'],
      { title: 'Burn Invariant Doc' },
    );
    const upRes = await uploadPdf(ctx.app, pdfBytes, { title: 'Burn Invariant Doc' });
    expect(upRes.status).toBe(201);
    const originalDoc = DocumentSchema.parse(upRes.body.document);

    // Create diverse annotations across pages
    const ann1Res = await request(ctx.app)
      .post(`/api/documents/${originalDoc.id}/annotations`)
      .send({
        pageNumber: 1,
        type: 'highlight',
        color: '#fef08a',
        rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.08 },
        content: 'Concepto clave en pagina 1',
        author: 'QA Reviewer',
      });
    expect(ann1Res.status).toBe(201);
    const ann1 = AnnotationSchema.parse(ann1Res.body.annotation);

    const ann2Res = await request(ctx.app)
      .post(`/api/documents/${originalDoc.id}/annotations`)
      .send({
        pageNumber: 2,
        type: 'sticky',
        color: '#bfdbfe',
        rect: { x: 0.5, y: 0.3, width: 0.25, height: 0.12 },
        content: 'Nota adhesiva de revision en pagina 2',
      });
    expect(ann2Res.status).toBe(201);
    const ann2 = AnnotationSchema.parse(ann2Res.body.annotation);

    const ann3Res = await request(ctx.app)
      .post(`/api/documents/${originalDoc.id}/annotations`)
      .send({
        pageNumber: 1,
        type: 'freehand',
        color: '#fecdd3',
        points: [
          { x: 0.15, y: 0.4 },
          { x: 0.28, y: 0.45 },
          { x: 0.42, y: 0.42 },
        ],
        content: 'Trazo libre de comprobacion',
      });
    expect(ann3Res.status).toBe(201);

    // Burn annotations into the PDF
    const burnRes = await request(ctx.app).post(
      `/api/documents/${originalDoc.id}/annotations/burn`,
    );
    expect(burnRes.status).toBe(200);
    const burnedDoc = DocumentSchema.parse(burnRes.body.document);
    const burnVersion = DocumentVersionSchema.parse(burnRes.body.version);

    expect(burnedDoc.pageCount).toBe(2);
    expect(burnedDoc.sha256).not.toBe(originalDoc.sha256);
    expect(burnVersion.versionNumber).toBe(2);
    expect(burnVersion.operation).toBe('burn-annotations');
    expect(burnVersion.sha256).toBe(burnedDoc.sha256);

    // Download the burned PDF and validate its binary structure with pdf-engine
    const fileRes = await request(ctx.app)
      .get(`/api/documents/${originalDoc.id}/file`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(fileRes.status).toBe(200);
    const burnedBytes = new Uint8Array(fileRes.body as Buffer);
    expect(() => assertValidPdfBuffer(burnedBytes)).not.toThrow();
    const inspected = await inspectPdf(burnedBytes);
    expect(inspected.pageCount).toBe(2);
    expect(inspected.sha256).toBe(burnedDoc.sha256);

    // Version history MUST contain both v2 (burn-annotations) and v1 (upload)
    const versionsRes = await request(ctx.app).get(`/api/documents/${originalDoc.id}/versions`);
    expect(versionsRes.status).toBe(200);
    expect(versionsRes.body.versions).toHaveLength(2);
    expect(versionsRes.body.versions[0].versionNumber).toBe(2);
    expect(versionsRes.body.versions[0].operation).toBe('burn-annotations');
    expect(versionsRes.body.versions[1].versionNumber).toBe(1);
    expect(versionsRes.body.versions[1].operation).toBe('upload');

    // Annotations remain readable via CRUD API and exportable in both JSON and Markdown
    const listRes = await request(ctx.app).get(`/api/documents/${originalDoc.id}/annotations`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.annotations).toHaveLength(3);

    const exportJsonRes = await request(ctx.app).get(
      `/api/documents/${originalDoc.id}/annotations/export?format=json`,
    );
    expect(exportJsonRes.status).toBe(200);
    expect(exportJsonRes.body.documentId).toBe(originalDoc.id);
    expect(exportJsonRes.body.annotations).toHaveLength(3);
    const exportedIds = (exportJsonRes.body.annotations as Array<{ id: string }>).map((a) => a.id);
    expect(exportedIds).toContain(ann1.id);
    expect(exportedIds).toContain(ann2.id);

    const exportMdRes = await request(ctx.app).get(
      `/api/documents/${originalDoc.id}/annotations/export?format=markdown`,
    );
    expect(exportMdRes.status).toBe(200);
    expect(exportMdRes.headers['content-type']).toContain('text/markdown');
    expect(exportMdRes.text).toContain('Concepto clave en pagina 1');
    expect(exportMdRes.text).toContain('Nota adhesiva de revision en pagina 2');
    expect(exportMdRes.text).toContain('QA Reviewer');
  });

  it('maintains bidirectional links and backlinks accurately across note create, edit (link removal), and delete', async () => {
    const pdf1 = await createSamplePdf(['Doc 1 p1', 'Doc 1 p2', 'Doc 1 p3'], { title: 'Doc Uno' });
    const pdf2 = await createSamplePdf(['Doc 2 p1', 'Doc 2 p2'], { title: 'Doc Dos' });

    const up1 = await uploadPdf(ctx.app, pdf1, { title: 'Doc Uno' });
    const up2 = await uploadPdf(ctx.app, pdf2, { title: 'Doc Dos' });
    expect(up1.status).toBe(201);
    expect(up2.status).toBe(201);

    const doc1Id = up1.body.document.id as string;
    const doc2Id = up2.body.document.id as string;

    // 1. Create note1 linking both doc1 (page 2 with label) and doc2 (page 1)
    const createNote1 = await request(ctx.app)
      .post('/api/notes')
      .send({
        documentId: doc1Id,
        title: 'Nota Cruzada 1',
        markdown: `Resumen inicial en [[pdf:${doc1Id}#p=2|Capitulo 2]] comparado con [[pdf:${doc2Id}#p=1]].`,
      });
    expect(createNote1.status).toBe(201);
    const note1 = NoteSchema.parse(createNote1.body.note);
    expect(note1.links).toHaveLength(2);
    expect(note1.links[0]).toMatchObject({
      documentId: doc1Id,
      page: 2,
      label: 'Capitulo 2',
    });
    expect(note1.links[1]).toMatchObject({
      documentId: doc2Id,
      page: 1,
    });

    // 2. Create note2 referencing only doc1 (page 3)
    const createNote2 = await request(ctx.app)
      .post('/api/notes')
      .send({
        documentId: doc2Id,
        title: 'Nota Referencia 2',
        markdown: `Ver detalle tecnico en [[pdf:${doc1Id}#p=3]].`,
      });
    expect(createNote2.status).toBe(201);
    const note2 = NoteSchema.parse(createNote2.body.note);

    // Verify backlinks on both documents
    const blDoc1Initial = await request(ctx.app).get(`/api/documents/${doc1Id}/backlinks`);
    expect(blDoc1Initial.status).toBe(200);
    expect(blDoc1Initial.body.notes).toHaveLength(2);
    const doc1BlIds = (blDoc1Initial.body.notes as Array<{ id: string }>).map((n) => n.id);
    expect(doc1BlIds).toContain(note1.id);
    expect(doc1BlIds).toContain(note2.id);

    const blDoc2Initial = await request(ctx.app).get(`/api/documents/${doc2Id}/backlinks`);
    expect(blDoc2Initial.status).toBe(200);
    expect(blDoc2Initial.body.notes).toHaveLength(1);
    expect(blDoc2Initial.body.notes[0].id).toBe(note1.id);

    // 3. Edit note1 removing the link to doc1 (keeping only the link to doc2)
    const editNote1 = await request(ctx.app)
      .patch(`/api/notes/${note1.id}`)
      .send({
        markdown: `Enlace a doc1 eliminado. Solo queda [[pdf:${doc2Id}#p=2]].`,
      });
    expect(editNote1.status).toBe(200);
    const updatedNote1 = NoteSchema.parse(editNote1.body.note);
    expect(updatedNote1.links).toHaveLength(1);
    expect(updatedNote1.links[0]).toMatchObject({ documentId: doc2Id, page: 2 });

    // Doc1 backlinks MUST now contain ONLY note2; Doc2 backlinks MUST still contain note1
    const blDoc1AfterEdit = await request(ctx.app).get(`/api/documents/${doc1Id}/backlinks`);
    expect(blDoc1AfterEdit.status).toBe(200);
    expect(blDoc1AfterEdit.body.notes).toHaveLength(1);
    expect(blDoc1AfterEdit.body.notes[0].id).toBe(note2.id);

    const blDoc2AfterEdit = await request(ctx.app).get(`/api/documents/${doc2Id}/backlinks`);
    expect(blDoc2AfterEdit.status).toBe(200);
    expect(blDoc2AfterEdit.body.notes).toHaveLength(1);
    expect(blDoc2AfterEdit.body.notes[0].id).toBe(note1.id);
    expect(blDoc2AfterEdit.body.notes[0].links[0].page).toBe(2);

    // 4. Delete note2 -> Doc1 backlinks MUST become empty
    const delNote2 = await request(ctx.app).delete(`/api/notes/${note2.id}`);
    expect(delNote2.status).toBe(200);
    expect(delNote2.body).toEqual({ deleted: true });

    const blDoc1AfterDelete = await request(ctx.app).get(`/api/documents/${doc1Id}/backlinks`);
    expect(blDoc1AfterDelete.status).toBe(200);
    expect(blDoc1AfterDelete.body.notes).toHaveLength(0);

    // 5. Delete note1 -> Doc2 backlinks MUST also become empty
    const delNote1 = await request(ctx.app).delete(`/api/notes/${note1.id}`);
    expect(delNote1.status).toBe(200);

    const blDoc2AfterDelete = await request(ctx.app).get(`/api/documents/${doc2Id}/backlinks`);
    expect(blDoc2AfterDelete.status).toBe(200);
    expect(blDoc2AfterDelete.body.notes).toHaveLength(0);
  });
});
