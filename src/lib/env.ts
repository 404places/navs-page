import { getRequestContext } from '@cloudflare/next-on-pages';

export function getAdminPassword(): string | undefined {
  try {
    const env = getRequestContext().env as any;
    if (env && env.ADMIN_PASSWORD) return env.ADMIN_PASSWORD;
  } catch (e) {
    // Ignore when not in Cloudflare Pages environment
  }
  return process.env.ADMIN_PASSWORD;
}

export function getKV(): any {
  try {
    const env = getRequestContext().env as any;
    if (env && env.NAVS_KV) return env.NAVS_KV;
  } catch (e) {
    // Ignore when not in Cloudflare Pages environment
  }
  return process.env.NAVS_KV;
}
