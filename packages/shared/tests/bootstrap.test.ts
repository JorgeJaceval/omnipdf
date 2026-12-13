import { describe, expect, it } from 'vitest';
import { OMNIPDF_APP_NAME, OMNIPDF_VERSION } from '../src/index.js';

describe('@omnipdf/shared bootstrap', () => {
  it('exports application identity constants', () => {
    expect(OMNIPDF_APP_NAME).toBe('OmniPDF');
    expect(OMNIPDF_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
