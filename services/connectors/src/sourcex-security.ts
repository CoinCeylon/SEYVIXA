// services/connectors/src/sourcex-security.ts — SourceX Network Security & SSRF Protection (Phase B, S4)
// Enforces:
// - HTTPS-only public URLs (no file:, http:, ftp:, data:, javascript:, or embedded credentials)
// - DNS resolution & private/loopback/link-local/metadata IP blocking on EVERY hop (DNS-pinned validation)
// - Manual redirect handling (max 3 hops) preventing redirect-based SSRF
// - Streaming byte caps: 256 KiB for HTML/text/JSON/CSV, 2 MiB for PDF/JPEG/PNG/WEBP
// - Binary magic-byte verification for multimodal documents

import { createHash } from "node:crypto";
import type { LookupAddress } from "node:dns";
import { lookup as dnsLookupDefault } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export const SOURCEX_TEXT_MAX_BYTES = 256 * 1024; // 256 KiB (preserves A4 cap)
export const SOURCEX_BINARY_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB (S4 approved multimodal cap)
export const SOURCEX_MAX_REDIRECTS = 3;
export const SOURCEX_DEFAULT_TIMEOUT_MS = 10_000;

const ALLOWED_TEXT_MIMES = new Set([
  "text/html",
  "text/plain",
  "text/csv",
  "application/json",
  "application/xhtml+xml",
]);

const ALLOWED_BINARY_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type SourceXSecurityErrorCode =
  | "INVALID_URL"
  | "UNSUPPORTED_SCHEME"
  | "CREDENTIALS_IN_URL"
  | "BLOCKED_PRIVATE_IP"
  | "DNS_RESOLUTION_FAILED"
  | "TOO_MANY_REDIRECTS"
  | "UNSUPPORTED_CONTENT_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "MAGIC_BYTE_MISMATCH"
  | "FETCH_TIMEOUT"
  | "UPSTREAM_HTTP_ERROR";

export class SourceXSecurityError extends Error {
  readonly code: SourceXSecurityErrorCode;
  constructor(code: SourceXSecurityErrorCode, message: string) {
    super(message);
    this.name = "SourceXSecurityError";
    this.code = code;
  }
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

/**
 * Returns true if an IPv4 or IPv6 address is loopback, private, link-local, cloud metadata,
 * CGNAT, multicast, unspecified, or IPv4-mapped private/reserved.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(ip);
  if (version === 0) return true; // Fail closed on unparseable IP

  if (version === 4) {
    const octets = parseIpv4Octets(ip);
    if (!octets) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 192 && b === 0) return true; // 192.0.0.0/24 & 192.0.2.0/24
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // IPv6
  if (ip === "::" || ip === "::1") return true;
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 ULA private
  if (ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
    return true; // fe80::/10 link-local
  }
  if (ip.startsWith("ff")) return true; // multicast
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice("::ffff:".length);
    return isBlockedIpAddress(mapped);
  }
  return false;
}

export type DnsLookupFn = (hostname: string) => Promise<LookupAddress[]>;

export async function validateAndResolvePublicUrl(
  rawUrl: string,
  dnsLookup?: DnsLookupFn
): Promise<{ url: URL; pinnedIp: string; family: number }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SourceXSecurityError("INVALID_URL", "Malformed URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new SourceXSecurityError(
      "UNSUPPORTED_SCHEME",
      `Only https: URLs are permitted (received ${parsed.protocol}).`
    );
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new SourceXSecurityError("CREDENTIALS_IN_URL", "URLs with embedded credentials are forbidden.");
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new SourceXSecurityError("BLOCKED_PRIVATE_IP", `Host ${host} is not a public destination.`);
  }

  // Direct IP literal check
  const bareHost = host.replace(/^\[|\]$/g, "");
  if (isIP(bareHost) !== 0) {
    if (isBlockedIpAddress(bareHost)) {
      throw new SourceXSecurityError("BLOCKED_PRIVATE_IP", `IP ${bareHost} is in a blocked private/reserved range.`);
    }
    return { url: parsed, pinnedIp: bareHost, family: isIP(bareHost) };
  }

  // Resolve all DNS records and fail closed if ANY record points to a private/blocked IP
  let records: LookupAddress[];
  try {
    records = dnsLookup
      ? await dnsLookup(host)
      : await dnsLookupDefault(host, { all: true, verbatim: true });
  } catch {
    throw new SourceXSecurityError("DNS_RESOLUTION_FAILED", `DNS resolution failed for ${host}.`);
  }

  if (!records || records.length === 0) {
    throw new SourceXSecurityError("DNS_RESOLUTION_FAILED", `No DNS records found for ${host}.`);
  }

  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new SourceXSecurityError(
        "BLOCKED_PRIVATE_IP",
        `DNS record for ${host} resolved to blocked address ${rec.address}.`
      );
    }
  }

  return { url: parsed, pinnedIp: records[0]!.address, family: records[0]!.family };
}

/**
 * Verifies file magic bytes match the declared binary MIME type (S4 secure document parsing).
 */
export function verifyMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.byteLength < 8) return false;
  switch (mimeType) {
    case "application/pdf":
      return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // %PDF-
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png":
      return (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/webp":
      return (
        bytes.byteLength >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    default:
      return false;
  }
}

export interface SafeFetchResult {
  original_url: string;
  final_url: string;
  resolved_ip: string;
  mime_type: string;
  is_binary: boolean;
  byte_length: number;
  content_sha256: string;
  retrieved_at: string;
  text?: string;
  base64_data?: string;
}

async function readStreamWithCap(res: Response, maxBytes: number): Promise<Uint8Array> {
  const cl = res.headers.get("content-length");
  if (cl !== null) {
    const declared = Number(cl);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel?.().catch(() => {});
      throw new SourceXSecurityError("PAYLOAD_TOO_LARGE", `Content-Length ${declared} exceeds ${maxBytes} byte limit.`);
    }
  }

  if (res.body !== null && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new SourceXSecurityError("PAYLOAD_TOO_LARGE", `Stream exceeded ${maxBytes} byte limit.`);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  }

  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw new SourceXSecurityError("PAYLOAD_TOO_LARGE", `Body ${buf.byteLength} exceeds ${maxBytes} byte limit.`);
  }
  return buf;
}

/**
 * Creates a custom net/tls lookup callback pinned strictly to a pre-validated public IP & family.
 * Eliminates TOCTOU DNS rebinding between URL validation and actual TCP/TLS socket connection.
 */
export function createPinnedDnsLookup(pinnedIp: string, family: number) {
  return (
    _hostname: string,
    options: { all?: boolean } | ((err: NodeJS.ErrnoException | null, address: string, family: number) => void),
    callback?: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void
  ) => {
    const cb = typeof options === "function" ? options : callback!;
    const all = typeof options === "object" && options !== null && options.all === true;
    if (all) {
      cb(null, [{ address: pinnedIp, family }] as unknown as string, family);
    } else {
      cb(null, pinnedIp, family);
    }
  };
}

/**
 * Performs an HTTPS GET request pinned to the exact pre-validated IP while preserving TLS SNI
 * and certificate hostname verification, enforcing streaming byte caps on the live socket.
 */
async function pinnedHttpsGet(params: {
  url: URL;
  pinnedIp: string;
  family: number;
  timeoutMs: number;
  textMax: number;
  binaryMax: number;
}): Promise<{
  status: number;
  location: string | null;
  mimeType: string;
  isBinary: boolean;
  bytes: Uint8Array;
}> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishErr = (err: Error) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    };
    const req = httpsRequest(
      {
        hostname: params.url.hostname,
        port: params.url.port ? Number(params.url.port) : 443,
        path: `${params.url.pathname}${params.url.search}`,
        method: "GET",
        servername: params.url.hostname,
        rejectUnauthorized: true,
        lookup: createPinnedDnsLookup(params.pinnedIp, params.family) as never,
        headers: {
          host: params.url.host,
          "user-agent": "SEYVIXA-SourceX/1.0 (+https://seyvixa.example)",
          accept: "text/html,application/json,text/plain,text/csv,application/pdf,image/jpeg,image/png,image/webp",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : null;
        if (status >= 300 && status < 400) {
          res.resume();
          settled = true;
          resolve({ status, location, mimeType: "", isBinary: false, bytes: new Uint8Array(0) });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          finishErr(new SourceXSecurityError("UPSTREAM_HTTP_ERROR", `Upstream returned HTTP ${status}`));
          return;
        }
        const rawCt = String(res.headers["content-type"] ?? "text/plain").split(";")[0]!.trim().toLowerCase();
        const isBinary = ALLOWED_BINARY_MIMES.has(rawCt);
        const isText = ALLOWED_TEXT_MIMES.has(rawCt);
        if (!isBinary && !isText) {
          res.destroy();
          finishErr(new SourceXSecurityError("UNSUPPORTED_CONTENT_TYPE", `Unsupported content-type: ${rawCt}`));
          return;
        }
        const maxBytes = isBinary ? params.binaryMax : params.textMax;
        const declared = Number(res.headers["content-length"] ?? "NaN");
        if (Number.isFinite(declared) && declared > maxBytes) {
          res.destroy();
          finishErr(new SourceXSecurityError("PAYLOAD_TOO_LARGE", `Content-Length ${declared} exceeds ${maxBytes} byte limit.`));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            res.destroy();
            finishErr(new SourceXSecurityError("PAYLOAD_TOO_LARGE", `Stream exceeded ${maxBytes} byte limit.`));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (!settled) {
            settled = true;
            resolve({ status, location, mimeType: rawCt, isBinary, bytes: new Uint8Array(Buffer.concat(chunks)) });
          }
        });
        res.on("error", (err) => finishErr(new SourceXSecurityError("UPSTREAM_HTTP_ERROR", err.message)));
      }
    );

    req.setTimeout(params.timeoutMs, () => {
      req.destroy();
      finishErr(new SourceXSecurityError("FETCH_TIMEOUT", `Fetch timed out after ${params.timeoutMs}ms`));
    });
    req.on("error", (err) => {
      if (err instanceof SourceXSecurityError) finishErr(err);
      else finishErr(new SourceXSecurityError("UPSTREAM_HTTP_ERROR", err.message));
    });
    req.end();
  });
}

/**
 * Safely fetches a public HTTPS supplier resource with true DNS-pinned sockets (when using default
 * network transport), DNS validation on every redirect hop, streaming size limits (256 KiB text / 2 MiB binary),
 * and magic-byte verification.
 */
export async function safeFetchPublicUrl(
  rawUrl: string,
  options?: {
    fetchFn?: typeof globalThis.fetch;
    dnsLookup?: DnsLookupFn;
    timeoutMs?: number;
    maxRedirects?: number;
    textMaxBytes?: number;
    binaryMaxBytes?: number;
  }
): Promise<SafeFetchResult> {
  const maxRedirects = options?.maxRedirects ?? SOURCEX_MAX_REDIRECTS;
  const timeoutMs = options?.timeoutMs ?? SOURCEX_DEFAULT_TIMEOUT_MS;
  const textMax = options?.textMaxBytes ?? SOURCEX_TEXT_MAX_BYTES;
  const binaryMax = options?.binaryMaxBytes ?? SOURCEX_BINARY_MAX_BYTES;

  let currentUrl = rawUrl;
  let lastResolvedIp = "";

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const resolved = await validateAndResolvePublicUrl(currentUrl, options?.dnsLookup);
    lastResolvedIp = resolved.pinnedIp;

    if (!options?.fetchFn) {
      // Production path: true DNS-pinned node:https socket (immune to DNS rebinding TOCTOU)
      const pinnedRes = await pinnedHttpsGet({
        url: resolved.url,
        pinnedIp: resolved.pinnedIp,
        family: resolved.family,
        timeoutMs,
        textMax,
        binaryMax,
      });
      if (pinnedRes.status >= 300 && pinnedRes.status < 400) {
        if (!pinnedRes.location || hop === maxRedirects) {
          throw new SourceXSecurityError("TOO_MANY_REDIRECTS", `Redirect limit (${maxRedirects}) exceeded or missing Location.`);
        }
        currentUrl = new URL(pinnedRes.location, resolved.url).toString();
        continue;
      }
      if (pinnedRes.isBinary && !verifyMagicBytes(pinnedRes.bytes, pinnedRes.mimeType)) {
        throw new SourceXSecurityError(
          "MAGIC_BYTE_MISMATCH",
          `Binary payload magic bytes do not match declared MIME type ${pinnedRes.mimeType}.`
        );
      }
      const sha256 = createHash("sha256").update(pinnedRes.bytes).digest("hex");
      return {
        original_url: rawUrl,
        final_url: resolved.url.toString(),
        resolved_ip: lastResolvedIp,
        mime_type: pinnedRes.mimeType,
        is_binary: pinnedRes.isBinary,
        byte_length: pinnedRes.bytes.byteLength,
        content_sha256: sha256,
        retrieved_at: new Date().toISOString(),
        ...(pinnedRes.isBinary
          ? { base64_data: Buffer.from(pinnedRes.bytes).toString("base64") }
          : { text: new TextDecoder("utf-8", { fatal: false }).decode(pinnedRes.bytes) }),
      };
    }

    const doFetch = options.fetchFn;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await doFetch(resolved.url.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": "SEYVIXA-SourceX/1.0 (+https://seyvixa.example)",
          accept: "text/html,application/json,text/plain,text/csv,application/pdf,image/jpeg,image/png,image/webp",
        },
      });
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === "AbortError";
      throw new SourceXSecurityError(
        isAbort ? "FETCH_TIMEOUT" : "UPSTREAM_HTTP_ERROR",
        isAbort ? `Fetch timed out after ${timeoutMs}ms` : String(err)
      );
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel?.().catch(() => {});
      if (!location || hop === maxRedirects) {
        throw new SourceXSecurityError("TOO_MANY_REDIRECTS", `Redirect limit (${maxRedirects}) exceeded or missing Location.`);
      }
      currentUrl = new URL(location, resolved.url).toString();
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      throw new SourceXSecurityError("UPSTREAM_HTTP_ERROR", `Upstream returned HTTP ${res.status}`);
    }

    const rawContentType = (res.headers.get("content-type") ?? "text/plain").split(";")[0]!.trim().toLowerCase();
    const isBinary = ALLOWED_BINARY_MIMES.has(rawContentType);
    const isText = ALLOWED_TEXT_MIMES.has(rawContentType);
    if (!isBinary && !isText) {
      await res.body?.cancel?.().catch(() => {});
      throw new SourceXSecurityError("UNSUPPORTED_CONTENT_TYPE", `Unsupported content-type: ${rawContentType}`);
    }

    const bytes = await readStreamWithCap(res, isBinary ? binaryMax : textMax);
    if (isBinary && !verifyMagicBytes(bytes, rawContentType)) {
      throw new SourceXSecurityError(
        "MAGIC_BYTE_MISMATCH",
        `Binary payload magic bytes do not match declared MIME type ${rawContentType}.`
      );
    }

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return {
      original_url: rawUrl,
      final_url: resolved.url.toString(),
      resolved_ip: lastResolvedIp,
      mime_type: rawContentType,
      is_binary: isBinary,
      byte_length: bytes.byteLength,
      content_sha256: sha256,
      retrieved_at: new Date().toISOString(),
      ...(isBinary
        ? { base64_data: Buffer.from(bytes).toString("base64") }
        : { text: new TextDecoder("utf-8", { fatal: false }).decode(bytes) }),
    };
  }

  throw new SourceXSecurityError("TOO_MANY_REDIRECTS", "Exceeded maximum redirects.");
}
