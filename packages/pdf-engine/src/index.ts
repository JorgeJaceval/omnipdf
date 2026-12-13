import { OMNIPDF_APP_NAME } from '@omnipdf/shared';

export const PDF_MAGIC_HEADER = '%PDF-';

export function hasPdfMagicHeader(buffer: Uint8Array): boolean {
  if (buffer.length < 5) {
    return false;
  }
  const header = Buffer.from(buffer.subarray(0, 5)).toString('ascii');
  return header === PDF_MAGIC_HEADER;
}

export function getEngineInfo(): { app: string; magicHeader: string } {
  return { app: OMNIPDF_APP_NAME, magicHeader: PDF_MAGIC_HEADER };
}
