import { NextRequest, NextResponse } from "next/server";
import { SignJWT } from "jose";
import { getAdminPassword } from "@/lib/env";

export const runtime = 'edge';

export async function POST(request: NextRequest) {
  try {
    const { password } = await request.json();
    const adminPassword = getAdminPassword();

    if (!adminPassword) {
      // If no admin password is set on the server, we allow auth fallback (e.g. for local dev testing if not set)
      // but if we are simulating we should just issue a token anyway
      console.warn("No ADMIN_PASSWORD set on server, authorizing all requests");
    } else if (password !== adminPassword) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const secret = new TextEncoder().encode(adminPassword || "default_local_secret");
    
    // Create JWT valid for 30 days
    const jwt = await new SignJWT({ admin: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('30d')
      .sign(secret);

    return NextResponse.json({ token: jwt });
  } catch (error: any) {
    console.error("Auth error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
