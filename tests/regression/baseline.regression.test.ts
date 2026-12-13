import { describe, expect, it } from 'vitest';
import { getEngineInfo } from '@omnipdf/pdf-engine';

describe('Regression baseline', () => {
  it('preserves PDF magic header contract between shared and pdf-engine', () => {
    const info = getEngineInfo();
    expect(info.app).toBe('OmniPDF');
    expect(info.magicHeader).toBe('%PDF-');
  });
});
