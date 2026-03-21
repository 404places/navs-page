import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getAdminPassword, getKV } from "@/lib/env";

export const runtime = 'edge';

export async function GET(request: NextRequest) {
  try {
    const kv = getKV();
    
    if (!kv) {
      console.warn("NAVS_KV binding not found. Serving empty remote data.");
      return NextResponse.json({ items: [], groups: [] });
    }

    // Fetch items and groups in parallel
    const [itemsStr, groupsStr] = await Promise.all([
      kv.get("nav_custom_items"),
      kv.get("nav_custom_groups"),
    ]);

    let items = [];
    let groups = [];

    if (itemsStr) {
      try { items = JSON.parse(itemsStr); } catch (e) { console.error("Failed to parse KV items", e); }
    }
    if (groupsStr) {
      try { groups = JSON.parse(groupsStr); } catch (e) { console.error("Failed to parse KV groups", e); }
    }
    
    return NextResponse.json({
      items: Array.isArray(items) ? items : [],
      groups: Array.isArray(groups) ? groups : [],
    });
  } catch (error: any) {
    console.error("GET /api/nav error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminPassword = getAdminPassword();
    
    // Verify JWT if a password is set on the server
    if (adminPassword) {
      const authHeader = request.headers.get("Authorization");
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return NextResponse.json({ error: "Missing or invalid token" }, { status: 401 });
      }

      const token = authHeader.split(" ")[1];
      try {
        const secret = new TextEncoder().encode(adminPassword);
        await jwtVerify(token, secret);
      } catch (e) {
        return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
      }
    }

    const body = await request.json();
    const { items, groups } = body;

    if (!Array.isArray(items)) {
      return NextResponse.json({ error: "Invalid data format: items must be array" }, { status: 400 });
    }

    const kv = getKV();
    
    if (!kv) {
      console.warn("NAVS_KV binding not found. Local dev mode, data not persisted to KV.");
      return NextResponse.json({ success: true, simulated: true });
    }

    // Write items and groups in parallel
    const writes: Promise<void>[] = [kv.put("nav_custom_items", JSON.stringify(items))];
    if (Array.isArray(groups)) {
      writes.push(kv.put("nav_custom_groups", JSON.stringify(groups)));
    }
    await Promise.all(writes);

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("POST /api/nav error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
