import { NextRequest, NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import {
  getKV,
  getQuotaJwtSecret,
  getQuotaPushToken,
  getQuotaViewPassword,
} from "@/lib/env";

export const QUOTA_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const HTTPS_SESSION_COOKIE = "__Host-ag_quota_session";
export const LOCAL_SESSION_COOKIE = "ag_quota_session";
export const HTTPS_CSRF_COOKIE = "__Host-ag_quota_csrf";
export const LOCAL_CSRF_COOKIE = "ag_quota_csrf";

const REVOKED_JTI_PREFIX = "ag_quota:revoked:";
const RATE_LIMIT_PREFIX = "ag_quota:rl:";

// In-memory rate limit fallback when KV is unavailable in local dev
const memoryRateLimits = new Map<string, { count: number; resetAt: number }>();

export function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0].trim().toLowerCase() === "https";
  }
  return request.nextUrl.protocol === "https:";
}

export function getSessionCookieName(request: NextRequest): string {
  return isHttpsRequest(request) ? HTTPS_SESSION_COOKIE : LOCAL_SESSION_COOKIE;
}

export function getCsrfCookieName(request: NextRequest): string {
  return isHttpsRequest(request) ? HTTPS_CSRF_COOKIE : LOCAL_CSRF_COOKIE;
}

/**
 * Constant-time equality check using SHA-256 digests via Web Crypto API.
 * Hashing both inputs ensures fixed-length comparison so neither secret
 * content nor length leaks via timing.
 */
export async function timingSafeSecretEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

async function deriveSigningKey(): Promise<Uint8Array | null> {
  const secret = getQuotaJwtSecret();
  if (!secret) return null;
  // Derive a 256-bit key dedicated to quota sessions via SHA-256 domain separation
  const data = new TextEncoder().encode(`ag_quota_jwt_v1:${secret}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

export function generateRandomHex(bytesLength = 24): string {
  const bytes = new Uint8Array(bytesLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signQuotaSessionToken(): Promise<{ token: string; jti: string } | null> {
  const key = await deriveSigningKey();
  if (!key) return null;
  const jti = generateRandomHex(16);
  const token = await new SignJWT({ scope: "quota:view" })
    .setProtectedHeader({ alg: "HS256" })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${QUOTA_SESSION_TTL_SECONDS}s`)
    .sign(key);
  return { token, jti };
}

export async function verifyQuotaSessionCookie(
  request: NextRequest,
): Promise<{ valid: true; jti: string } | { valid: false }> {
  const key = await deriveSigningKey();
  if (!key) return { valid: false };

  const cookieName = getSessionCookieName(request);
  const token =
    request.cookies.get(cookieName)?.value ??
    request.cookies.get(HTTPS_SESSION_COOKIE)?.value ??
    request.cookies.get(LOCAL_SESSION_COOKIE)?.value;

  if (!token) return { valid: false };

  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
    });
    if (payload.scope !== "quota:view" || typeof payload.jti !== "string" || !payload.jti) {
      return { valid: false };
    }

    const kv = getKV();
    if (kv) {
      const revoked = await kv.get(`${REVOKED_JTI_PREFIX}${payload.jti}`);
      if (revoked) {
        return { valid: false };
      }
    }

    return { valid: true, jti: payload.jti };
  } catch {
    return { valid: false };
  }
}

export async function revokeQuotaSessionJti(jti: string): Promise<void> {
  const kv = getKV();
  if (!kv || !jti) return;
  try {
    await kv.put(`${REVOKED_JTI_PREFIX}${jti}`, "1", {
      expirationTtl: QUOTA_SESSION_TTL_SECONDS,
    });
  } catch {
    // Non-fatal: cookie will still be cleared client-side
  }
}

export async function verifyQuotaViewPassword(candidate: string): Promise<{
  configured: boolean;
  valid: boolean;
}> {
  const expected = getQuotaViewPassword();
  if (!expected) {
    return { configured: false, valid: false };
  }
  const valid = await timingSafeSecretEqual(candidate, expected);
  return { configured: true, valid };
}

export async function verifyQuotaPushAuthorization(request: NextRequest): Promise<{
  configured: boolean;
  valid: boolean;
}> {
  const expected = getQuotaPushToken();
  if (!expected) {
    return { configured: false, valid: false };
  }
  const header = request.headers.get("Authorization");
  if (!header || !header.startsWith("Bearer ")) {
    return { configured: true, valid: false };
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return { configured: true, valid: false };
  }
  const valid = await timingSafeSecretEqual(token, expected);
  return { configured: true, valid };
}

export function setSessionCookie(response: NextResponse, request: NextRequest, token: string): void {
  const secure = isHttpsRequest(request);
  response.cookies.set({
    name: getSessionCookieName(request),
    value: token,
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: QUOTA_SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse, request: NextRequest): void {
  const secure = isHttpsRequest(request);
  for (const name of [getSessionCookieName(request), HTTPS_SESSION_COOKIE, LOCAL_SESSION_COOKIE]) {
    response.cookies.set({
      name,
      value: "",
      httpOnly: true,
      secure: name.startsWith("__Host-") ? true : secure,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
}

export function ensureCsrfCookie(request: NextRequest, response: NextResponse): string {
  const cookieName = getCsrfCookieName(request);
  const existing = request.cookies.get(cookieName)?.value;
  if (existing && /^[a-f0-9]{32,128}$/.test(existing)) {
    return existing;
  }
  const token = generateRandomHex(24);
  const secure = isHttpsRequest(request);
  response.cookies.set({
    name: cookieName,
    value: token,
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: QUOTA_SESSION_TTL_SECONDS,
  });
  return token;
}

export async function verifyCsrfRequest(request: NextRequest): Promise<boolean> {
  // Check same-origin header when present
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const expectedHost = (request.headers.get("host") || request.nextUrl.host).toLowerCase();
      const expectedProto = isHttpsRequest(request) ? "https:" : "http:";
      if (originUrl.host.toLowerCase() !== expectedHost || originUrl.protocol !== expectedProto) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const cookieName = getCsrfCookieName(request);
  const cookieToken = request.cookies.get(cookieName)?.value;
  const headerToken = request.headers.get("x-csrf-token");

  if (!cookieToken || !headerToken) {
    return false;
  }

  return timingSafeSecretEqual(cookieToken, headerToken);
}

export function getClientIdentifier(request: NextRequest): string {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim().slice(0, 64);
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return "local";
}

/**
 * Simple fixed-window rate limiter backed by KV (or in-memory fallback in local dev).
 */
export async function checkRateLimit(
  bucket: string,
  identifier: string,
  maxRequests: number,
  windowSeconds: number,
  options?: { persistToKv?: boolean },
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const windowSlot = Math.floor(now / (windowSeconds * 1000));
  const key = `${RATE_LIMIT_PREFIX}${bucket}:${identifier}:${windowSlot}`;
  const retryAfterSeconds = Math.max(1, windowSeconds - Math.floor((now / 1000) % windowSeconds));

  const persistToKv = options?.persistToKv ?? true;
  const kv = persistToKv ? getKV() : null;
  if (kv) {
    try {
      const currentRaw = await kv.get(key);
      const current = currentRaw ? Number.parseInt(currentRaw, 10) || 0 : 0;
      if (current >= maxRequests) {
        return { allowed: false, retryAfterSeconds };
      }
      await kv.put(key, String(current + 1), {
        expirationTtl: windowSeconds + 60,
      });
      return { allowed: true, retryAfterSeconds: 0 };
    } catch {
      // Fall through to memory limiter on transient KV error
    }
  }

  const entry = memoryRateLimits.get(key);
  if (!entry || entry.resetAt <= now) {
    memoryRateLimits.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSeconds };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function applySecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return response;
}
