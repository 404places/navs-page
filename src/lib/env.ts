import { getRequestContext } from '@cloudflare/next-on-pages';

function readEnvVar(name: string): string | undefined {
  try {
    const env = getRequestContext().env as unknown as Record<string, unknown> | undefined;
    const value = env?.[name];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  } catch {
    // Ignore when not running inside Cloudflare Pages runtime
  }
  const fallback = process.env[name];
  return typeof fallback === 'string' && fallback.length > 0 ? fallback : undefined;
}

export function getAdminPassword(): string | undefined {
  return readEnvVar('ADMIN_PASSWORD');
}

export function getQuotaViewPassword(): string | undefined {
  return readEnvVar('QUOTA_VIEW_PASSWORD') ?? readEnvVar('ADMIN_PASSWORD');
}

export function getQuotaPushToken(): string | undefined {
  return readEnvVar('QUOTA_PUSH_TOKEN');
}

export function getQuotaJwtSecret(): string | undefined {
  return readEnvVar('QUOTA_JWT_SECRET') ?? getQuotaViewPassword();
}

export interface KVNamespaceBinding {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
}

export function getKV(): KVNamespaceBinding | undefined {
  try {
    const env = getRequestContext().env as unknown as Record<string, unknown> | undefined;
    if (env && env.NAVS_KV) return env.NAVS_KV as KVNamespaceBinding;
  } catch {
    // Ignore when not in Cloudflare Pages environment
  }
  return (process.env as unknown as Record<string, unknown>).NAVS_KV as KVNamespaceBinding | undefined;
}
