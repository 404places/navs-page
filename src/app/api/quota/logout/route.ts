import { NextRequest, NextResponse } from "next/server";
import {
  applySecurityHeaders,
  clearSessionCookie,
  revokeQuotaSessionJti,
  verifyCsrfRequest,
  verifyQuotaSessionCookie,
} from "@/lib/quota-auth";

export const runtime = "edge";

export async function POST(request: NextRequest) {
  const csrfValid = await verifyCsrfRequest(request);
  if (!csrfValid) {
    return applySecurityHeaders(
      NextResponse.json({ error: "安全校验失败，请刷新页面后重试" }, { status: 403 }),
    );
  }

  const session = await verifyQuotaSessionCookie(request);
  if (session.valid) {
    await revokeQuotaSessionJti(session.jti);
  }

  const response = NextResponse.json({ authenticated: false });
  clearSessionCookie(response, request);
  return applySecurityHeaders(response);
}
