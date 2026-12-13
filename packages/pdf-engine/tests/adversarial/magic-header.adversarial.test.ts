import { describe, expect, it } from 'vitest';
import { hasPdfMagicHeader } from '../../src/index.js';

describe('@omnipdf/pdf-engine adversarial magic-header baseline', () => {
  it('rejects non-PDF payloads and polyglot prefixes', () => {
    expect(hasPdfMagicHeader(new Uint8Array())).toBe(false);
    expect(hasPdfMagicHeader(Buffer.from('<script>alert(1)</script>'))).toBe(false);
    expect(hasPdfMagicHeader(Buffer.from('PNG\r\n%PDF-1.7'))).toBe(false);
    expect(hasPdfMagicHeader(Buffer.from('%PDF-1.7\n'))).toBe(true);
  });
});
