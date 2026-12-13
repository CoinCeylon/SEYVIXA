// Server-side cryptographic verification for Firebase ID tokens (RS256 against Google's official X.509 certs).
// Zero external dependencies; follows https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library
import { createVerify } from "node:crypto";

export const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export type VerifiedFirebaseUser = {
  uid: string;
  email: string | null;
  name: string | null;
  provider: string;
};

export type CertMap = Record<string, string>;

export type FirebaseVerifierOptions = {
  projectId: string;
  now?: () => Date;
  fetchCerts?: () => Promise<{ certs: CertMap; maxAgeSeconds: number }>;
};

export class FirebaseAuthError extends Error {
  readonly code: "INVALID_TOKEN" | "EXPIRED_TOKEN" | "UNTRUSTED_KEY" | "CERTS_UNAVAILABLE";
  constructor(
    code: "INVALID_TOKEN" | "EXPIRED_TOKEN" | "UNTRUSTED_KEY" | "CERTS_UNAVAILABLE",
    message: string,
  ) {
    super(message);
    this.name = "FirebaseAuthError";
    this.code = code;
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  try {
    const raw = Buffer.from(segment, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new FirebaseAuthError("INVALID_TOKEN", "Malformed JWT segment");
  }
}

function parseMaxAge(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return 3600;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 86400) : 3600;
}

async function defaultFetchCerts(): Promise<{ certs: CertMap; maxAgeSeconds: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GOOGLE_CERTS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new FirebaseAuthError("CERTS_UNAVAILABLE", `Cert endpoint returned HTTP ${res.status}`);
    }
    const certs = (await res.json()) as CertMap;
    if (!certs || typeof certs !== "object") {
      throw new FirebaseAuthError("CERTS_UNAVAILABLE", "Invalid cert payload");
    }
    return { certs, maxAgeSeconds: parseMaxAge(res.headers.get("cache-control")) };
  } catch (err) {
    if (err instanceof FirebaseAuthError) throw err;
    throw new FirebaseAuthError("CERTS_UNAVAILABLE", "Failed to fetch Firebase public keys");
  } finally {
    clearTimeout(timer);
  }
}

export function createFirebaseTokenVerifier(options: FirebaseVerifierOptions) {
  const projectId = options.projectId.trim();
  const now = options.now ?? (() => new Date());
  const fetchCerts = options.fetchCerts ?? defaultFetchCerts;

  let cachedCerts: CertMap | null = null;
  let cacheExpiresAtMs = 0;

  async function getCertForKid(kid: string): Promise<string> {
    const nowMs = now().getTime();
    if (cachedCerts && nowMs < cacheExpiresAtMs && cachedCerts[kid]) {
      return cachedCerts[kid];
    }
    const fresh = await fetchCerts();
    cachedCerts = fresh.certs;
    cacheExpiresAtMs = nowMs + fresh.maxAgeSeconds * 1000;
    const cert = cachedCerts[kid];
    if (!cert) {
      throw new FirebaseAuthError("UNTRUSTED_KEY", "Unknown Firebase signing key id");
    }
    return cert;
  }

  return async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
    if (typeof idToken !== "string" || idToken.length < 20 || idToken.length > 16384) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Invalid token length");
    }
    const parts = idToken.split(".");
    if (parts.length !== 3) {
      throw new FirebaseAuthError("INVALID_TOKEN", "JWT must have three segments");
    }
    const [headerB64, payloadB64, signatureB64] = parts;
    const header = decodeBase64UrlJson(headerB64);
    const payload = decodeBase64UrlJson(payloadB64);

    if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length === 0) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Unsupported JWT algorithm or missing kid");
    }

    const expectedIss = `https://securetoken.google.com/${projectId}`;
    if (payload.aud !== projectId || payload.iss !== expectedIss) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Token audience or issuer mismatch");
    }

    const sub = payload.sub;
    if (typeof sub !== "string" || sub.length === 0 || sub.length > 128) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Invalid token subject");
    }

    const nowSec = Math.floor(now().getTime() / 1000);
    const exp = payload.exp;
    const iat = payload.iat;
    if (typeof exp !== "number" || exp <= nowSec) {
      throw new FirebaseAuthError("EXPIRED_TOKEN", "Firebase ID token has expired");
    }
    if (typeof iat !== "number" || iat > nowSec + 300) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Token issued-at timestamp is invalid");
    }
    if (typeof payload.auth_time === "number" && payload.auth_time > nowSec + 300) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Token auth_time is in the future");
    }

    const certPem = await getCertForKid(header.kid);
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(signatureB64, "base64url");
    const valid = verifier.verify(certPem, signature);
    if (!valid) {
      throw new FirebaseAuthError("INVALID_TOKEN", "Invalid Firebase token signature");
    }

    const firebaseClaim =
      typeof payload.firebase === "object" && payload.firebase !== null
        ? (payload.firebase as Record<string, unknown>)
        : null;
    const provider =
      typeof firebaseClaim?.sign_in_provider === "string"
        ? firebaseClaim.sign_in_provider
        : "firebase";

    return {
      uid: sub,
      email: typeof payload.email === "string" ? payload.email : null,
      name: typeof payload.name === "string" ? payload.name : null,
      provider,
    };
  };
}
