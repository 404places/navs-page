import { NextRequest, NextResponse } from "next/server";
import { getQuotaViewPassword } from "@/lib/env";
import {
  applySecurityHeaders,
  checkRateLimit,
  ensureCsrfCookie,
  getClientIdentifier,
  setSessionCookie,
  signQuotaSessionToken,
  verifyCsrfRequest,
  verifyQuotaSessionCookie,
  verifyQuotaViewPassword,
} from "@/lib/quota-auth";

export const runtime = "edge";

// TODO(security): For multi-user or higher-sensitivity deployments, upgrade from
// shared password verification to OAuth/OIDC + MFA with per-user salted Argon2/scrypt hashes.

export async function GET(request: NextRequest) {
  const configured = Boolean(getQuotaViewPassword());
  const session = configured ? await verifyQuotaSessionCookie(request) : { valid: false as const };

  const response = NextResponse.json({
    authenticated: session.valid,
    configured,
  });
  const csrfToken = ensureCsrfCookie(request, response);
  response.headers.set("X-CSRF-Token", csrfToken);
  return applySecurityHeaders(response);
}

export async function POST(request: NextRequest) {
  const clientId = getClientIdentifier(request);
  const rate = await checkRateLimit("quota_login", clientId, 10, 15 * 60);
  if (!rate.allowed) {
    const res = NextResponse.json(
      { error: "尝试次数过多，请稍后再试" },
      { status: 429 },
    );
    res.headers.set("Retry-After", String(rate.retryAfterSeconds));
    return applySecurityHeaders(res);
  }

  const csrfValid = await verifyCsrfRequest(request);
  if (!csrfValid) {
    return applySecurityHeaders(
      NextResponse.json({ error: "安全校验失败，请刷新页面后重试" }, { status: 403 }),
    );
  }

  let password = "";
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body?.password === "string") {
      password = body.password;
    }
  } catch {
    return applySecurityHeaders(
      NextResponse.json({ error: "请求格式错误" }, { status: 400 }),
    );
  }

  if (!password || password.length > 256) {
    return applySecurityHeaders(
      NextResponse.json({ error: "请输入有效的访问密码" }, { status: 400 }),
    );
  }

  const result = await verifyQuotaViewPassword(password);
  if (!result.configured) {
    return applySecurityHeaders(
      NextResponse.json(
        { error: "服务端尚未配置 QUOTA_VIEW_PASSWORD 或 ADMIN_PASSWORD" },
        { status: 503 },
      ),
    );
  }

  if (!result.valid) {
    return applySecurityHeaders(
      NextResponse.json({ error: "访问密码错误" }, { status: 401 }),
    );
  }

  const signed = await signQuotaSessionToken();
  if (!signed) {
    return applySecurityHeaders(
      NextResponse.json({ error: "会话签发失败，请检查服务端配置" }, { status: 503 }),
    );
  }

  const response = NextResponse.json({ authenticated: true });
  setSessionCookie(response, request, signed.token);
  const csrfToken = ensureCsrfCookie(request, response);
  response.headers.set("X-CSRF-Token", csrfToken);
  return applySecurityHeaders(response);
}
