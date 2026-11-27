interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
}

interface CloudflareEnv {
  NAVS_KV: KVNamespaceLike;
  ADMIN_PASSWORD?: string;
  QUOTA_VIEW_PASSWORD?: string;
  QUOTA_PUSH_TOKEN?: string;
  QUOTA_JWT_SECRET?: string;
}
