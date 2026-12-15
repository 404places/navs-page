#!/usr/bin/env node
/**
 * Non-blocking Antigravity CLI `statusLine` quota sync hook.
 *
 * Designed to run inside `~/.gemini/antigravity-cli/settings.json`:
 * {
 *   "statusLine": {
 *     "type": "command",
 *     "command": "node /path/to/navs-page/scripts/antigravity-statusline-sync.mjs",
 *     "stack_with_default": true
 *   }
 * }
 *
 * Guarantees:
 * - Reads official Antigravity CLI statusLine JSON from stdin in <20ms.
 * - Masks email locally (e.g. "co***@gmail.com") and hashes it into a non-PII
 *   accountId so multiple accounts are cleanly separated without exposing PII.
 * - Strips cwd, transcript_path, conversation_title, and raw email immediately.
 * - Throttles pushes with a hard minimum cooldown (default 10 min), 1% quota
 *   granularity, and a 30 min heartbeat so Cloudflare KV writes stay minimal.
 * - Spawns sibling `push-quota.mjs` detached in background so CLI is never blocked.
 * - Always exits 0 so Antigravity CLI never disables the statusLine hook.
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUSH_SCRIPT_PATH = path.join(__dirname, "push-quota.mjs");
const CACHE_DIR = path.join(os.homedir(), ".cache", "antigravity-quota-sync");
const STATE_FILE = path.join(CACHE_DIR, "state.json");
const PENDING_FILE = path.join(CACHE_DIR, "pending.json");
const LOCK_FILE = path.join(CACHE_DIR, "sync.lock");
const LOCK_STALE_MS = 15_000;

const MIN_COOLDOWN_MS = (() => {
  const raw = Number.parseInt(process.env.QUOTA_SYNC_COOLDOWN_SEC || "", 10);
  if (Number.isFinite(raw) && raw >= 60 && raw <= 3600) {
    return raw * 1000;
  }
  return 10 * 60 * 1000; // hard minimum 10 minutes between pushes
})();

const HEARTBEAT_INTERVAL_MS = (() => {
  const raw = Number.parseInt(process.env.QUOTA_SYNC_INTERVAL_SEC || "", 10);
  if (Number.isFinite(raw) && raw >= 300 && raw <= 7200) {
    return raw * 1000;
  }
  return 30 * 60 * 1000; // default 30 minutes heartbeat when unchanged
})();

function maskEmailLocally(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  const at = cleaned.indexOf("@");
  if (at <= 0 || at === cleaned.length - 1) return null;
  const local = cleaned.slice(0, at);
  const domain = cleaned.slice(at + 1).slice(0, 64);
  if (!domain.includes(".")) return null;
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function deriveAccountId(rawEmail) {
  if (typeof rawEmail !== "string" || !rawEmail.trim()) return "default";
  const hash = crypto
    .createHash("sha256")
    .update(`ag_acc_v1:${rawEmail.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 10);
  return `acc_${hash}`;
}

function readStdinQuick(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const chunks = [];
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString("utf8").trim());
    };
    const timer = setTimeout(done, timeoutMs);
    process.stdin.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    process.stdin.on("end", done);
    process.stdin.on("error", done);
  });
}

function readState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return { fingerprint: "", lastPushedAt: 0 };
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      fingerprint: typeof parsed.fingerprint === "string" ? parsed.fingerprint : "",
      lastPushedAt: typeof parsed.lastPushedAt === "number" ? parsed.lastPushedAt : 0,
    };
  } catch {
    return { fingerprint: "", lastPushedAt: 0 };
  }
}

function acquireLock() {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
    const fd = fs.openSync(LOCK_FILE, "wx", 0o600);
    fs.closeSync(fd);
    return true;
  } catch (err) {
    if (err && err.code === "EEXIST") {
      try {
        const stat = fs.statSync(LOCK_FILE);
        if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
          fs.unlinkSync(LOCK_FILE);
          const fd = fs.openSync(LOCK_FILE, "wx", 0o600);
          fs.closeSync(fd);
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  }
}

function releaseLock() {
  try {
    fs.unlinkSync(LOCK_FILE);
  } catch {
    // Ignore missing lock
  }
}

function stableFingerprint(quota, planTier, accountId, maskedEmail) {
  const keys = Object.keys(quota).sort();
  const normalized = {};
  for (const key of keys) {
    const entry = quota[key];
    if (!entry || typeof entry !== "object") continue;
    const resetMs = typeof entry.reset_time === "string" ? Date.parse(entry.reset_time) : NaN;
    normalized[key] = {
      f: typeof entry.remaining_fraction === "number" ? Math.round(entry.remaining_fraction * 100) : null,
      a: typeof entry.remaining_amount === "number" ? entry.remaining_amount : null,
      r: Number.isFinite(resetMs) ? Math.floor(resetMs / 600_000) : null,
      d: Boolean(entry.disabled),
    };
  }
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        accountId,
        maskedEmail: maskedEmail || null,
        planTier: planTier || null,
        quota: normalized,
      }),
    )
    .digest("hex");
}

function buildSessionUsage(payload) {
  const cw = payload?.context_window;
  const inTok =
    typeof cw?.total_input_tokens === "number" && Number.isFinite(cw.total_input_tokens)
      ? Math.max(0, Math.floor(cw.total_input_tokens))
      : 0;
  const outTok =
    typeof cw?.total_output_tokens === "number" && Number.isFinite(cw.total_output_tokens)
      ? Math.max(0, Math.floor(cw.total_output_tokens))
      : 0;
  const costRaw = payload?.cost?.total_usd;
  const costUsd =
    typeof costRaw === "number" && Number.isFinite(costRaw) && costRaw >= 0
      ? Math.round(costRaw * 10000) / 10000
      : null;

  if (inTok === 0 && outTok === 0 && costUsd === null) return undefined;
  return {
    inputTokens: inTok,
    outputTokens: outTok,
    ...(costUsd !== null ? { costUsd } : {}),
    ...(typeof payload?.cost?.estimated === "boolean" ? { estimated: payload.cost.estimated } : {}),
  };
}

async function collectCompactTokenUsage(payload) {
  const modulePath =
    process.env.AGY_TOKEN_STATS_MODULE ||
    path.join(os.homedir(), ".gemini", "antigravity-cli", "token-stats.mjs");
  try {
    if (!fs.existsSync(modulePath)) return undefined;
    const mod = await import(pathToFileURL(modulePath).href);
    if (typeof mod?.collectTokenStats !== "function") return undefined;
    const stats = mod.collectTokenStats();
    if (!stats || !stats.windows) return undefined;
    const session = buildSessionUsage(payload);
    return {
      computedAt: stats.computedAt,
      conversationsCount: stats.conversationsCount,
      ...(session ? { session } : {}),
      window5h: stats.windows.window5h,
      today: stats.windows.today,
      last7d: stats.windows.last7d,
      allTime: stats.windows.allTime,
      byModel7d: Array.isArray(stats.byModel7d) ? stats.byModel7d.slice(0, 8) : [],
    };
  } catch {
    return undefined;
  }
}

async function main() {
  const rawText = await readStdinQuick();
  if (!rawText) return;

  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    return;
  }

  if (!payload || typeof payload !== "object" || !payload.quota || typeof payload.quota !== "object") {
    return;
  }

  const quotaKeys = Object.keys(payload.quota);
  if (quotaKeys.length === 0) return;

  if (!acquireLock()) return;

  try {
    const now = Date.now();
    const state = readState();
    if (now - state.lastPushedAt < MIN_COOLDOWN_MS) return;

    const planTier = typeof payload.plan_tier === "string" ? payload.plan_tier : undefined;
    const maskedEmail = maskEmailLocally(payload.email);
    const accountId = deriveAccountId(payload.email);
    const cliVersion = typeof payload.version === "string" ? payload.version.slice(0, 24) : undefined;
    const activeModel =
      payload.model && typeof payload.model === "object"
        ? (payload.model.display_name || payload.model.id || undefined)
        : undefined;

    const fingerprint = stableFingerprint(payload.quota, planTier, accountId, maskedEmail);
    const shouldPush =
      fingerprint !== state.fingerprint || now - state.lastPushedAt >= HEARTBEAT_INTERVAL_MS;

    if (!shouldPush) return;

    const tokenUsage = await collectCompactTokenUsage(payload);

    fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });

    // Strip raw email, cwd, transcript_path, conversation_title locally
    const cleanPayload = {
      updatedAt: new Date(now).toISOString(),
      accountId,
      ...(maskedEmail ? { maskedEmail } : {}),
      ...(planTier ? { plan_tier: planTier } : {}),
      ...(cliVersion ? { cliVersion } : {}),
      ...(typeof activeModel === "string" ? { activeModel: activeModel.slice(0, 48) } : {}),
      quota: payload.quota,
      ...(tokenUsage ? { tokenUsage } : {}),
    };

    fs.writeFileSync(PENDING_FILE, JSON.stringify(cleanPayload), { mode: 0o600 });
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify({ fingerprint, lastPushedAt: now }),
      { mode: 0o600 },
    );

    // Spawn detached uploader with hardcoded binary & sibling script path
    const child = spawn(
      process.execPath,
      [PUSH_SCRIPT_PATH, "--file", PENDING_FILE, "--quiet"],
      {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      },
    );
    child.unref();
  } finally {
    releaseLock();
  }
}

main()
  .catch(() => {
    // Always fail silently with exit 0 so Antigravity CLI statusLine stays healthy
  })
  .finally(() => {
    process.exit(0);
  });
