import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('@omnipdf/api health integration baseline', () => {
  it('responds with ok status and security headers', async () => {
    const app = createApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.app).toBe('OmniPDF');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
