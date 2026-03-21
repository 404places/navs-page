import { NextRequest, NextResponse } from "next/server";

export const runtime = 'edge';

export async function GET(request: NextRequest) {
  const urlParams = request.nextUrl.searchParams;
  const targetUrl = urlParams.get("url");

  if (!targetUrl) {
    return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
  }

  let validUrl = targetUrl;
  if (!/^https?:\/\//i.test(validUrl)) {
    validUrl = `https://${validUrl}`;
  }

  try {
    const res = await fetch(validUrl, {
      // Add standard user-agent to prevent simple bot-blocks
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(5000), // 5 seconds timeout
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch status: ${res.status}`);
    }

    const html = await res.text();

    // Naive regex parsing is usually sufficient for standard metadata
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    let title = titleMatch ? titleMatch[1].trim() : "";
    // Clean up html entities (very basic)
    title = title.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

    let icon = "";
    
    // Check various icon formats
    const iconRegExps = [
      /<link[^>]+rel=["'](?:shortcut icon|icon|apple-touch-icon)["'][^>]+href=["'](.*?)["']/i,
      /<link[^>]+href=["'](.*?)["'][^>]+rel=["'](?:shortcut icon|icon|apple-touch-icon)["']/i
    ];

    for (const regex of iconRegExps) {
      const iconMatch = html.match(regex);
      if (iconMatch && iconMatch[1]) {
        icon = iconMatch[1];
        break;
      }
    }

    // Resolve relative icon URLs
    if (icon && !/^https?:\/\//i.test(icon)) {
      try {
        const base = new URL(validUrl);
        // handle absolute relative vs strictly relative
        icon = new URL(icon, base.origin).toString();
      } catch (e) {
        // Fallback
        icon = "";
      }
    }

    // If still no icon, try default favicon.ico
    if (!icon) {
      const base = new URL(validUrl);
      icon = `${base.origin}/favicon.ico`;
    }

    return NextResponse.json({
      title,
      icon,
    });
  } catch (error: any) {
    console.error(`Meta fetch error for ${validUrl}:`, error.message);
    return NextResponse.json(
      { error: "Failed to fetch metadata" },
      { status: 500 }
    );
  }
}
