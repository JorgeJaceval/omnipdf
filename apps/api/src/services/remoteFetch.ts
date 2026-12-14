import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { MAX_PDF_BYTES } from '@omnipdf/shared';

export interface RemotePdfFetchResult {
  bytes: Uint8Array;
  filename?: string;
}

export type RemotePdfFetcher = (
  url: string,
  options?: { maxBytes?: number; timeoutMs?: number },
) => Promise<RemotePdfFetchResult>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (n < 0 || n > 255) {
      return null;
    }
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc;
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToUint32(ip);
  if (n === null) {
    return true;
  }
  const b0 = (n >>> 24) & 0xff;
  const b1 = (n >>> 16) & 0xff;

  if (b0 === 0) return true; // 0.0.0.0/8 "this network"
  if (b0 === 10) return true; // 10.0.0.0/8 RFC1918
  if (b0 === 100 && b1 >= 64 && b1 <= 127) return true; // 100.64.0.0/10 CGNAT
  if (b0 === 127) return true; // 127.0.0.0/8 loopback
  if (b0 === 169 && b1 === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // 172.16.0.0/12 RFC1918
  if (b0 === 192 && b1 === 0 && ((n >>> 8) & 0xff) === 0) return true; // 192.0.0.0/24
  if (b0 === 192 && b1 === 0 && ((n >>> 8) & 0xff) === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (b0 === 192 && b1 === 168) return true; // 192.168.0.0/16 RFC1918
  if (b0 === 198 && (b1 === 18 || b1 === 19)) return true; // 198.18.0.0/15 benchmarking
  if (b0 === 198 && b1 === 51 && ((n >>> 8) & 0xff) === 100) return true; // 198.51.100.0/24
  if (b0 === 203 && b1 === 0 && ((n >>> 8) & 0xff) === 113) return true; // 203.0.113.0/24
  if (b0 >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const normalized = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const zoneIdx = normalized.indexOf('%');
  const ip = zoneIdx >= 0 ? normalized.slice(0, zoneIdx) : normalized;

  const ipVersion = net.isIP(ip);
  if (ipVersion === 4) {
    return isPrivateIpv4(ip);
  }
  if (ipVersion !== 6) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateIpv4(tail);
    }
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
    if (hexMatch && hexMatch[1] && hexMatch[2]) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateIpv4(dotted);
    }
  }

  if (ip === '::' || ip === '::1') {
    return true; // unspecified / loopback
  }
  // fc00::/7 unique local addresses (fc00..fdff)
  if (ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  // fe80::/10 link-local (fe80..febf)
  if (/^fe[89ab]/i.test(ip)) {
    return true;
  }
  // ff00::/8 multicast
  if (ip.startsWith('ff')) {
    return true;
  }
  // 2001:db8::/32 documentation
  if (ip.startsWith('2001:db8:')) {
    return true;
  }
  // 64:ff9b::/96 NAT64 or 100::/64 discard
  if (ip.startsWith('64:ff9b:') || ip.startsWith('100:')) {
    return true;
  }

  return false;
}

export async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid remote PDF URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS remote PDF URLs are allowed');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Credentials inside remote PDF URLs are not allowed');
  }

  const hostname = parsed.hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (
    hostname.length === 0 ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost')
  ) {
    throw new Error(`Remote host "${hostname}" is not permitted`);
  }

  const strippedIp = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(strippedIp) !== 0) {
    if (isPrivateOrReservedIp(strippedIp)) {
      throw new Error(`Remote IP "${strippedIp}" is private or reserved`);
    }
    return parsed;
  }

  const resolved = await lookup(hostname, { all: true, verbatim: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`Could not resolve remote host "${hostname}"`);
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error(`Remote host "${hostname}" resolved to a private or reserved IP address`);
    }
  }

  return parsed;
}

function extractFilenameFromHeadersOrUrl(
  contentDisposition: string | null,
  url: URL,
): string | undefined {
  if (contentDisposition) {
    const utfMatch = /filename\*=UTF-8''([^;\r\n]+)/i.exec(contentDisposition);
    if (utfMatch && utfMatch[1]) {
      try {
        return decodeURIComponent(utfMatch[1].trim());
      } catch {
        // Fallback to plain filename match below.
      }
    }
    const plainMatch = /filename="?([^";\r\n]+)"?/i.exec(contentDisposition);
    if (plainMatch && plainMatch[1]) {
      return plainMatch[1].trim();
    }
  }

  const segment = url.pathname.split('/').filter(Boolean).pop();
  if (segment && segment.trim().length > 0) {
    try {
      return decodeURIComponent(segment.trim());
    } catch {
      return segment.trim();
    }
  }
  return undefined;
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      throw new Error(`Remote PDF exceeds maximum allowed size (${maxBytes} bytes)`);
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Remote PDF exceeds maximum allowed size (${maxBytes} bytes)`);
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Remote PDF exceeds maximum allowed size (${maxBytes} bytes)`);
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function fetchRemotePdfBytes(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<RemotePdfFetchResult> {
  const maxBytes = options.maxBytes ?? MAX_PDF_BYTES;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxRedirects = 3;

  let currentUrl = await assertSafeRemoteUrl(rawUrl);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.1',
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error(`Remote server returned redirect (${response.status}) without Location`);
      }
      if (hop === maxRedirects) {
        throw new Error('Too many redirects while downloading remote PDF');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertSafeRemoteUrl(nextUrl);
      continue;
    }

    if (!response.ok) {
      throw new Error(`Failed to download remote PDF (HTTP ${response.status})`);
    }

    const bytes = await readResponseWithLimit(response, maxBytes);
    const filename = extractFilenameFromHeadersOrUrl(
      response.headers.get('content-disposition'),
      currentUrl,
    );

    return {
      bytes,
      ...(filename !== undefined ? { filename } : {}),
    };
  }

  throw new Error('Too many redirects while downloading remote PDF');
}
