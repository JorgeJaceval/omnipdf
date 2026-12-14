import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertSafeRemoteUrl,
  isPrivateOrReservedIp,
} from '../../apps/api/src/services/remoteFetch.js';
import { createAdversarialApp, type AdversarialAppContext } from './helpers.js';

describe('Adversarial — SSRF protection & malformed ChatGPT payloads', () => {
  const contexts: AdversarialAppContext[] = [];

  afterEach(() => {
    while (contexts.length > 0) {
      contexts.pop()?.cleanup();
    }
  });

  it('classifies loopback, RFC1918, CGNAT, link-local metadata, IPv6 ULA, and IPv4-mapped IPv6 as private/reserved', () => {
    const blockedIps = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '127.0.1.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456:789a::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:7f00:1',
    ];

    for (const ip of blockedIps) {
      expect(isPrivateOrReservedIp(ip), `Expected ${ip} to be rejected`).toBe(true);
    }

    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });

  it('blocks non-HTTPS, credentialed URLs, internal hostnames, and private IP targets in assertSafeRemoteUrl', async () => {
    const blockedUrls = [
      'http://example.com/document.pdf',
      'file:///etc/passwd',
      'https://user:pass@example.com/document.pdf',
      'https://localhost/document.pdf',
      'https://sub.localhost/document.pdf',
      'https://printer.local/document.pdf',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://127.0.0.1/secret.pdf',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/internal.pdf',
      'https://172.16.10.20/internal.pdf',
      'https://192.168.0.1/router.pdf',
      'https://[::1]/loopback.pdf',
      'https://[::ffff:127.0.0.1]/mapped.pdf',
    ];

    for (const badUrl of blockedUrls) {
      await expect(assertSafeRemoteUrl(badUrl), `Expected ${badUrl} to fail`).rejects.toThrow();
    }
  });

  it('rejects SSRF URLs and malformed/polyglot pdfBase64 payloads on POST /api/chatgpt/upload', async () => {
    const ctx = createAdversarialApp();
    contexts.push(ctx);

    const httpUrlRes = await request(ctx.app).post('/api/chatgpt/upload').send({
      pdfUrl: 'http://example.com/unencrypted.pdf',
    });
    expect(httpUrlRes.status).toBe(400);

    const metadataSsrfRes = await request(ctx.app).post('/api/chatgpt/upload').send({
      pdfUrl: 'https://169.254.169.254/latest/meta-data',
    });
    expect(metadataSsrfRes.status).toBe(400);

    const badBase64Res = await request(ctx.app).post('/api/chatgpt/upload').send({
      pdfBase64: '%%%NOT_VALID_BASE64%%%',
    });
    expect(badBase64Res.status).toBe(400);

    const nonPdfBinaryRes = await request(ctx.app)
      .post('/api/chatgpt/upload')
      .send({
        pdfBase64: Buffer.from('<html><script>alert(1)</script></html>').toString('base64'),
      });
    expect(nonPdfBinaryRes.status).toBe(400);

    const emptyPayloadRes = await request(ctx.app).post('/api/chatgpt/upload').send({});
    expect(emptyPayloadRes.status).toBe(400);
  });
});
