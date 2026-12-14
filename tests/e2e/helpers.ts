import { pathToFileURL } from 'node:url';
import path from 'node:path';
import type { SamplePdfMetadata } from '@omnipdf/pdf-engine';

interface PdfEngineModule {
  createSamplePdf: (pages: string[], metadata?: SamplePdfMetadata) => Promise<Uint8Array>;
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<PdfEngineModule>;

let cachedEngine: Promise<PdfEngineModule> | undefined;

async function loadPdfEngine(): Promise<PdfEngineModule> {
  if (!cachedEngine) {
    const engineEntry = pathToFileURL(
      path.resolve(process.cwd(), 'packages/pdf-engine/dist/index.js'),
    ).href;
    cachedEngine = dynamicImport(engineEntry);
  }
  return cachedEngine;
}

export async function buildSamplePdf(
  pages: string[],
  metadata?: SamplePdfMetadata,
): Promise<Uint8Array> {
  const engine = await loadPdfEngine();
  return engine.createSamplePdf(pages, metadata);
}
