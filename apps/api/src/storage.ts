import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { badRequest } from './errors.js';

const SHA256_RE = /^[a-f0-9]{64}$/;

export interface BlobStorage {
  readonly blobsDir: string;
  resolveBlobPath(sha256: string): string;
  writeBlob(sha256: string, bytes: Uint8Array): void;
  readBlob(sha256: string): Uint8Array | undefined;
  hasBlob(sha256: string): boolean;
  deleteBlobIfExists(sha256: string): boolean;
}

export function createBlobStorage(dataDir: string): BlobStorage {
  const blobsDir = path.resolve(dataDir, 'blobs');
  fs.mkdirSync(blobsDir, { recursive: true });
  const normalizedPrefix = blobsDir.endsWith(path.sep) ? blobsDir : `${blobsDir}${path.sep}`;

  function resolveBlobPath(sha256: string): string {
    const normalized = typeof sha256 === 'string' ? sha256.toLowerCase() : '';
    if (!SHA256_RE.test(normalized)) {
      throw badRequest('Invalid SHA-256 blob identifier');
    }

    const candidate = path.resolve(blobsDir, `${normalized}.pdf`);
    const relative = path.relative(blobsDir, candidate);
    if (
      relative.startsWith('..') ||
      path.isAbsolute(relative) ||
      !candidate.startsWith(normalizedPrefix)
    ) {
      throw badRequest('Blob path escapes storage directory');
    }

    return candidate;
  }

  function writeBlob(sha256: string, bytes: Uint8Array): void {
    const targetPath = resolveBlobPath(sha256);
    if (fs.existsSync(targetPath)) {
      return;
    }

    const tempPath = path.resolve(blobsDir, `${sha256.toLowerCase()}.${randomUUID()}.tmp`);
    try {
      fs.writeFileSync(tempPath, bytes);
      try {
        fs.renameSync(tempPath, targetPath);
      } catch (renameErr) {
        if (fs.existsSync(targetPath)) {
          // Concurrent write of the exact same content-addressed hash already landed.
          fs.rmSync(tempPath, { force: true });
          return;
        }
        throw renameErr;
      }
    } catch (error) {
      fs.rmSync(tempPath, { force: true });
      throw error;
    }
  }

  function readBlob(sha256: string): Uint8Array | undefined {
    const targetPath = resolveBlobPath(sha256);
    if (!fs.existsSync(targetPath)) {
      return undefined;
    }
    const buf = fs.readFileSync(targetPath);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  function hasBlob(sha256: string): boolean {
    const targetPath = resolveBlobPath(sha256);
    return fs.existsSync(targetPath);
  }

  function deleteBlobIfExists(sha256: string): boolean {
    const targetPath = resolveBlobPath(sha256);
    if (!fs.existsSync(targetPath)) {
      return false;
    }
    fs.unlinkSync(targetPath);
    return true;
  }

  return {
    blobsDir,
    resolveBlobPath,
    writeBlob,
    readBlob,
    hasBlob,
    deleteBlobIfExists,
  };
}
