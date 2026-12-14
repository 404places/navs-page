export type QuotaWindowKind = "5h" | "weekly" | "other";

export interface QuotaWindowMetric {
  remainingPercent: number;
  resetAt: string | null;
  disabled?: boolean;
  bucketId?: string;
}

export interface QuotaGroupSnapshot {
  id: string;
  name: string;
  models?: string[];
  window5h?: QuotaWindowMetric | null;
  weekly?: QuotaWindowMetric | null;
  other?: QuotaWindowMetric | null;
}

export interface QuotaAccountProfile {
  id: string;
  label: string;
  maskedEmail: string | null;
  plan: string | null;
  aiCredits: number | null;
  cliVersion?: string | null;
  activeModel?: string | null;
}

export interface TokenUsageBucket {
  steps: number;
  input: number;
  cacheRead: number;
  output: number;
  total: number;
  estUsd: number;
}

export interface TokenUsageModelRow extends TokenUsageBucket {
  model: string;
}

export interface TokenUsageSession {
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  estimated?: boolean;
}

export interface TokenUsageSummary {
  computedAt: string;
  conversationsCount: number;
  session?: TokenUsageSession;
  window5h?: TokenUsageBucket;
  today?: TokenUsageBucket;
  last7d?: TokenUsageBucket;
  allTime?: TokenUsageBucket;
  byModel7d?: TokenUsageModelRow[];
}

export interface QuotaSnapshot {
  version: 1;
  updatedAt: string;
  source: string;
  account: QuotaAccountProfile;
  groups: QuotaGroupSnapshot[];
  tokenUsage?: TokenUsageSummary;
}

export interface QuotaHistoryGroupValue {
  p5h?: number;
  pWeekly?: number;
}

export interface QuotaHistoryPoint {
  ts: string;
  groups: Record<string, QuotaHistoryGroupValue>;
  aiCredits?: number | null;
}

export interface QuotaAccountRecord {
  accountId: string;
  latest: QuotaSnapshot;
  history: QuotaHistoryPoint[];
}

export interface QuotaApiPayload {
  latest: QuotaSnapshot | null;
  history: QuotaHistoryPoint[];
  accounts: QuotaAccountRecord[];
  serverTime: string;
}

export const QUOTA_RETENTION_DAYS = 7;
export const QUOTA_RETENTION_MS = QUOTA_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const HISTORY_MIN_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
export const HISTORY_SIGNIFICANT_DELTA = 2; // 2% change
export const HISTORY_MAX_POINTS = 1000;
export const MAX_PAYLOAD_BYTES = 32 * 1024;
export const MAX_GROUPS = 16;
export const MAX_ACCOUNTS = 12;

// Antigravity returns 1970-01-01T00:00:00Z when a quota window is full/unused and hasn't started yet
const MIN_VALID_RESET_MS = Date.UTC(2020, 0, 1);

const GROUP_DISPLAY_NAMES: Record<string, string> = {
  gemini: "Gemini 模型池",
  "gemini-pro": "Gemini Pro",
  "gemini-flash": "Gemini Flash",
  partner: "Claude / GPT 合作模型池",
  "3p": "Claude / GPT 合作模型池",
  claude: "Claude 模型池",
  gpt: "GPT 模型池",
  default: "通用模型池",
};

const GROUP_SORT_WEIGHT: Record<string, number> = {
  gemini: 10,
  "gemini-pro": 15,
  "gemini-flash": 20,
  partner: 30,
  claude: 35,
  gpt: 40,
  default: 90,
};

function sanitizeText(value: unknown, maxLen: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return cleaned.slice(0, maxLen) || fallback;
}

function sanitizeId(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

/**
 * Mask an email address so full PII is never stored or displayed.
 * Example: "developer@gmail.com" -> "de***@gmail.com"
 */
export function maskEmailAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F\s]/g, "").trim();
  const atIndex = cleaned.indexOf("@");
  if (atIndex <= 0 || atIndex === cleaned.length - 1) return null;

  const local = cleaned.slice(0, atIndex);
  const domain = cleaned.slice(atIndex + 1).slice(0, 64);
  if (!domain.includes(".")) return null;

  // Already masked (e.g. "co***@gmail.com")
  if (local.includes("***")) {
    const prefix = local.split("***")[0].slice(0, 2);
    return `${prefix || "*"}***@${domain}`;
  }

  const visiblePrefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visiblePrefix}***@${domain}`;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(100, value));
  return Math.round(clamped * 10) / 10;
}

function parseIsoOrNull(
  value: unknown,
  fallbackNowMs?: number,
  resetInSeconds?: unknown,
  enforceModernReset = false,
): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && (!enforceModernReset || parsed >= MIN_VALID_RESET_MS)) {
      return new Date(parsed).toISOString();
    }
  }
  if (
    typeof resetInSeconds === "number" &&
    Number.isFinite(resetInSeconds) &&
    resetInSeconds > 0 &&
    resetInSeconds <= 60 * 60 * 24 * 60 &&
    typeof fallbackNowMs === "number"
  ) {
    return new Date(fallbackNowMs + resetInSeconds * 1000).toISOString();
  }
  return null;
}

function classifyBucketKey(rawKey: string): {
  groupId: string;
  groupName: string;
  windowKind: QuotaWindowKind;
  isCredits: boolean;
} {
  const key = rawKey.trim().toLowerCase();
  if (/(^|[-_])(credit|credits|ai[-_]?credits|g1[-_]?credits)($|[-_])/.test(key)) {
    return {
      groupId: "credits",
      groupName: "AI Credits",
      windowKind: "other",
      isCredits: true,
    };
  }

  let windowKind: QuotaWindowKind = "other";
  let stripped = key;

  if (/(^|[-_])(5h|5hr|5-hour|five[-_]?hour|session|rolling|short)($|[-_])/.test(key)) {
    windowKind = "5h";
    stripped = key.replace(/(^|[-_])(5h|5hr|5-hour|five[-_]?hour|session|rolling|short)(?=$|[-_])/g, "");
  } else if (/(^|[-_])(weekly|week|7d|7-day)($|[-_])/.test(key)) {
    windowKind = "weekly";
    stripped = key.replace(/(^|[-_])(weekly|week|7d|7-day)(?=$|[-_])/g, "");
  }

  stripped = sanitizeId(stripped);
  let groupId = stripped || "default";

  if (groupId === "1p" || groupId === "google" || groupId === "gemini-1p") {
    groupId = "gemini";
  } else if (groupId === "3p" || groupId === "third-party" || groupId === "partner-3p") {
    groupId = "partner";
  }

  const groupName =
    GROUP_DISPLAY_NAMES[groupId] ??
    groupId
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");

  return { groupId, groupName, windowKind, isCredits: false };
}

function parseWindowMetric(raw: unknown, nowMs: number, bucketId?: string): QuotaWindowMetric | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  let remainingPercent: number | null = null;
  if (typeof obj.remainingPercent === "number" && Number.isFinite(obj.remainingPercent)) {
    remainingPercent = clampPercent(obj.remainingPercent);
  } else if (typeof obj.remaining_fraction === "number" && Number.isFinite(obj.remaining_fraction)) {
    remainingPercent = clampPercent(obj.remaining_fraction * 100);
  } else if (typeof obj.remainingFraction === "number" && Number.isFinite(obj.remainingFraction)) {
    remainingPercent = clampPercent(obj.remainingFraction * 100);
  }

  if (remainingPercent === null) return null;

  const resetAt = parseIsoOrNull(
    obj.resetAt ?? obj.reset_time ?? obj.resetTime,
    nowMs,
    obj.reset_in_seconds ?? obj.resetInSeconds,
    true,
  );

  return {
    remainingPercent,
    resetAt,
    ...(typeof obj.disabled === "boolean" ? { disabled: obj.disabled } : {}),
    ...(bucketId ? { bucketId } : {}),
  };
}

function parseNonNegInt(value: unknown, fallback?: number): number | null {
  if (value === undefined) return fallback ?? null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function parseTokenBucket(raw: unknown): TokenUsageBucket | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const steps = parseNonNegInt(obj.steps, 0);
  const input = parseNonNegInt(obj.input, 0);
  const cacheRead = parseNonNegInt(obj.cacheRead, 0);
  const output = parseNonNegInt(obj.output, 0);
  if (steps === null || input === null || cacheRead === null || output === null) {
    return null;
  }
  const total = parseNonNegInt(obj.total, input + cacheRead + output);
  if (total === null) return null;

  let estUsd = 0;
  if (obj.estUsd !== undefined) {
    if (typeof obj.estUsd !== "number" || !Number.isFinite(obj.estUsd) || obj.estUsd < 0) {
      return null;
    }
    estUsd = Math.round(obj.estUsd * 10000) / 10000;
  }

  return { steps, input, cacheRead, output, total, estUsd };
}

function parseTokenUsage(raw: unknown, nowMs: number): TokenUsageSummary | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;

  const computedAt = parseIsoOrNull(obj.computedAt) ?? new Date(nowMs).toISOString();
  const conversationsCount = parseNonNegInt(obj.conversationsCount, 0) ?? 0;

  const window5h = parseTokenBucket(obj.window5h) ?? undefined;
  const today = parseTokenBucket(obj.today) ?? undefined;
  const last7d = parseTokenBucket(obj.last7d) ?? undefined;
  const allTime = parseTokenBucket(obj.allTime) ?? undefined;

  let session: TokenUsageSession | undefined;
  if (obj.session && typeof obj.session === "object" && !Array.isArray(obj.session)) {
    const s = obj.session as Record<string, unknown>;
    const inputTokens = parseNonNegInt(s.inputTokens, 0);
    const outputTokens = parseNonNegInt(s.outputTokens, 0);
    if (inputTokens !== null && outputTokens !== null) {
      let costUsd: number | undefined;
      if (typeof s.costUsd === "number" && Number.isFinite(s.costUsd) && s.costUsd >= 0) {
        costUsd = Math.round(s.costUsd * 10000) / 10000;
      }
      session = {
        inputTokens,
        outputTokens,
        ...(costUsd !== undefined ? { costUsd } : {}),
        ...(typeof s.estimated === "boolean" ? { estimated: s.estimated } : {}),
      };
    }
  }

  let byModel7d: TokenUsageModelRow[] | undefined;
  if (Array.isArray(obj.byModel7d)) {
    const parsedRows = obj.byModel7d
      .slice(0, 10)
      .map((entry): TokenUsageModelRow | null => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
        const rowObj = entry as Record<string, unknown>;
        const model = sanitizeText(rowObj.model, 48);
        const bucket = parseTokenBucket(rowObj);
        if (!model || !bucket) return null;
        return { model, ...bucket };
      })
      .filter((row): row is TokenUsageModelRow => row !== null);
    if (parsedRows.length > 0) {
      byModel7d = parsedRows;
    }
  }

  if (!window5h && !today && !last7d && !allTime && !session && !byModel7d) {
    return undefined;
  }

  return {
    computedAt,
    conversationsCount,
    ...(session ? { session } : {}),
    ...(window5h ? { window5h } : {}),
    ...(today ? { today } : {}),
    ...(last7d ? { last7d } : {}),
    ...(allTime ? { allTime } : {}),
    ...(byModel7d ? { byModel7d } : {}),
  };
}

/**
 * Normalize and strictly validate an incoming push payload into a sanitized QuotaSnapshot.
 * Supports:
 * 1) Structured format: { groups: [...], account?: {...}, source?: string, updatedAt?: string }
 * 2) Raw Antigravity CLI statusLine format: { quota: { [bucketId]: { remaining_fraction, reset_time, ... } }, plan_tier?: string }
 *
 * Full PII (raw email, cwd, transcript_path) is always stripped or masked.
 */
export function normalizeQuotaPayload(
  input: unknown,
  nowMs: number = Date.now(),
): { ok: true; snapshot: QuotaSnapshot } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Payload must be a JSON object" };
  }

  const body = input as Record<string, unknown>;
  const updatedAt = parseIsoOrNull(body.updatedAt) ?? new Date(nowMs).toISOString();
  const source = sanitizeText(body.source, 48, "local-sync");

  const accountObj =
    body.account && typeof body.account === "object" && !Array.isArray(body.account)
      ? (body.account as Record<string, unknown>)
      : {};

  const accountId =
    sanitizeId(accountObj.id ?? body.accountId ?? body.account_id) || "default";
  const label = sanitizeText(accountObj.label ?? body.label, 32, "主账号");
  const maskedEmail = maskEmailAddress(
    accountObj.maskedEmail ?? body.maskedEmail ?? accountObj.email ?? body.email,
  );
  const planRaw = accountObj.plan ?? body.plan_tier ?? body.planTier;
  const plan = typeof planRaw === "string" && planRaw.trim() ? sanitizeText(planRaw, 48) : null;

  const cliVersionRaw = accountObj.cliVersion ?? body.cliVersion ?? body.version;
  const cliVersion =
    typeof cliVersionRaw === "string" && cliVersionRaw.trim()
      ? sanitizeText(cliVersionRaw, 24)
      : null;

  const modelObj =
    body.model && typeof body.model === "object" && !Array.isArray(body.model)
      ? (body.model as Record<string, unknown>)
      : null;
  const activeModelRaw =
    accountObj.activeModel ?? body.activeModel ?? modelObj?.display_name ?? modelObj?.id;
  const activeModel =
    typeof activeModelRaw === "string" && activeModelRaw.trim()
      ? sanitizeText(activeModelRaw, 48)
      : null;

  let aiCredits: number | null = null;
  const creditsCandidate = accountObj.aiCredits ?? body.aiCredits ?? body.ai_credits;
  if (typeof creditsCandidate === "number" && Number.isFinite(creditsCandidate) && creditsCandidate >= 0) {
    aiCredits = Math.round(creditsCandidate * 100) / 100;
  }

  const groupsMap = new Map<string, QuotaGroupSnapshot>();

  // Case 1: Structured groups array
  if (Array.isArray(body.groups)) {
    if (body.groups.length > MAX_GROUPS) {
      return { ok: false, error: `Too many groups (max ${MAX_GROUPS})` };
    }
    for (const rawGroup of body.groups) {
      if (!rawGroup || typeof rawGroup !== "object" || Array.isArray(rawGroup)) continue;
      const g = rawGroup as Record<string, unknown>;
      const id = sanitizeId(g.id ?? g.name);
      if (!id) continue;
      const name = sanitizeText(g.name, 48, GROUP_DISPLAY_NAMES[id] ?? id);
      const window5h = parseWindowMetric(g.window5h, nowMs);
      const weekly = parseWindowMetric(g.weekly, nowMs);
      const other = parseWindowMetric(g.other, nowMs);

      if (!window5h && !weekly && !other) continue;

      const models = Array.isArray(g.models)
        ? g.models
            .map((m) => sanitizeText(m, 40))
            .filter(Boolean)
            .slice(0, 8)
        : undefined;

      groupsMap.set(id, {
        id,
        name,
        ...(models && models.length > 0 ? { models } : {}),
        ...(window5h ? { window5h } : {}),
        ...(weekly ? { weekly } : {}),
        ...(other ? { other } : {}),
      });
    }
  }

  // Case 2: Raw Antigravity CLI statusLine `quota` bucket map
  if (body.quota && typeof body.quota === "object" && !Array.isArray(body.quota)) {
    const entries = Object.entries(body.quota as Record<string, unknown>).slice(0, MAX_GROUPS * 2);
    for (const [rawKey, rawVal] of entries) {
      if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
      const val = rawVal as Record<string, unknown>;
      const classified = classifyBucketKey(rawKey);

      if (
        (classified.isCredits ||
          (typeof val.remaining_amount === "number" &&
            typeof val.remaining_fraction !== "number" &&
            typeof val.remainingFraction !== "number")) &&
        typeof val.remaining_amount === "number" &&
        Number.isFinite(val.remaining_amount) &&
        val.remaining_amount >= 0
      ) {
        aiCredits = Math.round(val.remaining_amount * 100) / 100;
        continue;
      }

      const metric = parseWindowMetric(val, nowMs, sanitizeText(rawKey, 48));
      if (!metric) continue;

      const existing = groupsMap.get(classified.groupId) ?? {
        id: classified.groupId,
        name: classified.groupName,
      };

      if (classified.windowKind === "5h") {
        existing.window5h = metric;
      } else if (classified.windowKind === "weekly") {
        existing.weekly = metric;
      } else if (!existing.window5h && !existing.weekly) {
        existing.other = metric;
      } else {
        existing.other = metric;
      }

      groupsMap.set(classified.groupId, existing);
    }
  }

  const groups = Array.from(groupsMap.values())
    .slice(0, MAX_GROUPS)
    .sort((a, b) => {
      const wa = GROUP_SORT_WEIGHT[a.id] ?? 50;
      const wb = GROUP_SORT_WEIGHT[b.id] ?? 50;
      if (wa !== wb) return wa - wb;
      return a.id.localeCompare(b.id);
    });

  if (groups.length === 0 && aiCredits === null) {
    return {
      ok: false,
      error: "No valid quota metrics found in payload (expected `groups` array or `quota` bucket map)",
    };
  }

  const tokenUsage = parseTokenUsage(body.tokenUsage, nowMs);

  return {
    ok: true,
    snapshot: {
      version: 1,
      updatedAt,
      source,
      account: {
        id: accountId,
        label,
        maskedEmail,
        plan,
        aiCredits,
        ...(cliVersion ? { cliVersion } : {}),
        ...(activeModel ? { activeModel } : {}),
      },
      groups,
      ...(tokenUsage ? { tokenUsage } : {}),
    },
  };
}

export function snapshotToHistoryPoint(snapshot: QuotaSnapshot): QuotaHistoryPoint {
  const groups: Record<string, QuotaHistoryGroupValue> = {};
  for (const g of snapshot.groups) {
    const entry: QuotaHistoryGroupValue = {};
    if (g.window5h) entry.p5h = g.window5h.remainingPercent;
    if (g.weekly) entry.pWeekly = g.weekly.remainingPercent;
    if (entry.p5h === undefined && entry.pWeekly === undefined && g.other) {
      entry.p5h = g.other.remainingPercent;
    }
    if (entry.p5h !== undefined || entry.pWeekly !== undefined) {
      groups[g.id] = entry;
    }
  }
  return {
    ts: snapshot.updatedAt,
    groups,
    ...(snapshot.account.aiCredits !== null ? { aiCredits: snapshot.account.aiCredits } : {}),
  };
}

/**
 * Remove any history points older than 7 days relative to `nowMs`.
 */
export function pruneHistory(
  history: QuotaHistoryPoint[],
  nowMs: number = Date.now(),
): QuotaHistoryPoint[] {
  if (!Array.isArray(history)) return [];
  const cutoff = nowMs - QUOTA_RETENTION_MS;
  const filtered = history.filter((point) => {
    if (!point || typeof point.ts !== "string") return false;
    const t = Date.parse(point.ts);
    return Number.isFinite(t) && t >= cutoff && t <= nowMs + 5 * 60 * 1000;
  });
  filtered.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  if (filtered.length > HISTORY_MAX_POINTS) {
    return filtered.slice(filtered.length - HISTORY_MAX_POINTS);
  }
  return filtered;
}

function hasSignificantChange(prev: QuotaHistoryPoint, next: QuotaHistoryPoint): boolean {
  const keys = new Set([...Object.keys(prev.groups), ...Object.keys(next.groups)]);
  for (const key of keys) {
    const a = prev.groups[key];
    const b = next.groups[key];
    if (!a || !b) return true;
    if (
      typeof a.p5h === "number" &&
      typeof b.p5h === "number" &&
      Math.abs(a.p5h - b.p5h) >= HISTORY_SIGNIFICANT_DELTA
    ) {
      return true;
    }
    if (
      typeof a.pWeekly === "number" &&
      typeof b.pWeekly === "number" &&
      Math.abs(a.pWeekly - b.pWeekly) >= HISTORY_SIGNIFICANT_DELTA
    ) {
      return true;
    }
    if ((a.p5h === undefined) !== (b.p5h === undefined)) return true;
    if ((a.pWeekly === undefined) !== (b.pWeekly === undefined)) return true;
  }
  return false;
}

/**
 * Prunes history to the rolling 7-day window and appends a new point when either:
 * - No history exists yet, OR
 * - At least 15 minutes have elapsed since the last recorded point, OR
 * - Any tracked metric changed by >= 2 percentage points.
 */
export function appendHistorySnapshot(
  existingHistory: QuotaHistoryPoint[],
  snapshot: QuotaSnapshot,
  nowMs: number = Date.now(),
): { history: QuotaHistoryPoint[]; appended: boolean } {
  const pruned = pruneHistory(existingHistory, nowMs);
  const nextPoint = snapshotToHistoryPoint(snapshot);

  if (Object.keys(nextPoint.groups).length === 0) {
    return { history: pruned, appended: false };
  }

  const last = pruned[pruned.length - 1];
  if (!last) {
    return { history: [nextPoint], appended: true };
  }

  const lastTs = Date.parse(last.ts);
  const nextTs = Date.parse(nextPoint.ts);
  const elapsed = nextTs - lastTs;

  if (elapsed >= HISTORY_MIN_INTERVAL_MS || hasSignificantChange(last, nextPoint)) {
    const merged = [...pruned, nextPoint];
    const trimmed =
      merged.length > HISTORY_MAX_POINTS
        ? merged.slice(merged.length - HISTORY_MAX_POINTS)
        : merged;
    return { history: trimmed, appended: true };
  }

  return { history: pruned, appended: false };
}

export interface ResetCountdownInfo {
  status: "active" | "likely_reset" | "idle_full" | "unknown";
  remainingMs: number;
  label: string;
}

export function computeResetCountdown(
  resetAt: string | null | undefined,
  updatedAt: string | null | undefined,
  nowMs: number = Date.now(),
  remainingPercent?: number,
): ResetCountdownInfo {
  if (!resetAt) {
    if (typeof remainingPercent === "number" && remainingPercent >= 99.9) {
      return { status: "idle_full", remainingMs: 0, label: "满额就绪，使用后开始计时" };
    }
    return { status: "unknown", remainingMs: 0, label: "暂无重置时间" };
  }

  const resetMs = Date.parse(resetAt);
  if (!Number.isFinite(resetMs) || resetMs < MIN_VALID_RESET_MS) {
    if (typeof remainingPercent === "number" && remainingPercent >= 99.9) {
      return { status: "idle_full", remainingMs: 0, label: "满额就绪，使用后开始计时" };
    }
    return { status: "unknown", remainingMs: 0, label: "暂无重置时间" };
  }

  const diff = resetMs - nowMs;
  if (diff <= 0) {
    const updatedMs = updatedAt ? Date.parse(updatedAt) : NaN;
    if (Number.isFinite(updatedMs) && updatedMs < resetMs) {
      return { status: "likely_reset", remainingMs: 0, label: "预计已重置" };
    }
    return { status: "likely_reset", remainingMs: 0, label: "已到重置点" };
  }

  const totalMinutes = Math.ceil(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  let label: string;
  if (days > 0) {
    label = hours > 0 ? `${days}天 ${hours}小时后重置` : `${days}天后重置`;
  } else if (hours > 0) {
    label = minutes > 0 ? `${hours}小时 ${minutes}分后重置` : `${hours}小时后重置`;
  } else {
    label = `${Math.max(1, minutes)}分钟后重置`;
  }

  return { status: "active", remainingMs: diff, label };
}

export function formatRelativeTime(iso: string | null | undefined, nowMs: number = Date.now()): string {
  if (!iso) return "未知";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "未知";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} 天前`;
}

/**
 * Compute the lowest remaining percentage across all reported windows in a snapshot.
 */
export function getLowestRemainingPercent(snapshot: QuotaSnapshot): number | null {
  let lowest: number | null = null;
  for (const g of snapshot.groups) {
    for (const m of [g.window5h, g.weekly, g.other]) {
      if (m && typeof m.remainingPercent === "number") {
        lowest = lowest === null ? m.remainingPercent : Math.min(lowest, m.remainingPercent);
      }
    }
  }
  return lowest;
}
