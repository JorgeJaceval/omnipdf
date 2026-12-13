import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';

describe('Adversarial baseline — HTTP hardening', () => {
  it('does not leak X-Powered-By and enforces nosniff header', async () => {
    const app = createApp();
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
