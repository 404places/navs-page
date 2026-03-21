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
    let fetchSuccess = false;
    let html = "";

    try {
      const res = await fetch(validUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'Referer': 'https://www.google.com/',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'cross-site',
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(5000), // 5 seconds timeout
      });

      if (res.ok) {
        html = await res.text();
        fetchSuccess = true;
      }
    } catch (fetchErr) {
      console.warn(`Initial fetch failed for ${validUrl}, falling back to defaults.`);
    }

    let title = "";
    let icon = "";

    if (fetchSuccess && html) {
      // Naive regex parsing is usually sufficient for standard metadata
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      title = titleMatch ? titleMatch[1].trim() : "";
      // Clean up html entities (very basic)
      title = title.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      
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
    }

    // Fallback: If still no icon, use google favicons service
    if (!icon) {
      try {
        const base = new URL(validUrl);
        icon = `https://www.google.com/s2/favicons?domain=${base.hostname}&sz=128`;
      } catch (e) {
        icon = "";
      }
    }

    // Fallback: If no title, use hostname
    if (!title) {
      try {
        const base = new URL(validUrl);
        title = base.hostname;
      } catch (e) {
        title = validUrl;
      }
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
