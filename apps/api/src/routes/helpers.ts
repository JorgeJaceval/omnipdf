import type { Request } from 'express';
import { badRequest } from '../errors.js';

export function getParam(req: Request, key: string): string {
  const value = req.params[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw badRequest(`Missing route parameter: ${key}`);
  }
  return value;
}

export function getQueryString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return undefined;
}

export function parseOptionalBooleanQuery(value: unknown, fieldName: string): boolean | undefined {
  const raw = getQueryString(value);
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'true' || lowered === '1') {
    return true;
  }
  if (lowered === 'false' || lowered === '0') {
    return false;
  }
  throw badRequest(`Invalid boolean query parameter "${fieldName}"`);
}

export function isDownloadFlag(value: unknown): boolean {
  const raw = getQueryString(value);
  if (!raw) {
    return false;
  }
  const lowered = raw.trim().toLowerCase();
  return lowered === '1' || lowered === 'true';
}
