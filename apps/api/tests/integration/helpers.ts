import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Express } from 'express';
import request from 'supertest';
import { closeApp, createApp, type AppOptions } from '../../src/app.js';

export interface TestAppContext {
  app: Express;
  dataDir: string;
  cleanup: () => void;
}

export function createTestApp(options: Omit<AppOptions, 'dataDir'> = {}): TestAppContext {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnipdf-api-int-'));
  const app = createApp({ ...options, dataDir });

  return {
    app,
    dataDir,
    cleanup: () => {
      closeApp(app);
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export async function uploadTestPdf(
  app: Express,
  bytes: Uint8Array,
  opts: {
    filename?: string;
    title?: string;
    workspaceId?: string;
    collectionId?: string;
  } = {},
) {
  let req = request(app)
    .post('/api/documents')
    .attach('file', Buffer.from(bytes), {
      filename: opts.filename ?? 'sample.pdf',
      contentType: 'application/pdf',
    });

  if (opts.title !== undefined) {
    req = req.field('title', opts.title);
  }
  if (opts.workspaceId !== undefined) {
    req = req.field('workspaceId', opts.workspaceId);
  }
  if (opts.collectionId !== undefined) {
    req = req.field('collectionId', opts.collectionId);
  }

  return req;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i] ?? 0;
    const lookup = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = lookup ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)), false);
  return chunk;
}

export function createMinimalPng(width = 4, height = 4): Buffer {
  const rowStride = width * 3;
  const filtered = new Uint8Array(height * (rowStride + 1));
  for (let row = 0; row < height; row += 1) {
    const offset = row * (rowStride + 1);
    filtered[offset] = 0;
    for (let col = 0; col < width; col += 1) {
      filtered[offset + 1 + col * 3] = 240;
      filtered[offset + 1 + col * 3 + 1] = 240;
      filtered[offset + 1 + col * 3 + 2] = 255;
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', deflateSync(filtered));
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}
