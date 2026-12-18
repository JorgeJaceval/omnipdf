import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { closeApp, createApp } from '../../apps/api/src/app.js';
import type { Express } from 'express';

describe('Adversarial baseline — HTTP hardening, CSP, CORS & public rate-limit', () => {
  const apps: Express[] = [];

  afterEach(() => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        closeApp(app);
      }
    }
  });

  it('enforces strict CSP, X-Frame-Options DENY, nosniff, and hides X-Powered-By', async () => {
    const app = createApp();
    apps.push(app);

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');

    const csp = res.headers['content-security-policy'];
    expect(typeof csp).toBe('string');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('blocks untrusted CORS origins while allowing configured origins', async () => {
    const app = createApp({ allowedOrigins: ['http://localhost:5173'] });
    apps.push(app);

    const blocked = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();

    const allowed = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('applies dedicated rate limiting on /api/public/shares endpoints', async () => {
    const app = createApp({ rateLimitMax: 1000, publicShareRateLimitMax: 2 });
    apps.push(app);

    const r1 = await request(app).get('/api/public/shares/unknown-token-1');
    const r2 = await request(app).get('/api/public/shares/unknown-token-2');
    const r3 = await request(app).get('/api/public/shares/unknown-token-3');
    expect(r1.headers['cache-control']).toBe('no-store');
    expect(r3.headers['cache-control']).toBe('no-store');

    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect(r3.status).toBe(429);
  });
});
