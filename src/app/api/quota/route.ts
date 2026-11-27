import { NextRequest, NextResponse } from "next/server";
import { getKV } from "@/lib/env";
import {
  MAX_ACCOUNTS,
  MAX_PAYLOAD_BYTES,
  QuotaAccountRecord,
  QuotaHistoryPoint,
  QuotaSnapshot,
  appendHistorySnapshot,
  normalizeQuotaPayload,
  pruneHistory,
} from "@/lib/quota";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientIdentifier,
  verifyQuotaPushAuthorization,
  verifyQuotaSessionCookie,
} from "@/lib/quota-auth";

export const runtime = "edge";

const KV_LEGACY_LATEST_KEY = "ag_quota:latest";
const KV_LEGACY_HISTORY_KEY = "ag_quota:history";
const KV_ACCOUNTS_INDEX_KEY = "ag_quota:accounts";
const kvAccountLatestKey = (accountId: string) => `ag_quota:acc:${accountId}:latest`;
const kvAccountHistoryKey = (accountId: string) => `ag_quota:acc:${accountId}:history`;

interface MemoryAccountStore {
  accounts: Record<string, { latest: QuotaSnapshot; history: QuotaHistoryPoint[] }>;
}

function getMemoryStore(): MemoryAccountStore {
  const g = globalThis as unknown as { __agQuotaAccountsMem?: MemoryAccountStore };
  if (!g.__agQuotaAccountsMem) {
    g.__agQuotaAccountsMem = { accounts: {} };
  }
  return g.__agQuotaAccountsMem;
}

function parseJsonSafe<T>(raw: unknown): T | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readAllAccounts(nowMs: number): Promise<QuotaAccountRecord[]> {
  const kv = getKV();
  if (!kv) {
    const mem = getMemoryStore();
    return Object.entries(mem.accounts)
      .map(([accountId, entry]) => ({
        accountId,
        latest: entry.latest,
        history: pruneHistory(entry.history, nowMs),
      }))
      .sort((a, b) => Date.parse(b.latest.updatedAt) - Date.parse(a.latest.updatedAt));
  }

  const indexRaw = await kv.get(KV_ACCOUNTS_INDEX_KEY);
  const indexIds = parseJsonSafe<unknown>(indexRaw);
  const accountIds = Array.isArray(indexIds)
    ? indexIds.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, MAX_ACCOUNTS)
    : [];

  if (accountIds.length > 0) {
    const records = await Promise.all(
      accountIds.map(async (accountId): Promise<QuotaAccountRecord | null> => {
        const [latestRaw, historyRaw] = await Promise.all([
          kv.get(kvAccountLatestKey(accountId)),
          kv.get(kvAccountHistoryKey(accountId)),
        ]);
        const latest = parseJsonSafe<QuotaSnapshot>(latestRaw);
        if (!latest) return null;
        const parsedHistory = parseJsonSafe<QuotaHistoryPoint[]>(historyRaw);
        return {
          accountId,
          latest,
          history: pruneHistory(Array.isArray(parsedHistory) ? parsedHistory : [], nowMs),
        };
      }),
    );

    const valid = records.filter((r): r is QuotaAccountRecord => r !== null);
    valid.sort((a, b) => Date.parse(b.latest.updatedAt) - Date.parse(a.latest.updatedAt));
    if (valid.length > 0) return valid;
  }

  // Fallback for legacy single-account KV keys
  const [legacyLatestRaw, legacyHistoryRaw] = await Promise.all([
    kv.get(KV_LEGACY_LATEST_KEY),
    kv.get(KV_LEGACY_HISTORY_KEY),
  ]);
  const legacyLatest = parseJsonSafe<QuotaSnapshot>(legacyLatestRaw);
  if (!legacyLatest) return [];
  const legacyHistory = parseJsonSafe<QuotaHistoryPoint[]>(legacyHistoryRaw);
  const fallbackId = legacyLatest.account?.id || "default";
  return [
    {
      accountId: fallbackId,
      latest: {
        ...legacyLatest,
        account: {
          id: fallbackId,
          label: legacyLatest.account?.label || "主账号",
          maskedEmail: legacyLatest.account?.maskedEmail ?? null,
          plan: legacyLatest.account?.plan ?? null,
          aiCredits: legacyLatest.account?.aiCredits ?? null,
          ...(legacyLatest.account?.cliVersion ? { cliVersion: legacyLatest.account.cliVersion } : {}),
          ...(legacyLatest.account?.activeModel ? { activeModel: legacyLatest.account.activeModel } : {}),
        },
      },
      history: pruneHistory(Array.isArray(legacyHistory) ? legacyHistory : [], nowMs),
    },
  ];
}

export async function GET(request: NextRequest) {
  const clientId = getClientIdentifier(request);
  const rate = await checkRateLimit("quota_read", clientId, 120, 15 * 60);
  if (!rate.allowed) {
    const res = NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 });
    res.headers.set("Retry-After", String(rate.retryAfterSeconds));
    return applySecurityHeaders(res);
  }

  const session = await verifyQuotaSessionCookie(request);
  if (!session.valid) {
    return applySecurityHeaders(
      NextResponse.json({ error: "未授权访问" }, { status: 401 }),
    );
  }

  try {
    const nowMs = Date.now();
    const accounts = await readAllAccounts(nowMs);
    const primary = accounts[0] ?? null;

    return applySecurityHeaders(
      NextResponse.json({
        latest: primary?.latest ?? null,
        history: primary?.history ?? [],
        accounts,
        serverTime: new Date(nowMs).toISOString(),
      }),
    );
  } catch {
    return applySecurityHeaders(
      NextResponse.json({ error: "读取额度数据失败" }, { status: 500 }),
    );
  }
}

export async function POST(request: NextRequest) {
  const clientId = getClientIdentifier(request);
  const rate = await checkRateLimit("quota_push", clientId, 90, 15 * 60);
  if (!rate.allowed) {
    const res = NextResponse.json({ error: "推送过于频繁，请稍后再试" }, { status: 429 });
    res.headers.set("Retry-After", String(rate.retryAfterSeconds));
    return applySecurityHeaders(res);
  }

  const auth = await verifyQuotaPushAuthorization(request);
  if (!auth.configured) {
    return applySecurityHeaders(
      NextResponse.json(
        { error: "服务端尚未配置 QUOTA_PUSH_TOKEN" },
        { status: 503 },
      ),
    );
  }
  if (!auth.valid) {
    return applySecurityHeaders(
      NextResponse.json({ error: "推送凭证无效" }, { status: 401 }),
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const length = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(length) && length > MAX_PAYLOAD_BYTES) {
      return applySecurityHeaders(
        NextResponse.json({ error: "上报数据体积超出限制" }, { status: 413 }),
      );
    }
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return applySecurityHeaders(
      NextResponse.json({ error: "无法读取请求内容" }, { status: 400 }),
    );
  }

  if (new TextEncoder().encode(rawText).length > MAX_PAYLOAD_BYTES) {
    return applySecurityHeaders(
      NextResponse.json({ error: "上报数据体积超出限制" }, { status: 413 }),
    );
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch {
    return applySecurityHeaders(
      NextResponse.json({ error: "请求体不是合法的 JSON" }, { status: 400 }),
    );
  }

  const nowMs = Date.now();
  const normalized = normalizeQuotaPayload(parsedBody, nowMs);
  if (!normalized.ok) {
    return applySecurityHeaders(
      NextResponse.json({ error: normalized.error }, { status: 400 }),
    );
  }

  const snapshot = normalized.snapshot;
  const accountId = snapshot.account.id;

  try {
    const kv = getKV();
    if (!kv) {
      const mem = getMemoryStore();
      const existing = mem.accounts[accountId];
      const existingHistory = existing?.history ?? [];
      const { history: nextHistory, appended } = appendHistorySnapshot(
        existingHistory,
        snapshot,
        nowMs,
      );
      mem.accounts[accountId] = {
        latest: snapshot,
        history: nextHistory,
      };
      return applySecurityHeaders(
        NextResponse.json({
          ok: true,
          simulated: true,
          accountId,
          updatedAt: snapshot.updatedAt,
          groupsCount: snapshot.groups.length,
          historyCount: nextHistory.length,
          historyAppended: appended,
        }),
      );
    }

    const [indexRaw, existingHistoryRaw] = await Promise.all([
      kv.get(KV_ACCOUNTS_INDEX_KEY),
      kv.get(kvAccountHistoryKey(accountId)),
    ]);

    const existingIndex = parseJsonSafe<unknown>(indexRaw);
    const currentIds = Array.isArray(existingIndex)
      ? existingIndex.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];

    if (!currentIds.includes(accountId) && currentIds.length >= MAX_ACCOUNTS) {
      return applySecurityHeaders(
        NextResponse.json({ error: `最多支持同时监控 ${MAX_ACCOUNTS} 个账号` }, { status: 400 }),
      );
    }

    const parsedHistory = parseJsonSafe<QuotaHistoryPoint[]>(existingHistoryRaw);
    const existingHistory = Array.isArray(parsedHistory) ? parsedHistory : [];
    const { history: nextHistory, appended } = appendHistorySnapshot(
      existingHistory,
      snapshot,
      nowMs,
    );

    const writes: Promise<void>[] = [
      kv.put(kvAccountLatestKey(accountId), JSON.stringify(snapshot)),
      // Keep legacy latest key mirrored for backward compatibility
      kv.put(KV_LEGACY_LATEST_KEY, JSON.stringify(snapshot)),
    ];

    if (appended || nextHistory.length !== existingHistory.length) {
      writes.push(kv.put(kvAccountHistoryKey(accountId), JSON.stringify(nextHistory)));
    }

    if (!currentIds.includes(accountId)) {
      const nextIndex = [accountId, ...currentIds].slice(0, MAX_ACCOUNTS);
      writes.push(kv.put(KV_ACCOUNTS_INDEX_KEY, JSON.stringify(nextIndex)));
    }

    await Promise.all(writes);

    return applySecurityHeaders(
      NextResponse.json({
        ok: true,
        accountId,
        updatedAt: snapshot.updatedAt,
        groupsCount: snapshot.groups.length,
        historyCount: nextHistory.length,
        historyAppended: appended,
      }),
    );
  } catch {
    return applySecurityHeaders(
      NextResponse.json({ error: "保存额度数据失败" }, { status: 500 }),
    );
  }
}
