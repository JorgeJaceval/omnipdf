import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CollectionSchema, TagSchema, WorkspaceSchema } from '@omnipdf/shared';
import { createTestApp, type TestAppContext } from './helpers.js';

describe('@omnipdf/api workspaces, collections, and tags', () => {
  let ctx: TestAppContext;

  beforeEach(() => {
    ctx = createTestApp();
  });

  afterEach(() => {
    ctx.cleanup();
  });

  it('auto-seeds default Personal workspace and blocks deleting the last workspace', async () => {
    const listRes = await request(ctx.app).get('/api/workspaces');
    expect(listRes.status).toBe(200);
    expect(listRes.body.workspaces).toHaveLength(1);
    const personal = WorkspaceSchema.parse(listRes.body.workspaces[0]);
    expect(personal.name).toBe('Personal');

    const deleteLastRes = await request(ctx.app).delete(`/api/workspaces/${personal.id}`);
    expect(deleteLastRes.status).toBe(400);
    expect(typeof deleteLastRes.body.error).toBe('string');

    const createRes = await request(ctx.app).post('/api/workspaces').send({ name: 'Research' });
    expect(createRes.status).toBe(201);
    const research = WorkspaceSchema.parse(createRes.body.workspace);
    expect(research.name).toBe('Research');

    const deleteSecondRes = await request(ctx.app).delete(`/api/workspaces/${research.id}`);
    expect(deleteSecondRes.status).toBe(200);
    expect(deleteSecondRes.body).toEqual({ deleted: true });

    const afterList = await request(ctx.app).get('/api/workspaces');
    expect(afterList.body.workspaces).toHaveLength(1);
  });

  it('creates, filters, nests, and deletes collections', async () => {
    const wsList = await request(ctx.app).get('/api/workspaces');
    const ws1Id = wsList.body.workspaces[0].id as string;
    const ws2Res = await request(ctx.app).post('/api/workspaces').send({ name: 'Work' });
    const ws2Id = ws2Res.body.workspace.id as string;

    const rootRes = await request(ctx.app)
      .post('/api/collections')
      .send({ workspaceId: ws1Id, name: 'Papers' });
    expect(rootRes.status).toBe(201);
    const rootCol = CollectionSchema.parse(rootRes.body.collection);

    const childRes = await request(ctx.app)
      .post('/api/collections')
      .send({ workspaceId: ws1Id, name: 'AI Systems', parentId: rootCol.id });
    expect(childRes.status).toBe(201);
    const childCol = CollectionSchema.parse(childRes.body.collection);
    expect(childCol.parentId).toBe(rootCol.id);

    const ws2ColRes = await request(ctx.app)
      .post('/api/collections')
      .send({ workspaceId: ws2Id, name: 'Contracts' });
    expect(ws2ColRes.status).toBe(201);

    const filteredRes = await request(ctx.app).get(`/api/collections?workspaceId=${ws1Id}`);
    expect(filteredRes.status).toBe(200);
    expect(filteredRes.body.collections).toHaveLength(2);

    const delRes = await request(ctx.app).delete(`/api/collections/${rootCol.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true });

    const remainingRes = await request(ctx.app).get(`/api/collections?workspaceId=${ws1Id}`);
    expect(remainingRes.body.collections).toHaveLength(1);
    expect(remainingRes.body.collections[0].parentId).toBeUndefined();
  });

  it('creates, lists, validates, and deletes tags', async () => {
    const createDefaultRes = await request(ctx.app).post('/api/tags').send({ name: 'Important' });
    expect(createDefaultRes.status).toBe(201);
    const tag1 = TagSchema.parse(createDefaultRes.body.tag);
    expect(tag1.color).toBe('#fef08a');

    const createCustomRes = await request(ctx.app)
      .post('/api/tags')
      .send({ name: 'Review', color: '#bfdbfe' });
    expect(createCustomRes.status).toBe(201);
    const tag2 = TagSchema.parse(createCustomRes.body.tag);
    expect(tag2.color).toBe('#bfdbfe');

    const invalidRes = await request(ctx.app)
      .post('/api/tags')
      .send({ name: '', color: 'not-a-hex' });
    expect(invalidRes.status).toBe(400);
    expect(Array.isArray(invalidRes.body.details)).toBe(true);

    const listRes = await request(ctx.app).get('/api/tags');
    expect(listRes.status).toBe(200);
    expect(listRes.body.tags).toHaveLength(2);

    const delRes = await request(ctx.app).delete(`/api/tags/${tag1.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body).toEqual({ deleted: true });

    const listAfter = await request(ctx.app).get('/api/tags');
    expect(listAfter.body.tags).toHaveLength(1);
    expect(listAfter.body.tags[0].id).toBe(tag2.id);
  });
});
